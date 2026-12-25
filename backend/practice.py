"""Create a fresh loopback-only training database. Never reset an existing database."""
from collections import defaultdict
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
import os
from pathlib import Path
from random import Random
from getpass import getpass
import sys

from alembic import command
from alembic.config import Config
from dotenv import dotenv_values
import psycopg
from psycopg import sql
from sqlalchemy import make_url

from app.accounts import set_password

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent))
from simulation.patterns import products as scenario_products, Shopper, volumes

LEGACY = "lismatrix_practice_h22"
SCENARIO = "lismatrix_practice_h30"
ACTIVE = ROOT / ".local/h30-active"
NAME = SCENARIO if ACTIVE.is_file() else LEGACY


def seed(db):
    db.execute("SET LOCAL TIME ZONE 'Asia/Jakarta'")
    if db.info.dbname != SCENARIO or db.execute("SELECT EXISTS (SELECT FROM products)").fetchone()[0]:
        raise RuntimeError("Requires an empty H30 practice database")
    start = db.execute("SELECT current_date - 365").fetchone()[0]
    rng = Random(22)
    products = scenario_products()
    shopper = Shopper(products)
    suppliers = ["Demo " + x for x in ("Makmur", "Sentosa", "Sejahtera", "Abadi", "Bersama", "Utama")]
    rows = defaultdict(list)
    stock = defaultdict(int)
    average = defaultdict(Decimal)
    lots = defaultdict(list)

    def request(kind, when):
        rid = len(rows["requests"]) + 1
        rows["requests"].append((f"sim-{rid}", kind, "synthetic", when))
        return rid

    def receive(i, quantity, when, turn):
        p = products[i]
        sid = (i + turn) % len(suppliers)
        price = max(100, p["cost"] + (sid % 3 - 1) * 100 + (turn % 3) * 50)
        rid = request("purchase", when)
        rows["purchases"].append((f"BM-{rid:06}", sid + 1, suppliers[sid], when, quantity * price, rid))
        lid = len(rows["purchases"])
        rows["purchase_items"].append((lid, i, p["code"], p["name"], "pak", quantity, price, "pak"))
        lot = [i, lid, "shelf", quantity, 0]
        rows["stock_lots"].append(lot)
        lots[i].append(lot)
        rows["stock_movements"].append((i, lid, None, quantity, when))
        value = stock[i] * average[i] + quantity * price
        stock[i] += quantity
        average[i] = (value / stock[i]).quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)

    for i, p in products.items():
        rows["products"].append((p["code"], p["name"], p["category"], "pak", p["retail"], 5, 6, p["wholesale"]))
        receive(i, rng.randint(3, 14), datetime.combine(start, datetime.min.time()).replace(hour=7), 0)

    for day, count in enumerate(volumes(start)):
        opening = datetime.combine(start + timedelta(days=day), datetime.min.time()).replace(hour=7)
        rows["expenses"].append((request("expense", opening), "Operasional", rng.randint(10, 35)*1000, opening))
        for minute in sorted(rng.sample(range(2, 900), count)):
            when = opening + timedelta(minutes=minute)
            total = 0
            sale = len(rows["sales"]) + 1
            for i in shopper.basket(opening.date()):
                p = products[i]
                qty = rng.choice([1, 1, 1, 2, 3, 6])
                if stock[i] < qty:
                    receive(i, 12, when - timedelta(seconds=1), len(lots[i]))
                price = p["wholesale"] if qty >= 6 else p["retail"]
                total += price * qty
                rows["sale_items"].append((sale, i, p["code"], p["name"], "pak", qty, price, average[i]))
                line = len(rows["sale_items"])
                left = qty
                for lot in lots[i]:
                    take = min(left, lot[3])
                    if take:
                        rows["sale_allocations"].append((line, lot[1], take))
                        lot[3] -= take
                        left -= take
                    if not left:
                        break
                stock[i] -= qty
                rows["stock_movements"].append((i, None, line, -qty, when))
            rid = request("sale", when)
            rows["sales"].append((f"PJ-{rid:06}", when, total, total, rid, total if rng.random() < .2 else 0))

    rows["suppliers"] = [(name,) for name in suppliers]
    rows["stock_balances"] = [(i, stock[i], average[i]) for i in products]
    # COPY in dependency order. Fresh identity sequences follow the row order.
    for table in (
        "products(code,name,category,unit,sale_price,minimum_stock,wholesale_min,wholesale_price)",
        "suppliers(name)", "stock_balances(product_id,quantity,average_cost)",
        "requests(key,operation,payload_fingerprint,created_at)",
        "purchases(number,supplier_id,supplier_name,occurred_at,total,request_id)",
        "purchase_items(purchase_id,product_id,code,name,unit,quantity,unit_cost,base_unit)",
        "stock_lots(product_id,purchase_item_id,received_at,shelf,warehouse)",
        "sales(number,occurred_at,total,paid,request_id,transfer)",
        "sale_items(sale_id,product_id,code,name,unit,quantity,unit_price,unit_cost)",
        "sale_allocations(sale_item_id,lot_id,quantity)",
        "stock_movements(product_id,purchase_item_id,sale_item_id,delta,occurred_at)",
        "expenses(request_id,category,amount,occurred_at)",
    ):
        with db.cursor().copy("COPY " + table + " FROM STDIN") as stream:
            for row in rows[table.split("(")[0]]:
                stream.write_row(row)
    verify(db)


