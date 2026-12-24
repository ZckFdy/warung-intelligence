"""Measure H20 on a separate synthetic holdout, never on a store export."""
import csv
import json
from datetime import date, timedelta
from pathlib import Path

from app.forecast import DAYS, MODELS, compare

DATA = Path(__file__).resolve().parents[1] / "simulation" / "output"
ORIGIN = date(2026, 12, 2)
START = ORIGIN - timedelta(days=DAYS)


def sample(profile):
    with (DATA / "products.csv").open(encoding="utf8") as f:
        names = {r["code"]: r["name"] for r in csv.DictReader(f)}
        matrix = {code: [0] * (DAYS + 30) for code in names}
    with (DATA / profile / "sales.csv").open(encoding="utf8") as f:
        offsets = {r["id"]: (date.fromisoformat(r["timestamp_wib"][:10]) - START).days
                   for r in csv.DictReader(f)}
    with (DATA / profile / "items.csv").open(encoding="utf8") as f:
        for row in csv.DictReader(f):
            i = offsets[row["id"]]
            if 0 <= i < DAYS + 30:
                matrix[row["code"]][i] += int(row["quantity"])
    codes = [code for code, row in matrix.items() if sum(v > 0 for v in row[:90]) >= 7]
    return [names[code] for code in codes], [matrix[code] for code in codes]


def run(profile, horizon):
    names, rows = sample(profile)
    results = compare(tuple(tuple(row[:DAYS]) for row in rows), horizon)
    actual = [sum(row[DAYS:DAYS+horizon]) for row in rows]
    # Pick examples by pre-test sales only. Every generated label here is synthetic.
    examples = sorted(range(len(rows)), key=lambda i: -sum(rows[i][DAYS-28:DAYS]))[:5]
    report = {"eligible": len(rows), "scores": [], "examples": [
        {"name": names[i], "actual": actual[i], "units": [s["units"] for s in results[i]["scores"]],
         "selected": results[i]["units"]} for i in examples
    ]}
    for index, name in enumerate((*MODELS, "Selected")):
        forecasts = [r["units"] if name == "Selected" else r["scores"][index]["units"] for r in results]
        error = sum(abs(pred - obs) for pred, obs in zip(forecasts, actual))
        score = dict(model=name, mae=round(error / len(rows), 2),
                     wape=round(100 * error / sum(actual), 2) if sum(actual) else None)
        print(profile, horizon, len(rows), name, score["mae"], score["wape"])
        report["scores"].append(score)
    return report


if __name__ == "__main__":
    print("Scenario / days / eligible SKUs / model / MAE in packs / WAPE percent")
    reports = {profile: {days: run(profile, days) for days in (7, 30)}
               for profile in ("regular", "volume")}
    output = DATA.parents[1] / "frontend" / "src" / "forecast-demo.json"
    output.write_text(json.dumps(reports, indent=2) + "\n", encoding="utf8")
