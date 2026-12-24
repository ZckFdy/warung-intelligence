"""One-day walk-forward evaluation, fitted separately for each synthetic SKU."""
import csv
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from statistics import mean

import numpy as np
from sklearn.linear_model import LinearRegression
from sklearn.tree import DecisionTreeRegressor

from chart import write_chart
from simulation import PROFILES, SEED, VERSION, simulate, validate

ROOT = Path(__file__).resolve().parents[1]
VALIDATION = date(2026, 11, 2)
TEST = date(2026, 11, 16)
BASELINE = "weekly"
MODELS = (BASELINE, "linear", "tree")


def split(day):
    return "train" if day < VALIDATION else "validation" if day < TEST else "test"


def exclusion(row):
    if not row["complete_day"]:
        return "missing"
    if not row["store_open"]:
        return "closed"
    if row["stockout_flag"] is not False:
        return "stockout"
    return ""


def features(rows):
    calendar = {(r["product_id"], r["date"]): r for r in rows}
    for row in rows:
        day, code = row["date"], row["product_id"]
        past = [calendar.get((code, day - timedelta(days=i))) for i in range(1, 8)]
        reason = exclusion(row)
        if any(r is None or exclusion(r) for r in past):
            yield dict(row, split=split(day), excluded=reason or "history",
                       lag_1=None, lag_7=None, mean_7=None)
        else:
            values = [r["units_sold"] for r in past]
            yield dict(row, split=split(day), excluded=reason, lag_1=values[0],
                       lag_7=values[-1], mean_7=mean(values))


def matrix(rows):
    return [[r["lag_1"], r["lag_7"], r["mean_7"], int(r["date"].weekday() >= 5)]
            for r in rows]


def scores(actual, predicted):
    errors = np.array(actual) - np.array(predicted)
    return float(np.mean(abs(errors))), float(np.sqrt(np.mean(errors ** 2)))


def evaluate(rows):
    metrics, predictions, decisions = [], [], []
    for code in PROFILES:
        usable = [r for r in rows if r["product_id"] == code and not r["excluded"]]
        chosen = None
        for period, cutoff in (("validation", VALIDATION), ("test", TEST)):
            train = [r for r in usable if r["date"] < cutoff]
            target = [r for r in usable if r["split"] == period]
            if not train or not target:
                raise ValueError(f"Insufficient history for {code} in {period}")
            methods = {
                BASELINE: None,
                "linear": LinearRegression(),
                "tree": DecisionTreeRegressor(max_depth=3, min_samples_leaf=4, random_state=SEED),
            }
            results = {}
            for name, model in methods.items():
                if chosen and name not in {BASELINE, chosen}:
                    continue
                if model is None:
                    predicted = [r["lag_7"] for r in target]
                else:
                    model.fit(matrix(train), [r["units_sold"] for r in train])
                    predicted = np.maximum(0, model.predict(matrix(target)))
                mae, rmse = scores([r["units_sold"] for r in target], predicted)
                results[name] = mae
                meta = dict(source="synthetic", dataset_version=VERSION, product_id=code,
                            split=period, model=name)
                metrics.append(dict(**meta, train_days=len(train), scored_days=len(target),
                                    mae=mae, rmse=rmse))
                for r, value in zip(target, predicted, strict=True):
                    predictions.append(dict(**meta, date=r["date"], actual=r["units_sold"],
                                            prediction=float(value), absolute_error=abs(r["units_sold"] - float(value))))
            if period == "validation":
                # Dict order breaks equal MAE in favor of the simpler method.
                chosen = min(results, key=results.get)
            else:
                demo = chosen if results[chosen] < results[BASELINE] else BASELINE
                decisions.append(dict(source="synthetic", dataset_version=VERSION, product_id=code,
                                      validation_winner=chosen, demo=demo,
                                      weekly_test_mae=results[BASELINE], selected_test_mae=results[chosen]))
    return metrics, predictions, decisions


def write_csv(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def main():
    raw = simulate()
    validate(raw)
    rows = list(features(raw))
    metrics, predictions, decisions = evaluate(rows)
    write_csv(ROOT / "data/synthetic_daily.csv", raw)
    for name, records in (("features", rows), ("metrics", metrics),
                          ("predictions", predictions), ("decisions", decisions)):
        write_csv(ROOT / f"reports/synthetic_{name}.csv", records)
    write_chart(ROOT / "reports/synthetic_sales.svg", rows)
    print(Counter(r["excluded"] or r["split"] for r in rows))
    for decision in decisions:
        print(decision)


if __name__ == "__main__":
    main()
