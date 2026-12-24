"""Reconcile every generated receipt and closing balance."""
import csv
import json
from collections import Counter
from datetime import datetime
from unittest import TestCase

from generate import OUTPUT, PROFILES, ROOT


def rows(path):
    with path.open(encoding="utf-8") as f:
        yield from csv.DictReader(f)


class Simulation(TestCase):
    def test_outputs(self):
        products = list(rows(OUTPUT / "products.csv"))
        self.assertEqual(len(products), 5000)
        self.assertEqual(len({p["name"] for p in products}), 5000)
        catalog = {p["code"]: p for p in products}
        self.assertEqual(len(catalog), 5000)
        summary = json.loads((ROOT / "frontend/src/simulation.json").read_text(encoding="utf8"))
        for profile, count in PROFILES.items():
            folder = OUTPUT / profile
            sales, costs, sold = Counter(), Counter(), Counter()
            for item in rows(folder / "items.csv"):
                key, code = item["id"], item["code"]
                qty, price = int(item["quantity"]), int(item["price"])
                self.assertGreater(qty, 0)
                self.assertEqual(price, int(catalog[code]["wholesale" if qty >= 6 else "retail"]))
                sold[code] += qty
                sales[key] += qty * price
                costs[key] += qty * int(catalog[code]["cost"])
            months = [Counter() for _ in range(12)]
            for row in rows(folder / "sales.csv"):
                stamp = datetime.fromisoformat(row["timestamp_wib"])
                self.assertTrue(stamp.year == 2026 and 7 <= stamp.hour < 22)
                total, cost = int(row["total"]), int(row["cogs"])
                self.assertEqual((sales.pop(row["id"]), costs.pop(row["id"])), (total, cost))
                months[stamp.month-1].update(receipts=1, revenue=total, cogs=cost)
            self.assertFalse(sales)
            for expense in rows(folder / "expenses.csv"):
                months[int(expense["day"][5:7])-1]["expenses"] += int(expense["amount"])
            self.assertEqual(sum(m["receipts"] for m in months), count)
            self.assertEqual(months, summary[profile]["months"])
            balances = {}
            for row in rows(folder / "stock.csv"):
                code = row["code"]
                left = int(row["shelf"]) + int(row["warehouse"])
                self.assertGreaterEqual(left, 0)
                self.assertEqual(left, int(row["opening"]) + int(row["received"]) - sold[code])
                balances[code] = left
            self.assertEqual(balances.keys(), catalog.keys())
            self.assertEqual(sum(q <= 5 for q in balances.values()), summary[profile]["low"])
