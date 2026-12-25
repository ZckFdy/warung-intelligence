"""Read-only forecast holdout for synthetic practice databases."""
from collections import defaultdict
from datetime import timedelta
import json
from math import sqrt
import sys

from sqlalchemy import text

from app.forecast import compare, MODELS, DAYS
from app.products import database
from practice import LEGACY, SCENARIO, url


def holdout(series, horizon):
    training = tuple(tuple(row[-(DAYS+horizon):-horizon]) for row in series)
    if not training or any(len(row) != DAYS for row in training):
        raise ValueError("Need 180 training days plus the holdout")
    eligible = [i for i, row in enumerate(training) if sum(v > 0 for v in row[:90]) >= 7]
    results = compare(tuple(training[i] for i in eligible), horizon)
    actual = [sum(series[i][-horizon:]) for i in eligible]
    metrics = {}
    for j, name in enumerate((*MODELS, "Auto")):
        predictions = [r["units"] if name == "Auto" else r["scores"][j]["units"] for r in results]
        errors = [abs(y-p) for y, p in zip(actual, predictions)]
        if errors:
            metrics[name] = dict(mae=round(sum(errors)/len(errors), 2),
                                 rmse=round(sqrt(sum(e*e for e in errors)/len(errors)), 2),
                                 wape=round(100*sum(errors)/sum(actual), 2) if sum(actual) else None)
    return dict(products=len(eligible), units=sum(actual), metrics=metrics)


def benchmark(name):
    if name not in (LEGACY, SCENARIO):
        raise ValueError("Practice only")
    source = url(".env", "DATABASE_URL").set(database=name)
    engine = database(source.render_as_string(hide_password=False))
    with engine.begin() as db:
        db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
        db.execute(text("SET LOCAL TIME ZONE 'Asia/Jakarta'"))
        if not db.scalar(text("SELECT practice FROM store_mode WHERE singleton")):
            raise ValueError("Practice only")
        through = db.scalar(text("""
            SELECT max(s.occurred_at::date) FROM sales s JOIN requests r ON r.id=s.request_id
            WHERE r.payload_fingerprint='synthetic' AND s.occurred_at < current_date
        """))
        if through is None:
            raise ValueError("No complete synthetic receipts")
        start = through - timedelta(days=DAYS+29)
        series = defaultdict(lambda: [0]*(DAYS+30))
        for pid, day, units in db.execute(text("""
            SELECT i.product_id,s.occurred_at::date,sum(i.quantity)
            FROM sales s JOIN sale_items i ON i.sale_id=s.id
            JOIN requests r ON s.request_id=r.id AND r.payload_fingerprint='synthetic'
            WHERE s.occurred_at >= :start AND s.occurred_at < :stop
            GROUP BY 1,2 ORDER BY 1,2
        """), dict(start=start, stop=through+timedelta(days=1))):
            series[pid][(day-start).days] = int(units)
    return dict(through=str(through), **{
        str(h): holdout(list(series.values()), h) for h in (7,30)
    })


if __name__ == "__main__":
    if sys.argv[1:] not in ([], ["--compare"]):
        raise SystemExit("Optional argument --compare adds the H22 reference")
    names = (LEGACY, SCENARIO) if sys.argv[1:] else (SCENARIO,)
    print(json.dumps({name: benchmark(name) for name in names}, indent=2))
