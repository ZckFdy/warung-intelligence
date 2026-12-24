"""Synthetic daily inventory snapshots. No operational data or database access."""
from datetime import date, timedelta
from random import Random

START = date(2026, 9, 1)
DAYS = 90
SEED = 42
VERSION = "synthetic-v1"
# Typical weekday sales, weekend increase, maximum absolute random variation.
PROFILES = {"MI01": (10, 4, 3), "SU01": (6, 2, 2), "TE01": (4, 3, 2)}


def simulate():
    rows = []
    for index, (code, (base, weekend, noise)) in enumerate(PROFILES.items()):
        rng = Random(SEED + index)
        stock = 0
        for i in range(DAYS):
            day = START + timedelta(days=i)
            opened = i != 16
            complete = i != 28 + index
            demand = base + (weekend if day.weekday() >= 5 else 0) + rng.randint(-noise, noise)
            if i == 9 + index:
                demand = 0  # Open with inventory and no purchases by customers.
            # Delay replenishment in October to exercise censored demand.
            delayed = 40 + index <= i <= 45 + index
            received = 5 * base if opened and not delayed and stock < 2 * base else 0
            available = stock + received
            sold = min(available, demand) if opened else 0
            closing = available - sold
            rows.append(dict(
                source="synthetic", dataset_version=VERSION, date=day, product_id=code,
                units_sold=sold if complete else None, opening_stock=stock,
                units_received=received, closing_stock=closing if complete else None,
                stockout_flag=(opened and closing == 0) if complete else None,
                store_open=opened, complete_day=complete,
            ))
            stock = closing
    return rows


def validate(rows):
    expected = {(code, START + timedelta(days=i)) for code in PROFILES for i in range(DAYS)}
    keys = {(r["product_id"], r["date"]) for r in rows}
    if keys != expected or len(rows) != len(keys):
        raise ValueError("Missing or duplicate product days")
    previous = {}
    for row in sorted(rows, key=lambda r: r["date"]):
        code = row["product_id"]
        if row["source"] != "synthetic" or row["dataset_version"] != VERSION:
            raise ValueError("Unexpected data source")
        if previous.get(code) is not None and row["opening_stock"] != previous[code]:
            raise ValueError("Inventory discontinuity")
        previous[code] = row["closing_stock"]
        if not row["complete_day"]:
            if row["units_sold"] is not None or row["stockout_flag"] is not None:
                raise ValueError("Unknown sales must stay missing")
            continue
        for field in ("opening_stock", "units_received", "units_sold", "closing_stock"):
            if type(row[field]) is not int or row[field] < 0:
                raise ValueError("Invalid quantity")
        if row["opening_stock"] + row["units_received"] - row["units_sold"] != row["closing_stock"]:
            raise ValueError("Inventory mismatch")
        if not row["store_open"] and row["units_sold"]:
            raise ValueError("Sale on closed day")
        if row["stockout_flag"] != (row["store_open"] and row["closing_stock"] == 0):
            raise ValueError("Invalid stockout flag")
