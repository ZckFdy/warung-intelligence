"""Read-only purchasing suggestions from recorded sales and receipt pack costs."""
from datetime import timedelta
from fractions import Fraction
from math import ceil
from typing import Literal

from fastapi import APIRouter, Query, Response
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.sourcing import compare_prices, recent_prices, shopping_lists
from app.forecast import DAYS, MODELS, compare
from app.catalog import catalog_connection, unavailable
from app.transactions import MAX_QUANTITY, MAX_RUPIAH

router = APIRouter(tags=["Inventory"])
WINDOW = 30
Method = Literal["rate", "moving", "linear", "forest", "auto"]
MODEL_NAMES = dict(zip(("moving", "linear", "forest"), MODELS))


def ceil_ratio(n, d):
    return (n + d - 1) // d


def suggest(row, lots, today, horizon, forecast=None, method='rate'):
    sold = int(row.sold)
    days = max(1, min(WINDOW, (today - row.first_day).days + 1)) if row.first_day else WINDOW
    applied = None
    if forecast and sold and method != "rate":
        name = MODEL_NAMES.get(method, forecast["model"])
        selected = next(s for s in forecast["scores"] if s["model"] == name)
        if selected["units"] > 0:
            applied = name
    demand, period = (ceil(selected["units"]), horizon) if applied else (sold, days)
    usable = shelf = expired = effective = 0
    # Lots arrive earliest expiry first. Only count units we can sell before
    # that date, assuming replenishment from the warehouse when needed.
    for lot in lots:
        qty = lot.shelf + lot.warehouse
        if lot.expires_on and lot.expires_on <= today:
            expired += qty
            continue
        usable += qty
        shelf += lot.shelf
        effective += qty
        if sold and lot.expires_on:
            effective = min(effective, ceil_ratio(demand * (lot.expires_on - today).days, period))
    if sold:
        speed = "fast" if row.active >= 7 else "slow"
    elif usable and row.first_day and days == WINDOW:
        speed = "dead"
    else:
        speed = "unknown"
    coverage = Fraction(effective * period, demand) if sold else None
    target = max(row.minimum_stock, ceil_ratio(demand * horizon, period)) if sold else 0
    need = max(0, target - effective)
    factor = row.factor or 1
    packs = ceil_ratio(need, factor)
    issue = None
    if need:
        if not row.unit_cost:
            issue = "missing_cost"
        elif packs * factor + expired + usable > MAX_QUANTITY or packs * row.unit_cost > MAX_RUPIAH:
            issue = "limit"
    return dict(id=row.id, code=row.code, name=row.name, unit=row.unit, speed=speed,
                active=row.active, sold=sold, days=days, forecast=forecast, applied=applied,
                usable=usable, shelf=shelf, demand=demand, period=period, effective=effective,
                expired=expired, at_risk=usable - effective, minimum=row.minimum_stock,
                coverage=coverage, target=target, need=need, packs=packs, factor=factor,
                pack_unit=row.pack_unit or row.unit, price=row.unit_cost, issue=issue,
                cost=None if issue else packs * (row.unit_cost or 0))


def sales_history(db, today, rows, minimum_days=DAYS):
    start = today - timedelta(days=DAYS)
    history = {p.id: [0] * DAYS for p in rows if p.first_day and p.first_day <= today - timedelta(days=minimum_days)}
    if not history:
        return {}
    for sale in db.execute(text("""
        SELECT i.product_id, s.occurred_at::date AS day, sum(i.quantity-coalesce(t.qty,0)) AS units
        FROM sale_items i JOIN sales s ON s.id = i.sale_id
        LEFT JOIN (SELECT sale_id, product_id, sum(quantity) qty FROM partial_returns GROUP BY 1,2) t
          ON t.sale_id=s.id AND t.product_id=i.product_id
        WHERE i.quantity>coalesce(t.qty,0) AND NOT EXISTS (SELECT FROM reversals WHERE sale_id=s.id)
          AND s.occurred_at >= :start AND s.occurred_at < :today GROUP BY 1, 2
    """), {"start": start, "today": today}):
        if sale.product_id in history:
            history[sale.product_id][(sale.day - start).days] = int(sale.units)
    return history


def forecasts(db, today, rows, horizon):
    if horizon not in (7, 30):
        return {}
    history = sales_history(db, today, rows)
    # Eligibility uses only history before the earliest validation window.
    ids = sorted(pid for pid, daily in history.items() if sum(v > 0 for v in daily[:90]) >= 7)
    if not ids:
        return {}
    results = compare(tuple(tuple(history[pid]) for pid in ids), horizon)
    return {pid: {key: result[key] for key in ("model", "units", "scores")}
            for pid, result in zip(ids, results)}


