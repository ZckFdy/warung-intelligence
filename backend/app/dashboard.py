"""Owner dashboard. Calendar periods in Jakarta, current balances in one snapshot."""
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, Query, Response
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection
from app.finance import unavailable

router = APIRouter(tags=["Finance"])


def boundaries(day, period):
    if period == "month":
        index = day.year * 12 + day.month - 1
        return [date(i // 12, i % 12 + 1, 1) for i in range(index - 6, index + 2)]
    length = 7 if period == "week" else 1
    start = day - timedelta(days=day.weekday() if length == 7 else 0)
    return [start + timedelta(days=i * length) for i in range(-6, 2)]


def daily_activity(db, first, stop):
    # Use the same line-level rounded costs as the daily financial report.
    return db.execute(text("""
        WITH activity AS (
            SELECT s.occurred_at, i.subtotal AS revenue, i.cogs, 0 AS expenses,
                   0 AS loss, s.id AS receipt
            FROM sales s JOIN sale_items i ON i.sale_id=s.id
            WHERE s.occurred_at >= :first AND s.occurred_at < :stop
            UNION ALL
            SELECT r.occurred_at, -i.subtotal, -i.cogs, 0, 0, NULL
            FROM reversals r JOIN sale_items i ON i.sale_id=r.sale_id
            WHERE r.occurred_at >= :first AND r.occurred_at < :stop
            UNION ALL
            SELECT occurred_at,-amount,-cogs,0,0,NULL FROM partial_returns
            WHERE occurred_at >= :first AND occurred_at < :stop
            UNION ALL
            SELECT occurred_at, 0, 0, amount, 0, NULL FROM expenses
            WHERE occurred_at >= :first AND occurred_at < :stop
            UNION ALL
            SELECT occurred_at, 0, 0, 0, amount, NULL FROM stock_counts
            WHERE occurred_at >= :first AND occurred_at < :stop AND delta < 0 AND reason <> 'family'
        )
        SELECT occurred_at::date AS day, sum(revenue) AS revenue, sum(cogs) AS cogs,
               sum(expenses) AS expenses, sum(loss) AS loss, count(DISTINCT receipt) AS receipts
        FROM activity GROUP BY 1
    """), dict(first=first, stop=stop)).mappings()


def overview(db, day, period, today):
    edges = boundaries(day, period)
    series = [dict(start=start, end=min(edges[i+1] - timedelta(days=1), today),
                   revenue=0, receipts=0, cogs=0, expenses=0, loss=0)
              for i, start in enumerate(edges[:-1])]
    args = dict(first=edges[0], start=edges[-2], stop=series[-1]["end"] + timedelta(days=1))
    for row in daily_activity(db, args["first"], args["stop"]):
        bucket = next(b for b in series if b["start"] <= row["day"] <= b["end"])
        for key in ("revenue", "cogs", "expenses", "loss", "receipts"):
            bucket[key] += int(row[key])
    for bucket in series:
        bucket["profit"] = bucket["revenue"] - bucket["cogs"] - bucket["expenses"] - bucket["loss"]

    products = db.execute(text("""
        WITH sold AS (
            SELECT i.product_id, count(DISTINCT s.id) AS receipts, sum(i.quantity-coalesce(t.qty,0)) AS qty,
                   sum(i.subtotal-coalesce(t.amount,0)) AS revenue
            FROM sales s JOIN sale_items i ON i.sale_id=s.id
            LEFT JOIN (SELECT sale_id,product_id,sum(quantity) qty,sum(amount) amount FROM partial_returns
                       WHERE occurred_at < :stop GROUP BY 1,2) t ON t.sale_id=s.id AND t.product_id=i.product_id
            WHERE s.occurred_at >= :start AND s.occurred_at < :stop AND i.quantity>coalesce(t.qty,0)
              AND NOT EXISTS (SELECT FROM reversals WHERE sale_id=s.id AND occurred_at < :stop) GROUP BY i.product_id
        ), ranked AS (
            SELECT p.id, p.name, p.code, p.unit, coalesce(s.receipts,0) AS receipts,
                   coalesce(s.qty,0) AS qty, coalesce(s.revenue,0) AS revenue,
                   row_number() OVER (ORDER BY s.receipts DESC NULLS LAST, s.revenue DESC, p.id) AS best,
                   row_number() OVER (ORDER BY coalesce(s.receipts,0), coalesce(s.revenue,0), p.id) AS slow
            FROM products p JOIN stock_balances b ON p.id=b.product_id
            LEFT JOIN sold s ON s.product_id=p.id WHERE b.quantity > 0 OR s.receipts > 0
        )
        SELECT * FROM ranked WHERE best <= 5 OR slow <= 5
    """), args).mappings().all()
    stock = db.execute(text("""
        WITH lots AS (
            SELECT product_id,
                sum(shelf+warehouse) FILTER (WHERE expires_on <= current_date) AS expired,
                sum(shelf+warehouse) FILTER (WHERE expires_on BETWEEN current_date+1 AND current_date+30) AS soon,
                min(expires_on) FILTER (WHERE expires_on <= current_date+30) AS expiry
            FROM stock_lots WHERE shelf>0 OR warehouse>0 GROUP BY product_id
        ), inventory AS (
            SELECT p.id, p.code, p.name, p.unit, b.quantity, p.minimum_stock,
                   coalesce(l.expired,0) AS expired, coalesce(l.soon,0) AS soon, l.expiry,
                   b.quantity - coalesce(l.expired,0) AS usable
            FROM products p JOIN stock_balances b ON b.product_id=p.id LEFT JOIN lots l ON l.product_id=p.id
        )
        , ranked AS (SELECT *, count(*) OVER () AS total,
            count(*) FILTER (WHERE usable <= minimum_stock) OVER () AS low_count,
            count(*) FILTER (WHERE expired+soon>0) OVER () AS expiry_count,
            row_number() OVER (ORDER BY usable-minimum_stock, id) AS low_rank,
            row_number() OVER (ORDER BY expiry NULLS LAST, id) AS expiry_rank
        FROM inventory) SELECT * FROM ranked WHERE low_rank <= 5 OR expiry_rank <= 5
    """)).mappings().all()
    balances = db.execute(text("""
        SELECT (SELECT coalesce(sum(credit),0) FROM sales s WHERE NOT EXISTS (SELECT FROM reversals WHERE sale_id=s.id))
                - (SELECT coalesce(sum(amount),0) FROM repayments) AS receivable,
               (SELECT coalesce(sum(total-advance),0) FROM purchases WHERE due_on IS NOT NULL)
                - (SELECT coalesce(sum(amount),0) FROM supplier_payments) AS payable
    """)).mappings().one()
    def top(rows, key, predicate):
        return [dict(r) for r in sorted(rows, key=lambda r: r[key]) if predicate(r)][:5]

    return dict(today=today, period=period, series=series, balances=dict(balances),
                best=top(products, "best", lambda p: p["receipts"] > 0),
                slow=top(products, "slow", lambda p: True),
                total=stock[0]["total"] if stock else 0,
                low_count=stock[0]["low_count"] if stock else 0,
                expiry_count=stock[0]["expiry_count"] if stock else 0,
                low=top(stock, "low_rank", lambda p: p["usable"] <= p["minimum_stock"]),
                expiry=top(stock, "expiry_rank", lambda p: p["expiry"] is not None))


@router.get("/dashboard")
def dashboard(response: Response, period: Literal["day", "week", "month"] = "day",
              anchor: date | None = Query(None)):
    response.headers["Cache-Control"] = "no-store"
    try:
        with catalog_connection() as db:
            db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            db.execute(text("SET LOCAL TIME ZONE 'Asia/Jakarta'"))
            today = db.scalar(text("SELECT current_date"))
            if anchor and (anchor > today or anchor.year < 2):
                return JSONResponse(status_code=422, content={"message": "Pilih tanggal sampai hari ini."})
            return overview(db, anchor or today, period, today)
    except SQLAlchemyError:
        return unavailable()
