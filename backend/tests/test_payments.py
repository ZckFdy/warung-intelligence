from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
api = "/api/v1"
pytestmark = pytest.mark.usefixtures("owner_api")


def post(path, key, **payload):
    return client.post(api + path, json=payload, headers={"Idempotency-Key": key})


@pytest.fixture
def shop(empty_database, monkeypatch):
    command.upgrade(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    assert post("/products", "product", name="Mi", code="MI", unit="pcs", sale_price=3500,
                wholesale_min=5, wholesale_price=3000).status_code == 201
    assert post("/suppliers", "supplier", name="Demo").status_code == 201
    assert post("/purchases", "buy", supplier_id=1,
                items=[dict(product_id=1, quantity=30, unit_cost=2500)]).status_code == 201
    return empty_database


def sale(key, qty, price, **payment):
    return post("/sales", key, items=[dict(product_id=1, quantity=qty, expected_price=price)], **payment)


def test_tier_and_split(shop):
    assert sale("stale", 5, 3500, paid=17500).status_code == 409
    assert sale("early", 4, 3000, paid=12000).status_code == 409
    assert sale("excess", 5, 3000, paid=17000, transfer=16000).status_code == 422
    assert sale("short", 5, 3000, paid=10000, transfer=10000).status_code == 422
    assert sale("bank", 4, 3500, paid=14000, transfer=14000).status_code == 201
    split = sale("split", 5, 3000, paid=17000, transfer=12000).json()
    assert split["total"] == 15000 and split["change_due"] == 2000
    assert split["items"][0]["unit_price"] == 3000
    assert client.patch(api + "/products/1", json={"sale_price": 2900}).status_code == 422
    assert client.patch(api + "/products/1", json={"wholesale_price": 2800}).status_code == 200
    assert client.get(api + "/sales/" + str(split["id"])).json() == split


def test_repayment_race_and_revenue(shop):
    original = sale("bon", 5, 3000, paid=5000, transfer=2000, customer="Demo").json()
    assert original["credit"] == 10000 and original["change_due"] == 0

    def repay(key, amount, method="cash"):
        return post("/repayments", key, sale_id=original["id"], amount=amount, method=method)

    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda key: repay(key, 6000), ["a", "b"]))
    assert sorted(r.status_code for r in results) == [201, 409]
    assert client.get(api + "/receivables").json()["items"][0]["remaining"] == 4000
    assert repay("final", 4000, "transfer").status_code == 201
    assert repay("final", 4000, "transfer").status_code == 200
    assert repay("final", 3000).status_code == 409
    assert repay("extra", 1).status_code == 409
    item = client.get(api + "/receivables").json()["items"][0]
    assert item["remaining"] == 0 and len(item["payments"]) == 2
    with psycopg.connect(shop) as db:
        db.execute("UPDATE sales SET occurred_at='2026-10-01 12:00:00+07'")
        db.execute("UPDATE repayments SET occurred_at='2026-10-02 12:00:00+07'")
    day = client.get(api + "/reports/daily?date=2026-10-01").json()
    assert [day[k] for k in ("revenue", "cogs", "cash_sales", "transfer_sales", "credit_sales")] == [15000,12500,3000,2000,10000]
    next_day = client.get(api + "/reports/daily?date=2026-10-02").json()
    assert (next_day["revenue"], next_day["cash_collections"], next_day["transfer_collections"]) == (0,6000,4000)
    assert client.get(api + "/products/1/movements").json()["quantity"] == 25
