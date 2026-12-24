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
api = "/api/v1"
day = "2026-12-27"


def post(path, key, **payload):
    return client.post(f"{api}/{path}", headers={"Idempotency-Key": key}, json=payload)


def report(date=day):
    result = client.get(f"{api}/reports/daily", params={"date": date})
    assert result.status_code == 200, result.text
    return result.json()


@pytest.fixture
def shop(empty_database, monkeypatch):
    command.upgrade(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    return empty_database


def test_daily_demo_and_historical_prices(shop):
    assert post("suppliers", "supplier", name="Toko Jaya").status_code == 201
    for code in ["MI01", "SU01"]:
        assert post("products", code, code=code, name=code, unit="pcs", sale_price=3500).status_code == 201
    assert post("purchases", "receive", supplier_id=1, items=[
        dict(product_id=1, quantity=10, unit_cost=2500),
        dict(product_id=2, quantity=1, unit_cost=1000),
    ]).status_code == 201
    sale = post("sales", "sale", paid=15000, items=[dict(product_id=1, quantity=3, expected_price=3500)])
    assert sale.status_code == 201
    assert post("expenses", "transport", category="Transportasi", amount=1000).status_code == 201
    with psycopg.connect(shop) as db:
        db.execute("UPDATE sales SET occurred_at='2026-12-26 17:00:00+00'")
        db.execute("UPDATE expenses SET occurred_at='2026-12-27 16:59:59.999999+00'")
    result = report()
    assert [result[k] for k in ("revenue", "cogs", "gross_profit", "operating_expenses",
                                "operating_result")] == [10500, 7500, 3000, 1000, 2000]
    assert report("2026-12-26")["sales"] == []
    assert report("2026-12-28")["expenses"] == []
    original = client.get(f"{api}/sales/1").json()
    assert original["items"][0]["unit_price"] == 3500
    update = client.patch(f"{api}/products/1", json={"sale_price": 4000})
    assert update.status_code == 200 and update.json()["sale_price"] == 4000
    assert report() == result
    assert client.get(f"{api}/sales/1").json() == original
    assert post("sales", "old", paid=3500, items=[dict(product_id=1, quantity=1, expected_price=3500)]).status_code == 409
    # The order total must only count once for a multi-line sale.
    assert post("sales", "new", paid=8000, items=[
        dict(product_id=1, quantity=1, expected_price=4000),
        dict(product_id=2, quantity=1, expected_price=3500),
    ]).status_code == 201
    with psycopg.connect(shop) as db:
        db.execute("UPDATE sales SET occurred_at='2026-12-27 17:00:00+00' WHERE id=2")
    assert report() == result
    tomorrow = report("2026-12-28")
    assert tomorrow["revenue"] == 7500 and tomorrow["cogs"] == 3500


def test_expense_retry_and_empty_day(shop):
    assert report()["operating_result"] == 0
    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(lambda _: post("expenses", "one", amount=1000,
                                                category=" Listrik ", note="Token"), range(2)))
    assert sorted(r.status_code for r in replies) == [200, 201]
    assert replies[0].json() == replies[1].json()
    assert post("expenses", "one", category="Listrik", amount=500).status_code == 409
    with psycopg.connect(shop) as db:
        db.execute("UPDATE expenses SET occurred_at='2026-12-27 00:00:00+07'")
    result = report()
    assert result["sales"] == [] and len(result["expenses"]) == 1
    assert result["operating_result"] == -1000


def test_invalid_input_and_unavailable(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    for amount in [0, -1, True, 1.5]:
        assert post("expenses", "key", category="Ongkos", amount=amount).status_code == 422
    assert post("expenses", "key", category="  ", amount=1000).status_code == 422
    assert post("expenses", "key", category="Gas", amount=500, occurred_at=day).status_code == 422
    assert client.post(f"{api}/expenses", json={"category": "Gas", "amount": 500}).status_code == 422
    for date in ["2026-02-30", "27/12/2026", ""]:
        assert client.get(f"{api}/reports/daily", params={"date": date}).status_code == 422
    assert client.get(f"{api}/reports/daily?date={day}").status_code == 503
    assert post("expenses", "key", category="Gas", amount=500).status_code == 503
    assert client.patch(f"{api}/products/1", json={"sale_price": 0}).status_code == 422
