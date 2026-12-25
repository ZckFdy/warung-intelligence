"""Product profitability and current idle inventory, for owners only."""
from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

from fastapi import APIRouter, Query, Response
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable

router = APIRouter(tags=["Finance"])


def products(db, start, today):
    rows = db.execute(text("""
        WITH events AS (
            SELECT i.product_id,i.quantity qty,i.subtotal revenue,i.cogs
            FROM sales s JOIN sale_items i ON i.sale_id=s.id
            WHERE s.occurred_at >= :start AND s.occurred_at < :stop
            UNION ALL
            SELECT i.product_id,-i.quantity,-i.subtotal,-i.cogs
            FROM reversals r JOIN sale_items i ON i.sale_id=r.sale_id
            WHERE r.occurred_at >= :start AND r.occurred_at < :stop
            UNION ALL
            SELECT product_id,-quantity,-amount,-cogs FROM partial_returns
            WHERE occurred_at >= :start AND occurred_at < :stop
        ), totals AS (
            SELECT product_id,sum(qty) qty,sum(revenue) revenue,sum(cogs) cogs FROM events GROUP BY 1
        ), recent AS (
            SELECT DISTINCT i.product_id FROM sale_items i JOIN sales s ON i.sale_id=s.id
            LEFT JOIN (SELECT sale_id,product_id,sum(quantity) qty FROM partial_returns GROUP BY 1,2) t
              ON t.sale_id=s.id AND t.product_id=i.product_id
            WHERE s.occurred_at >= :since AND s.occurred_at < :stop
              AND i.quantity > coalesce(t.qty,0) AND NOT EXISTS (SELECT FROM reversals WHERE sale_id=s.id)
        ), first_receipt AS (
            SELECT i.product_id,min(p.occurred_at::date) AS first_day
            FROM purchases p JOIN purchase_items i ON i.purchase_id=p.id GROUP BY 1
        ), usable AS (
            SELECT product_id,sum(shelf+warehouse) units FROM stock_lots
            WHERE expires_on IS NULL OR expires_on > current_date GROUP BY 1
        )
        SELECT p.code,p.name,p.unit,coalesce(t.qty,0) qty,coalesce(t.revenue,0) revenue,
               coalesce(t.cogs,0) cogs,t.product_id IS NOT NULL AS activity,
               CASE WHEN r.product_id IS NULL AND least(f.first_day,o.occurred_at::date) <= :since
                    THEN coalesce(u.units,0) ELSE 0 END idle,b.average_cost
        FROM products p JOIN stock_balances b ON b.product_id=p.id
        LEFT JOIN totals t ON t.product_id=p.id LEFT JOIN recent r ON r.product_id=p.id
        LEFT JOIN opening_stock o ON o.product_id=p.id LEFT JOIN first_receipt f ON f.product_id=p.id
        LEFT JOIN usable u ON u.product_id=p.id
    """), dict(start=start, stop=today+timedelta(days=1), since=today-timedelta(days=29)))
    items = []
    for row in rows:
        revenue, cost = int(row.revenue), int(row.cogs)
        profit = revenue - cost
        items.append(dict(code=row.code, name=row.name, unit=row.unit, qty=int(row.qty),
                          revenue=revenue, cogs=cost, profit=profit, activity=row.activity,
                          margin=round(100*profit/revenue, 2) if revenue > 0 else None,
                          idle=int(row.idle), capital=int(Decimal(row.idle * row.average_cost).to_integral_value(ROUND_HALF_UP))))
    return items


def classify(items, threshold):
    items.sort(key=lambda i: (-i["profit"], i["code"]))
    positive = sum(max(i["profit"], 0) for i in items)
    cumulative = 0
    for i in items:
        i["abc"] = None
        if i["profit"] > 0:
            i["abc"] = "A" if cumulative*100 < positive*80 else "B" if cumulative*100 < positive*95 else "C"
            cumulative += i["profit"]
        i["low"] = i["revenue"] > 0 and 100*i["profit"] < threshold*i["revenue"]
        i["loss"] = i["profit"] < 0
    return positive


@router.get("/profit")
def report(response: Response, days: Literal["1", "7", "30", "90"] = "30",
           threshold: int = Query(10, ge=0, le=100),
           group: Literal["activity", "low", "loss", "idle", "A", "B", "C", "all"] = "activity",
           q: str = Query("", max_length=100), page: int = Query(1, ge=1, le=1000000)):
    response.headers["Cache-Control"] = "no-store"
    try:
        with catalog_connection() as db:
            db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            db.execute(text("SET LOCAL TIME ZONE 'Asia/Jakarta'"))
            today = db.scalar(text("SELECT current_date"))
            start = today - timedelta(days=int(days)-1)
            items = products(db, start, today)
    except SQLAlchemyError:
        return unavailable()
    positive = classify(items, threshold)
    counts = {k: sum(bool(i[k]) for i in items) for k in ("activity", "low", "loss", "idle")}
    counts.update({k: sum(i["abc"] == k for i in items) for k in "ABC"})
    counts["all"] = len(items)
    totals = {k: sum(i[k] for i in items) for k in ("revenue", "cogs", "profit", "capital")}
    needle = q.strip().casefold()
    matches = [i for i in items if (group == "all" or i["abc"] == group or i.get(group))
               and needle in (i["name"] + " " + i["code"]).casefold()]
    if group == "idle":
        matches.sort(key=lambda i: -i["capital"])
    elif group in ("low", "loss"):
        matches.sort(key=lambda i: i["margin"] if group == "low" else i["profit"])
    return dict(start=start, today=today, totals=totals, positive=positive, counts=counts,
                items=matches[(page-1)*20:page*20], total=len(matches), page=page, limit=20)