def verify(db):
    result = db.execute("""
        SELECT (SELECT count(*) FROM products), (SELECT count(*) FROM sales),
               (SELECT count(DISTINCT occurred_at::date) FROM sales),
               (SELECT count(*) FROM suppliers),
               (SELECT count(*) FROM stock_balances b
                 JOIN (SELECT product_id, sum(delta) AS net FROM stock_movements GROUP BY 1) m USING(product_id)
                 JOIN (SELECT product_id, sum(shelf+warehouse) AS held FROM stock_lots GROUP BY 1) l USING(product_id)
                 WHERE quantity=net AND net=held),
               (SELECT count(*) FROM sales s JOIN
                   (SELECT sale_id, sum(quantity*unit_price) AS expected FROM sale_items GROUP BY 1) i
                   ON i.sale_id=s.id WHERE total=expected)
    """).fetchone()
    if result != (5000, 10950, 365, 6, 5000, 10950):
        raise RuntimeError(result)
    print("Verified products, receipts, days, suppliers, balances and totals", result)


def url(path, key):
    value = make_url(dotenv_values(ROOT / path)[key])
    if value.host not in ("127.0.0.1", "localhost", "::1") or value.query:
        raise RuntimeError("Use a local PostgreSQL URL without overrides")
    return value


def practice_url(value, name=NAME):
    return value.set(database=name).render_as_string(hide_password=False)


def create(prompt=getpass):
    admin = url(".local/admin.env", "ADMIN_DATABASE_URL")
    owner = url(".local/migration.env", "MIGRATION_DATABASE_URL")
    if admin.port != owner.port:
        raise RuntimeError("Use the same local cluster")
    with psycopg.connect(admin.render_as_string(hide_password=False), autocommit=True) as db:
        db.execute(sql.SQL("CREATE DATABASE {} OWNER {}").format(sql.Identifier(SCENARIO), sql.Identifier(owner.username)))
    os.environ["MIGRATION_DATABASE_URL"] = practice_url(owner, SCENARIO)
    command.upgrade(Config(str(ROOT / "alembic.ini")), "head")
    with psycopg.connect(practice_url(owner, SCENARIO)) as db:
        if db.info.dbname != SCENARIO:
            raise RuntimeError("Unexpected practice database")
        db.execute("UPDATE store_mode SET practice=true WHERE singleton")
        for grant in sorted(ROOT.glob("grant_*.sql")):
            db.execute(grant.read_text(encoding="utf8"))
        seed(db)
        for role in ("owner", "helper"):
            set_password(db, role, prompt("Practice password for " + role + " "))
    ACTIVE.touch()


if __name__ == "__main__":
    if sys.argv[1:] == ["create"]:
        create()
    elif sys.argv[1:] == ["serve"]:
        import uvicorn
        os.environ["DATABASE_URL"] = practice_url(url(".env", "DATABASE_URL"))
        os.environ["LISMATRIX_PRACTICE"] = "1"
        uvicorn.run("app.main:app", host="127.0.0.1", port=8022, access_log=False)
    else:
        raise SystemExit("Choose create or serve")
