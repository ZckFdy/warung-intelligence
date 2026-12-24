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


def test_cash_drawer(shop):
    with psycopg.connect(shop) as db:
        today = str(db.execute("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date").fetchone()[0])

    def event(key, kind, amount, **extra):
        return post("cash-events", key, business_day=today, kind=kind, amount=amount, **extra)

    assert event("early", "in", 1, note="Setor").status_code == 409
    assert event("start", "open", 100000).status_code == 201
    assert event("start", "open", 100000).status_code == 200
    assert event("again", "open", 100000).status_code == 409
    assert event("bad", "out", 1000, note=" ").status_code == 422
    assert event("deposit", "in", 20000, note="Tambah modal").status_code == 201
    assert event("withdraw", "withdraw", 5000, note="Pribadi").status_code == 201
    assert event("bank", "out", 10000, note="Setor bank").status_code == 201
    post("suppliers", "sup", name="Demo")
    post("products", "prod", code="ABC", name="Mi", unit="pcs", sale_price=3500)
    buy = post("purchases", "buy", supplier_id=1, due_on=today, advance=5000,
               items=[dict(product_id=1, quantity=10, unit_cost=2500)]).json()
    post("supplier-payments", "sp1", purchase_id=buy["id"], amount=3000, method="cash")
    post("supplier-payments", "sp2", purchase_id=buy["id"], amount=4000, method="transfer")
    line = dict(product_id=1, quantity=3, expected_price=3500)
    post("sales", "split", paid=15000, transfer=5000, items=[line])
    sale = post("sales", "bon", paid=2000, customer="Demo", items=[line]).json()
    post("repayments", "r1", sale_id=sale["id"], amount=1000, method="cash")
    post("repayments", "r2", sale_id=sale["id"], amount=2000, method="transfer")
    before = report(today)["drawer"]
    assert (before["incoming"], before["outgoing"], before["expected"]) == (28500, 23000, 105500)
    post("expenses", "fee", category="Biaya", amount=500)
    assert event("old", "close", 104000, expected=105500, movements=before["movements"]).status_code == 409

    def close(key):
        return event(key, "close", 104000, expected=105000, movements=before["movements"] + 1)

    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(close, ["final1", "final2"]))
    assert sorted(r.status_code for r in replies) == [201, 409]
    assert close("final1" if replies[0].status_code == 201 else "final2").status_code == 200
    result = report(today)
    assert result["operating_expenses"] == 500 and result["revenue"] == 21000
    assert result["drawer"]["difference"] == -1000 and result["drawer"]["status"] == "closed"
    post("expenses", "late", category="Biaya", amount=1000)
    changed = report(today)["drawer"]
    assert changed["status"] == "recount"
    assert event("redo", "close", 104000, expected=104000, movements=changed["movements"]).status_code == 201
    final = report(today)["drawer"]
    assert final["difference"] == 0 and len(final["events"]) == 6


def test_dashboard_periods_and_current_balances(shop):
    with psycopg.connect(shop) as db:
        today = db.execute("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date").fetchone()[0]

    def overview(period="day", **extra):
        response = client.get(api + "/dashboard", params=dict(period=period, **extra))
        assert response.status_code == 200, response.text
        return response.json()

    assert overview()["total"] == 0
    assert client.get(api + "/dashboard?period=year").status_code == 422
    assert client.get(api + "/dashboard?anchor=9999-01-01").status_code == 422
    post("suppliers", "s", name="Demo")
    for code in ["Mi", "Teh"]:
        post("products", code, code=code.upper(), name=code, unit="pcs", sale_price=3500, minimum_stock=2)
    purchase = post("purchases", "buy", supplier_id=1, due_on=str(today), advance=1000, items=[
        dict(product_id=1, quantity=5, unit_cost=2500),
        dict(product_id=2, quantity=4, unit_cost=1000, location="warehouse", expires_on=str(today)),
    ]).json()
    post("supplier-payments", "p", purchase_id=purchase["id"], amount=500, method="cash")
    sale = post("sales", "sell", paid=5000, customer="Demo", items=[
        dict(product_id=1, quantity=3, expected_price=3500)]).json()
    post("repayments", "r", sale_id=sale["id"], amount=500, method="cash")
    post("expenses", "cost", category="Transport", amount=1000)
    post("stock-counts", "lost", product_id=1, lot_id=1, location="shelf",
         expected=2, counted=0, reason="missing", note="Demo")
    result = overview()
    assert result["balances"] == {"payable": 15000, "receivable": 5000}
    assert result["best"][0]["name"] == "Mi" and result["slow"][0]["name"] == "Teh"
    assert result["low_count"] == 2 and result["expiry"][0]["expired"] == 4
    assert result["series"][-1]["profit"] == report(str(today))["operating_result"] == -3000
    for period in ["week", "month"]:
        assert overview(period)["series"][-1]["revenue"] == 10500
    with psycopg.connect(shop) as db:
        db.execute("UPDATE sales SET occurred_at='2023-12-31 17:00:00+00'")
    for period in ["day", "week", "month"]:
        series = overview(period, anchor="2024-01-01")["series"]
        assert len(series) == 7 and series[-1]["start"] == "2024-01-01"
        assert series[-1]["receipts"] == 1 and series[-2]["receipts"] == 0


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
