"""Generate fictional counter sales without connecting to PostgreSQL."""
import csv
import json
from datetime import date, timedelta
from pathlib import Path
from random import Random

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "simulation" / "output"
PROFILES = {"regular": 10950, "volume": 100000}
# Five product types per row, five sizes and twenty labels per type.
GROUPS = [
    ("Camilan", "Keripik|Biskuit|Wafer|Kacang|Kerupuk", "g", [25, 50, 75, 100, 150], 2000),
    ("Minuman", "Air mineral|Teh|Kopi susu|Jus|Isotonik", "ml", [200, 250, 330, 500, 600], 3000),
    ("Mi", "Mi goreng|Mi soto|Mi ayam|Mi kari|Bihun", "g", [60, 70, 75, 80, 90], 3000),
    ("Sembako", "Beras|Gula pasir|Tepung terigu|Tepung beras|Ketan", "g", [250, 500, 1000, 2000, 5000], 4500),
    ("Perawatan", "Sabun mandi|Sampo|Kondisioner|Losion|Sabun tangan", "ml", [50, 100, 200, 250, 400], 6000),
    ("Kebersihan", "Detergen cair|Sabun cuci piring|Pembersih lantai|Pelembut|Pewangi", "ml", [50, 100, 250, 500, 800], 2000),
    ("Bumbu", "Kecap manis|Saus sambal|Saus tomat|Kecap asin|Saus tiram", "ml", [50, 100, 150, 200, 250], 3000),
    ("Dapur", "Garam|Lada bubuk|Kaldu|Ketumbar|Bumbu kari", "g", [10, 20, 30, 40, 50], 1500),
    ("Susu", "Susu bubuk|Susu cokelat|Susu kedelai bubuk|Krimer|Susu vanila", "g", [30, 60, 120, 250, 400], 4000),
    ("Kertas", "Tisu wajah|Tisu dapur|Tisu basah|Serbet|Tisu saku", "lembar", [10, 20, 30, 40, 50], 2500),
]
EXAMPLES = {"Sabun mandi": "Lifebuoy", "Sampo": "Sunsilk", "Detergen cair": "Rinso",
            "Sabun cuci piring": "Sunlight", "Mi goreng": "Indomie", "Mi soto": "Mie Sedaap"}


def catalog():
    rng = Random(700)
    rows = []
    for category, kinds, unit, sizes, base in GROUPS:
        for kind in kinds.split("|"):
            for label in range(20):
                brand = EXAMPLES.get(kind, "Demo 00") if label == 0 else f"Demo {label:02}"
                for size in sizes:
                    price = max(1000, round(base * (size / sizes[0]) ** .8 * rng.uniform(.85, 1.2) / 500) * 500)
                    cost = int(price * rng.uniform(.73, .89) / 100) * 100
                    rows.append(dict(code=f"SIM{len(rows)+1:05}", category=category,
                                     name=f"{brand} {kind} {size} {unit}", unit="pak",
                                     cost=cost, retail=price, wholesale=price - max(50, price // 2000 * 100)))
    return rows


def write_rows(path, rows):
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)


def simulate(folder, products, count):
    folder.mkdir(parents=True, exist_ok=True)
    rng = Random(count)
    days = sorted(rng.randrange(365) for _ in range(count))
    months = [dict(receipts=0, revenue=0, cogs=0, expenses=0) for _ in range(12)]
    stock = {p["code"]: rng.randint(5, 40) for p in products}
    opening = stock.copy()
    received = dict.fromkeys(stock, 0)
    popular = [p for p in products if not p["name"].startswith("Demo")] + rng.sample(products, 70)
    expenses = []
    for day in range(365):
        when = date(2026, 1, 1) + timedelta(days=day)
        amount = rng.randint(10, 35) * 1000
        months[when.month - 1]["expenses"] += amount
        expenses.append(dict(day=when, amount=amount))
    write_rows(folder / "expenses.csv", expenses)
    with (folder / "sales.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["id", "timestamp_wib", "method", "total", "cogs"])
        with (folder / "items.csv").open("w", newline="", encoding="utf-8") as lines:
            items = csv.writer(lines)
            items.writerow(["id", "code", "quantity", "price"])
            for number, moment in enumerate(sorted(d * 900 + rng.randrange(900) for d in days), 1):
                day, minute = divmod(moment, 900)
                when = date(2026, 1, 1) + timedelta(days=day)
                stamp = f"{when} {7 + minute // 60:02}:{minute % 60:02}"
                total = cogs = 0
                pool = popular if rng.random() < .65 else products
                for p in rng.sample(pool, rng.choice([1, 1, 2, 2, 3, 4])):
                    code = p["code"]
                    qty = rng.choice([6, 12]) if rng.random() < .04 else rng.choice([1, 1, 1, 2, 3])
                    price = p["wholesale" if qty >= 6 else "retail"]
                    if stock[code] < qty:
                        received[code] += 24
                        stock[code] += 24
                    stock[code] -= qty
                    items.writerow([number, code, qty, price])
                    total += qty * price
                    cogs += qty * p["cost"]
                writer.writerow([number, stamp, "tunai" if rng.random() < .8 else "transfer", total, cogs])
                month = months[when.month - 1]
                month["receipts"] += 1
                month["revenue"] += total
                month["cogs"] += cogs
    balances = []
    for code, left in stock.items():
        shelf = min(left, 8)
        balances.append(dict(code=code, opening=opening[code], received=received[code],
                             shelf=shelf, warehouse=left - shelf))
    write_rows(folder / "stock.csv", balances)
    low = sorted((p for p in products if stock[p["code"]] <= 5),
                 key=lambda p: (stock[p["code"]], p["name"].startswith("Demo")))
    return dict(months=months, low=len(low), reminders=[
        dict(name=p["name"], left=stock[p["code"]], cost=p["cost"]) for p in low[:10]])


if __name__ == "__main__":
    OUTPUT.mkdir(exist_ok=True)
    products = catalog()
    write_rows(OUTPUT / "products.csv", products)
    summary = {key: simulate(OUTPUT / key, products, count) for key, count in PROFILES.items()}
    (ROOT / "frontend/src/simulation.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
