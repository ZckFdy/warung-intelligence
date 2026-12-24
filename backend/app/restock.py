"""Read-only purchasing suggestions from recorded sales and receipt pack costs."""
from datetime import timedelta
from fractions import Fraction
from typing import Literal

from fastapi import APIRouter, Query, Response
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable
from app.transactions import MAX_QUANTITY, MAX_RUPIAH

router = APIRouter(tags=["Inventory"])
WINDOW = 30


def ceil_ratio(n, d):
    return (n + d - 1) // d


def suggest(row, lots, today, horizon):
    sold = int(row.sold)
    days = max(1, min(WINDOW, (today - row.first_day).days + 1)) if row.first_day else WINDOW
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
            effective = min(effective, ceil_ratio(sold * (lot.expires_on - today).days, days))
    if sold:
        speed = "fast" if row.active >= 7 else "slow"
    elif usable and row.first_day and days == WINDOW:
        speed = "dead"
    else:
        speed = "unknown"
    coverage = Fraction(effective * days, sold) if sold else None
    target = max(row.minimum_stock, ceil_ratio(sold * horizon, days)) if sold else 0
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
                active=row.active, sold=sold, days=days, usable=usable, shelf=shelf,
                expired=expired, at_risk=usable - effective, minimum=row.minimum_stock,
                coverage=coverage, target=target, need=need, packs=packs, factor=factor,
                pack_unit=row.pack_unit or row.unit, price=row.unit_cost, issue=issue,
                cost=None if issue else packs * (row.unit_cost or 0))


def plan(db, horizon, budget):
    today = db.scalar(text("SELECT current_date"))
    lots = {}
    for lot in db.execute(text("""
        SELECT product_id, shelf, warehouse, expires_on FROM stock_lots
        WHERE shelf>0 OR warehouse>0 ORDER BY product_id, expires_on NULLS LAST, id
    """)):
        lots.setdefault(lot.product_id, []).append(lot)
    rows = db.execute(text("""
        WITH sales_window AS (
            SELECT i.product_id, sum(i.quantity) AS sold, count(DISTINCT s.occurred_at::date) AS active
            FROM sale_items i JOIN sales s ON s.id=i.sale_id
            WHERE s.occurred_at >= :start AND s.occurred_at < current_date+1 GROUP BY i.product_id
        ), history AS (
            SELECT DISTINCT ON (i.product_id) i.product_id, i.unit AS pack_unit, i.factor, i.unit_cost,
                   min(p.occurred_at::date) OVER (PARTITION BY i.product_id) AS first_day
            FROM purchase_items i JOIN purchases p ON p.id=i.purchase_id
            ORDER BY i.product_id, p.occurred_at DESC, p.id DESC
        )
        SELECT p.id, p.name, p.code, p.unit, p.minimum_stock, coalesce(s.sold,0) AS sold,
               coalesce(s.active,0) AS active, h.pack_unit, h.factor, h.unit_cost, h.first_day
        FROM products p LEFT JOIN sales_window s ON s.product_id=p.id
        LEFT JOIN history h ON h.product_id=p.id
    """), {"start": today - timedelta(days=WINDOW-1)})
    items = [suggest(row, lots.get(row.id, []), today, horizon) for row in rows]
    items.sort(key=lambda r: (not r["need"], r["coverage"] is None, r["coverage"],
                              -r["active"], r["code"]))
    total = spent = 0
    for item in items:
        coverage = item["coverage"]
        item["coverage"] = float(coverage) if coverage is not None else None
        total += item["cost"] or 0
        packs = 0 if item["issue"] else item["packs"]
        if budget is not None and packs:
            packs = min(packs, (budget - spent) // item["price"])
        item["buy"] = packs
        item["spend"] = packs * (item["price"] or 0)
        spent += item["spend"]
    return today, items, total, spent


@router.get("/restock")
def restock(response: Response, horizon: int = Query(7, ge=1, le=90),
            budget: int | None = Query(None, ge=0, le=MAX_RUPIAH),
            group: Literal["all", "needed", "buy", "fast", "slow", "dead", "unknown"] = "all",
            q: str = Query("", max_length=100), page: int = Query(1, ge=1, le=1000000)):
    response.headers["Cache-Control"] = "no-store"
    try:
        with catalog_connection() as db:
            db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            db.execute(text("SET LOCAL TIME ZONE 'Asia/Jakarta'"))
            today, items, total, spent = plan(db, horizon, budget)
    except SQLAlchemyError:
        return unavailable()
    counts = {k: sum(i["speed"] == k for i in items) for k in ("fast", "slow", "dead", "unknown")}
    counts.update(all=len(items), needed=sum(i["need"] > 0 for i in items),
                  buy=sum(i["buy"] > 0 for i in items))
    needle = q.strip().casefold()
    matches = [i for i in items if (group in ("all", i["speed"]) or
               (group == "needed" and i["need"]) or (group == "buy" and i["buy"]))
               and needle in (i["code"] + " " + i["name"]).casefold()]
    size = 20
    return dict(today=today, horizon=horizon, budget=budget, counts=counts,
                estimated=total, spent=spent, unresolved=sum(bool(i["issue"]) for i in items),
                remaining=None if budget is None else budget-spent, total=len(matches),
                page=page, limit=size, items=matches[(page-1)*size:page*size])