def allocate(items, horizon, budget, strategy):
    """Reserve whole packs in daily rounds, then fill any minimum-stock gaps."""
    spent = 0
    candidates = [i for i in items if i["need"] and not i["issue"]]
    for i in items:
        i["buy"] = i["spend"] = 0
    rounds = range(1, horizon + 1) if strategy == "daily" and budget is not None else ()
    for day in (*rounds, None):
        for i in candidates:
            packs = i["packs"]
            if day is not None:
                units = ceil_ratio(i["demand"] * day, i["period"])
                packs = ceil_ratio(max(0, units - i["effective"]), i["factor"])
            extra = packs - i["buy"]
            if budget is not None:
                extra = min(extra, (budget - spent) // i["price"])
            i["buy"] += extra
            i["spend"] += extra * i["price"]
            spent += extra * i["price"]
        if budget == spent:
            break
    for i in items:
        units = i.pop("effective") + i["buy"] * i["factor"]
        demand, period = i.pop("demand"), i.pop("period")
        after = Fraction(units * period, demand) if demand else None
        i["urgent"] = bool(demand and i["coverage"] < min(3, horizon))
        i["exposed"] = bool(demand and after < min(3, horizon))
        i["after"] = float(after) if demand else None
        if demand:
            i["coverage"] = float(i["coverage"])
    return spent


def plan(db, horizon, budget, method, strategy, *, summary=False):
    today = db.scalar(text("SELECT current_date"))
    lots = {}
    for lot in db.execute(text("""
        SELECT product_id, shelf, warehouse, expires_on FROM stock_lots
        WHERE shelf>0 OR warehouse>0 ORDER BY product_id, expires_on NULLS LAST, id
    """)):
        lots.setdefault(lot.product_id, []).append(lot)
    rows = db.execute(text("""
        WITH sales_window AS (
            SELECT i.product_id, sum(i.quantity-coalesce(t.qty,0)) AS sold, count(DISTINCT s.occurred_at::date) AS active
            FROM sale_items i JOIN sales s ON s.id=i.sale_id
            LEFT JOIN (SELECT sale_id, product_id, sum(quantity) qty FROM partial_returns GROUP BY 1,2) t
              ON t.sale_id=s.id AND t.product_id=i.product_id
            WHERE i.quantity>coalesce(t.qty,0) AND NOT EXISTS (SELECT FROM reversals WHERE sale_id=s.id)
              AND s.occurred_at >= :start AND s.occurred_at < current_date+1 GROUP BY i.product_id
        ), history AS (
            SELECT DISTINCT ON (i.product_id) i.product_id, i.unit AS pack_unit, i.factor, i.unit_cost,
                   min(p.occurred_at::date) OVER (PARTITION BY i.product_id) AS first_day
            FROM purchase_items i JOIN purchases p ON p.id=i.purchase_id
            ORDER BY i.product_id, p.occurred_at DESC, p.id DESC
        )
        SELECT p.id, p.name, p.code, p.unit, p.minimum_stock, coalesce(s.sold,0) AS sold,
               coalesce(s.active,0) AS active, h.pack_unit, h.factor, h.unit_cost,
               least(h.first_day, o.occurred_at::date) AS first_day
        FROM products p LEFT JOIN sales_window s ON s.product_id=p.id
        LEFT JOIN history h ON h.product_id=p.id
        LEFT JOIN opening_stock o ON o.product_id=p.id
    """), {"start": today - timedelta(days=WINDOW-1)})
    rows = rows.all()
    estimates = {} if summary and method == "rate" else forecasts(db, today, rows, horizon)
    items = [suggest(row, lots.get(row.id, []), today, horizon, estimates.get(row.id), method) for row in rows]
    items.sort(key=lambda r: (not r["need"], r["coverage"] is None, r["coverage"],
                              -r["active"], r["code"]))
    if not summary:
        prices = recent_prices(db)
        for item in items:
            compare_prices(item, prices.get(item["id"], {}))
    total = sum(i["cost"] or 0 for i in items)
    spent = allocate(items, horizon, budget, strategy)
    return today, items, total, spent


@router.get("/restock")
def restock(response: Response, method: Method = "rate", horizon: int = Query(7, ge=1, le=90),
            budget: int | None = Query(None, ge=0, le=MAX_RUPIAH),
            strategy: Literal["daily", "priority"] = "priority",
            group: Literal["urgent", "exposed", "all", "needed", "buy", "forecast", "fast", "slow", "dead", "unknown"] = "all",
            q: str = Query("", max_length=100), page: int = Query(1, ge=1, le=1000000)):
    response.headers["Cache-Control"] = "no-store"
    try:
        with catalog_connection() as db:
            db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            db.execute(text("SET LOCAL TIME ZONE 'Asia/Jakarta'"))
            today, items, total, spent = plan(db, horizon, budget, method, strategy)
    except SQLAlchemyError:
        return unavailable()
    counts = {k: sum(i["speed"] == k for i in items) for k in ("fast", "slow", "dead", "unknown")}
    counts.update(urgent=sum(i["urgent"] for i in items), exposed=sum(i["exposed"] for i in items),
                  forecast=sum(i["forecast"] is not None for i in items),
                  applied=sum(i["applied"] is not None for i in items), all=len(items), needed=sum(i["need"] > 0 for i in items),
                  buy=sum(i["buy"] > 0 for i in items))
    needle = q.strip().casefold()
    matches = [i for i in items if (group in ("all", i["speed"]) or
               (group in ("urgent", "exposed") and i[group]) or
               (group == "forecast" and i["forecast"] is not None) or (group == "needed" and i["need"]) or (group == "buy" and i["buy"]))
               and needle in (i["code"] + " " + i["name"]).casefold()]
    size = 20
    return dict(today=today, strategy=strategy, method=method, horizon=horizon, budget=budget, counts=counts,
                suppliers=shopping_lists(items), saving=sum(i["saving"] for i in items),
                estimated=total, spent=spent, unresolved=sum(bool(i["issue"]) for i in items),
                remaining=None if budget is None else budget-spent, total=len(matches),
                page=page, limit=size, items=matches[(page-1)*size:page*size])
