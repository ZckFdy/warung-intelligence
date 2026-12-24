from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.main import app

pytestmark = pytest.mark.usefixtures("owner_api")
client = TestClient(app)
url = "/api/v1/purchases"
line = dict(product_id=1, quantity=10, unit_cost=2500)


def submit(key, *items):
    return client.post(url, headers={"Idempotency-Key": key},
                       json={"supplier_id": 1, "items": list(items)})


def history():
    return client.get("/api/v1/products/1/movements").json()


@pytest.fixture
def shop(empty_database, monkeypatch):
    command.upgrade(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    assert client.post("/api/v1/suppliers", json={"name": "Toko Jaya"}).status_code == 201
    for code in ["MI01", "SU01"]:
        assert client.post("/api/v1/products", json=dict(code=code, name=code, unit="pcs",
                           sale_price=3500, minimum_stock=7)).status_code == 201
    return empty_database


def test_terms_and_supplier_retries(shop):
    def buy(key, **terms):
        return client.post(url, headers={"Idempotency-Key": key},
                           json=dict(supplier_id=1, items=[line], **terms))

    with psycopg.connect(shop) as db:
        today = str(db.execute("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date").fetchone()[0])
    assert buy("bad", advance=5000).status_code == 422
    assert buy("late", due_on="2000-01-01").status_code == 422
    assert buy("full", advance=25000, due_on=today).status_code == 422
    assert history()["quantity"] == 0
    receipt = buy("terms", advance=5000, due_on=today).json()
    assert receipt == buy("terms", advance=5000, due_on=today).json()
    assert receipt["total"] == 25000 and receipt["advance"] == 5000
    bills = "/api/v1/payables"
    bill = client.get(bills).json()["items"][0]
    def reminders():
        return client.get("/api/v1/reports/daily?date=" + today).json()["current_supplier_reminders"]

    assert reminders()["today"] == 1
    assert bill["days_left"] == 0 and bill["remaining"] == 20000

    def pay(key, amount=12000, method="cash"):
        return client.post("/api/v1/supplier-payments", headers={"Idempotency-Key": key},
                           json=dict(purchase_id=receipt["id"], amount=amount, method=method))

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(lambda key: pay(key).status_code, ["p1", "p2"])) == [201, 409]
    assert pay("final", 8000, "transfer").status_code == 201
    assert pay("final", 8000, "transfer").status_code == 200
    assert pay("extra", 1).status_code == 409
    bill = client.get(bills).json()["items"][0]
    assert bill["remaining"] == 0 and len(bill["payments"]) == 2
    assert history()["quantity"] == 10 and history()["average_cost"] == 2500
    report = client.get("/api/v1/reports/daily?date=" + today).json()
    assert (report["purchase_cash"], report["new_payables"]) == (5000, 20000)
    assert (report["supplier_cash"], report["supplier_transfer"]) == (12000, 8000)
    assert reminders()["today"] == 0
    assert report["operating_expenses"] == report["operating_result"] == 0


def test_due_windows_and_cash_exclusion(shop):
    from datetime import date, timedelta

    with psycopg.connect(shop) as db:
        today = db.execute("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date").fetchone()[0]
    cash = submit("cash", line).json()
    assert client.post("/api/v1/supplier-payments", headers={"Idempotency-Key": "no"},
                       json=dict(purchase_id=cash["id"], amount=1, method="cash")).status_code == 404
    for days in [0, 7, 8]:
        due = date.isoformat(today + timedelta(days=days))
        assert client.post(url, headers={"Idempotency-Key": str(days)},
                           json=dict(supplier_id=1, items=[line], due_on=due)).status_code == 201
    with psycopg.connect(shop) as db:
        db.execute("UPDATE purchases SET occurred_at=occurred_at-interval '2 days', due_on=due_on-1 WHERE due_on=%s", (today,))
    report = client.get("/api/v1/reports/daily?date=" + str(today)).json()
    assert report["current_supplier_reminders"] == {"overdue": 1, "today": 0, "upcoming": 1}
    assert report["purchase_cash"] == 25000 and report["new_payables"] == 50000


def test_retry_and_average(shop):
    assert history()["total"] == 0
    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(lambda _: submit("first", line), range(2)))
    assert sorted(r.status_code for r in replies) == [200, 201]
    original = replies[0].json()
    assert original == replies[1].json() == client.get(f"{url}/{original['id']}").json()
    assert original["total"] == original["items"][0]["subtotal"] == 25000
    assert submit("first", dict(line, quantity=1)).status_code == 409
    result = history()
    assert result["total"] == 1 and result["quantity"] == result["items"][0]["delta"] == 10
    assert result["items"][0]["source_id"] == original["id"]
    assert submit("second", dict(line, quantity=5, unit_cost=2800), dict(line, product_id=2)).status_code == 201
    result = history()
    assert result["quantity"] == 15 and result["average_cost"] == 2600
    assert sum(row["delta"] for row in result["items"]) == 15
    assert submit("first", line).json() == original


def test_atomic_failure_and_recovery(shop):
    assert submit("retry", dict(line, product_id=99)).status_code == 404
    with psycopg.connect(shop, autocommit=True) as db:
        db.execute("ALTER TABLE stock_movements ADD CONSTRAINT fail_second CHECK(product_id <> 2)")
        second = dict(line, product_id=2)
        assert submit("retry", line, second).status_code == 503
        assert history()["quantity"] == 0
        for table in ("requests", "purchases", "purchase_items", "stock_movements"):
            assert db.execute(f"SELECT count(*) FROM {table}").fetchone() == (0,)
        db.execute("ALTER TABLE stock_movements DROP CONSTRAINT fail_second")
        assert submit("retry", line, second).status_code == 201


def test_concurrent_purchases(shop):
    second = dict(line, product_id=2)
    with ThreadPoolExecutor(2) as pool:
        a = pool.submit(submit, "one", line, second)
        b = pool.submit(submit, "two", second, dict(line, unit_cost=3000))
        assert a.result().status_code == b.result().status_code == 201
    assert history()["quantity"] == 20
    assert history()["average_cost"] == 2750


def test_invalid_input():
    assert client.post(url, json={"supplier_id": 1, "items": [line]}).status_code == 422
    for items in [[], [line, line], [dict(line, quantity=0)], [dict(line, unit_cost=-1)]]:
        assert submit("invalid", *items).status_code == 422
