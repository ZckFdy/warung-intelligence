"""Two-item Apriori over distinct products on nonempty net receipts."""
from collections import Counter
from datetime import timedelta
from itertools import combinations
from typing import Literal

from fastapi import APIRouter, Query, Response
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable

router = APIRouter(tags=["Sales"])


def analyze(rows, minimum, q, page, order, *, eligible=None):
    baskets, products = {}, {}
    for sale, pid, code, name in rows:
        baskets.setdefault(sale, set()).add(pid)
        products[pid] = dict(code=code, name=name)
    n = len(baskets)
    singles = Counter(pid for basket in baskets.values() for pid in basket)
    frequent = {pid for pid, count in singles.items() if count >= minimum}
    pairs = Counter(pair for basket in baskets.values()
                    for pair in combinations(sorted(basket & frequent), 2))
    needle = q.strip().casefold()
    matches = {pid for pid in frequent if needle in
               (products[pid]["code"] + " " + products[pid]["name"]).casefold()}
    found = []
    for (a, b), count in pairs.items():
        if count < minimum or (a not in matches and b not in matches):
            continue
        if eligible is not None and (products[a]["code"] not in eligible or
                                     products[b]["code"] not in eligible or
                                     count*n <= singles[a]*singles[b]):
            continue
        # Put the searched product first, otherwise show the stronger direction first.
        if a not in matches or (b in matches and singles[b] < singles[a]):
            a, b = b, a
        found.append(dict(left=dict(**products[a], receipts=singles[a]),
                          right=dict(**products[b], receipts=singles[b]),
                          count=count, support=count/n, lift=count*n/(singles[a]*singles[b]),
                          forward=count/singles[a], reverse=count/singles[b]))
    found.sort(key=lambda p: (-p[order], -p["count"], -p["lift"], p["left"]["code"], p["right"]["code"]))
    return dict(receipts=n, multi=sum(len(b) > 1 for b in baskets.values()),
                total=len(found), page=page, limit=20, items=found[(page-1)*20:page*20])


def basket_rows(db, start):
    return db.execute(text("""
        SELECT s.id,p.id,p.code,p.name FROM sales s
        JOIN sale_items i ON i.sale_id=s.id JOIN products p ON p.id=i.product_id
        LEFT JOIN (SELECT sale_id,product_id,sum(quantity) qty FROM partial_returns
                   GROUP BY 1,2) t ON t.sale_id=s.id AND t.product_id=p.id
        WHERE s.occurred_at >= :start AND s.occurred_at < current_date+1
          AND i.quantity > coalesce(t.qty,0)
          AND NOT EXISTS (SELECT FROM reversals WHERE sale_id=s.id)
    """), dict(start=start)).all()


@router.get("/baskets")
def report(response: Response, days: Literal["7", "30", "90", "180"] = "90",
           minimum: int = Query(5, ge=1, le=1000000), q: str = Query("", max_length=100),
           order: Literal["count", "lift", "forward"] = "count",
           page: int = Query(1, ge=1, le=1000000)):
    response.headers["Cache-Control"] = "no-store"
    try:
        with catalog_connection() as db:
            db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            db.execute(text("SET LOCAL TIME ZONE 'Asia/Jakarta'"))
            today = db.scalar(text("SELECT current_date"))
            start = today - timedelta(days=int(days)-1)
            rows = basket_rows(db, start)
        return dict(start=start, today=today, **analyze(rows, minimum, q, page, order))
    except SQLAlchemyError:
        return unavailable()
