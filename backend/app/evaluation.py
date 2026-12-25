"""Rolling evaluation of net sales through yesterday in Jakarta."""
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Response
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable
from app.forecast import DAYS, compare
from app.restock import sales_history

router = APIRouter(tags=["Forecast"])


def calendar_errors(values, payday):
    """Predict each of the last 28 days using only its preceding 56 days."""
    errors = [0.0] * 3
    for t in range(len(values) - 28, len(values)):
        past = values[t-56:t]
        same_day = past[::7]
        same_phase = [v for i, v in enumerate(past, t-56) if payday[i] == payday[t]]
        for j, group in enumerate((past, same_day, same_phase)):
            errors[j] += abs(values[t] - sum(group) / len(group))
    return [round(error / 28, 3) for error in errors]


def evaluate(db, horizon):
    db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    db.execute(text("SET LOCAL TIME ZONE 'Asia/Jakarta'"))
    today = db.scalar(text("SELECT current_date"))
    products = db.execute(text("""
        SELECT p.id,p.name,p.code,p.unit,least(o.occurred_at::date,h.first_day) AS first_day
        FROM products p LEFT JOIN opening_stock o ON o.product_id=p.id
        LEFT JOIN (SELECT i.product_id,min(p.occurred_at::date) AS first_day
                   FROM purchases p JOIN purchase_items i ON i.purchase_id=p.id GROUP BY 1) h
        ON h.product_id=p.id ORDER BY p.id
    """)).all()
    history = sales_history(db, today, products, minimum_days=56)
    declines, eligible = [], []
    for product in products:
        daily = history.get(product.id)
        if daily is None:
            continue
        before, recent = sum(daily[-56:-28]), sum(daily[-28:])
        info = dict(code=product.code, name=product.name, unit=product.unit)
        if before >= 10 and recent * 5 <= before * 4:
            declines.append(dict(**info, before=before, recent=recent,
                                 drop=round(100 * (before-recent)/before, 1)))
        if product.first_day <= today - timedelta(days=DAYS) and sum(v > 0 for v in daily[:90]) >= 7:
            eligible.append((info, tuple(daily)))
    declines.sort(key=lambda x: (-x["drop"], x["code"]))
    days = [today - timedelta(days=d) for d in range(DAYS, 0, -1)]
    payday = [day.day >= 25 or day.day <= 5 for day in days]
    results = compare(tuple(row for _, row in eligible), horizon)
    items = [dict(**info, **result, calendar=calendar_errors(row, payday), recent=sum(row[-28:]))
             for (info, row), result in zip(eligible, results)]
    items.sort(key=lambda x: (-x["recent"], x["code"]))
    periods = [dict(start=today-timedelta(days=horizon*n),
                    end=today-timedelta(days=horizon*(n-1)+1)) for n in (3,2,1)]
    return dict(through=days[-1], horizon=horizon, periods=periods, total=len(products),
                monitored=len(history), declines=declines, items=items)


@router.get("/evaluation")
def dashboard(response: Response, horizon: Literal["7", "30"] = "7"):
    response.headers["Cache-Control"] = "no-store"
    try:
        with catalog_connection() as db:
            return evaluate(db, int(horizon))
    except SQLAlchemyError:
        return unavailable()
