"""Owner insights from a consistent, read-only Jakarta snapshot."""
from datetime import timedelta

from fastapi import APIRouter
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable
from app.dashboard import daily_activity

router = APIRouter(tags=["Finance"])


def turnover(db, today):
    start = today - timedelta(days=30)
    previous = start - timedelta(days=30)
    # Each closing balance persists until the next movement day.
    first, capital = db.execute(text("""
        WITH changes AS (
            SELECT product_id, occurred_at::date AS day, sum(delta) AS units
            FROM stock_movements WHERE occurred_at < :today GROUP BY 1, 2
        ), spans AS (
            SELECT product_id, day, sum(units) OVER w AS closing,
                   lead(day, 1, :today) OVER w AS stop
            FROM changes WINDOW w AS (PARTITION BY product_id ORDER BY day)
        )
        SELECT min(day), sum(closing * average_cost *
               greatest(0, stop - greatest(day, :start))) / 30
        FROM spans JOIN stock_balances USING (product_id)
    """), dict(start=start, today=today)).one()
    days = (today - first).days if first else 0
    gross = prior = cogs = 0
    for row in daily_activity(db, previous, today):
        profit = int(row["revenue"] - row["cogs"])
        if row["day"] >= start:
            gross += profit
            cogs += int(row["cogs"])
        else:
            prior += profit
    valid = days >= 30
    return dict(start=start, end=today - timedelta(days=1), previous_start=previous,
                history_days=days, gross=gross if valid else None, cogs=cogs if valid else None,
                previous=prior if days >= 60 else None,
                capital=round(capital) if valid else None,
                turns=float(cogs / capital) if valid and capital > 0 and cogs >= 0 else None)


def snapshot(db):
    db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    db.execute(text("SET LOCAL TIME ZONE 'Asia/Jakarta'"))
    return db.scalar(text("SELECT current_date"))


@router.get("/turnover")
def report():
    try:
        with catalog_connection() as db:
            return turnover(db, snapshot(db))
    except SQLAlchemyError:
        return unavailable()
