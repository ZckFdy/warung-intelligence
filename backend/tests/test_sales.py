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
url = "/api/v1/sales"
line = dict(product_id=1, quantity=3, expected_price=3500)


def sell(key, *items, paid=15000):
    return client.post(url, headers={"Idempotency-Key": key}, json={"items": items, "paid": paid})


def history():
    return client.get("/api/v1/products/1/movements").json()


@pytest.fixture
def stock(empty_database, monkeypatch):
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    command.upgrade(config, "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    assert client.post("/api/v1/suppliers", json={"name": "Toko Jaya"}).status_code == 201
    for code in ["MI01", "SU01"]:
        assert client.post("/api/v1/products", json=dict(code=code, name=code, unit="pcs",
                           sale_price=3500, minimum_stock=7)).status_code == 201
    response = client.post("/api/v1/purchases", headers={"Idempotency-Key": "receive"},
                           json={"supplier_id": 1, "items": [
                               dict(product_id=1, quantity=10, unit_cost=2500),
                               dict(product_id=2, quantity=2, unit_cost=1000)]})
    assert response.status_code == 201
    return empty_database


def test_receipt_history_retry_and_cost(stock):
    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(lambda _: sell("cash", line), range(2)))
    assert sorted(r.status_code for r in replies) == [200, 201]
    proof = replies[0].json()
    assert proof == replies[1].json()
    assert (proof["total"], proof["paid"], proof["change_due"]) == (10500, 15000, 4500)
    assert "unit_cost" not in proof["items"][0]
    assert sell("cash", line, paid=11000).status_code == 409
    assert sell("receive", line).status_code == 409
    movements = history()
    assert movements["quantity"] == 7 and movements["average_cost"] == 2500
    assert [m["delta"] for m in movements["items"]] == [-3, 10]
    assert movements["items"][0]["source_id"] == proof["id"]
    with psycopg.connect(stock) as db:
        assert db.execute("SELECT unit_cost, cogs FROM sale_items").fetchone() == (2500, 7500)
        db.execute("UPDATE products SET name='Changed', sale_price=4000")
    assert client.get(f"{url}/{proof['id']}").json() == proof
    assert sell("cash", line).json() == proof
    assert sell("new", line).json()["sale_price"] == 4000


def test_latest_sale_is_per_role_and_read_only(stock, monkeypatch):
    from app.auth import authorize
    path = url + "/latest"
    assert client.get(path).json() is None
    owner_sale = sell("owner", line).json()
    assert owner_sale["cashier"] == "owner"
    monkeypatch.setitem(app.dependency_overrides, authorize, lambda: "helper")
    assert client.get(path).json() is None
    helper_sale = sell("helper", line).json()
    assert client.get(path).json() == helper_sale
    monkeypatch.setitem(app.dependency_overrides, authorize, lambda: "owner")
    assert client.get(path).json() == owner_sale
    assert history()["quantity"] == 4
    assert reverse("cancel-latest", owner_sale).status_code == 201
    assert client.get(path).json()["reversal"]["kind"] == "return"
    assert history()["quantity"] == 7


def test_competing_sales(stock):
    assert sell("first", line).status_code == 201
    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(lambda key: sell(key, dict(line, quantity=4)), ["a", "b"]))
    assert sorted(r.status_code for r in replies) == [201, 409]
    assert history()["quantity"] == 3


def test_rejection_and_database_rollback(stock):
    short = sell("cart", line, paid=10000)
    assert short.status_code == 422 and short.json()["shortfall"] == 500
    assert sell("cart", line, dict(line, product_id=2)).status_code == 409
    assert sell("cart", dict(line, expected_price=3000)).status_code == 409
    assert sell("cart", dict(line, product_id=99)).status_code == 404
    second = dict(line, product_id=2, quantity=1)
    with psycopg.connect(stock, autocommit=True) as db:
        db.execute("ALTER TABLE stock_movements ADD CONSTRAINT fail_second CHECK(product_id <> 2) NOT VALID")
        assert sell("cart", line, second).status_code == 503
        assert history()["quantity"] == 10
        assert db.execute("SELECT count(*) FROM sales").fetchone() == (0,)
        assert db.execute("SELECT count(*) FROM sale_items").fetchone() == (0,)
        assert db.execute("SELECT count(*) FROM requests").fetchone() == (1,)
        db.execute("ALTER TABLE stock_movements DROP CONSTRAINT fail_second")
        db.execute("UPDATE stock_balances SET average_cost=2500.5 WHERE product_id=1")
        assert sell("cart", line, second).status_code == 201
        assert db.execute("SELECT cogs FROM sale_items WHERE product_id=1").fetchone() == (7502,)


def reverse(key, sale, kind="return"):
    return client.post("/api/v1/reversals", headers={"Idempotency-Key": key},
                       json=dict(sale_id=sale["id"], kind=kind, reason="Salah ukuran"))


def test_return_and_reconnect(stock):
    sale = sell("checkout", line).json()
    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(lambda k: reverse(k, sale), ["return-a", "return-b"]))
    assert sorted(r.status_code for r in replies) == [201, 409]
    first = next(r for r in replies if r.status_code == 201)
    retry = reverse(first.request.headers["Idempotency-Key"], sale)
    assert retry.status_code == 200 and retry.json() == first.json()
    assert history()["quantity"] == 10 and history()["items"][0]["type"] == "return"
    assert sell("checkout", line).json()["reversal"]["kind"] == "return"
    with psycopg.connect(stock) as db:
        assert db.execute("SELECT shelf,warehouse FROM stock_lots WHERE product_id=1").fetchone() == (7, 3)
        day = db.execute("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date").fetchone()[0]
    report = client.get("/api/v1/reports/daily", params={"date": str(day)}).json()
    assert report["revenue"] == report["cogs"] == 0
    assert report["cash_refunds"] == 10500
    assert report["drawer"]["outgoing"] == 37500
    assert [r["action"] for r in report["activity"]].count("return") == 1


def test_void_and_rollback(stock):
    sale = sell("sale", line, dict(line, product_id=2, quantity=1)).json()
    with psycopg.connect(stock, autocommit=True) as db:
        db.execute("ALTER TABLE stock_movements ADD CONSTRAINT fail_return CHECK (product_id<>2) NOT VALID")
        assert reverse("cancel", sale, "void").status_code == 503
        assert history()["quantity"] == 7
        assert db.execute("SELECT count(*) FROM reversals").fetchone() == (0,)
        db.execute("ALTER TABLE stock_movements DROP CONSTRAINT fail_return")
        assert reverse("cancel", sale, "void").status_code == 201
        assert db.execute("SELECT shelf,warehouse FROM stock_lots WHERE product_id=1").fetchone() == (10, 0)


def test_credit_return(stock):
    def credit(key):
        return client.post(url, headers={"Idempotency-Key": key},
                           json=dict(items=[line], customer="Test", paid=500)).json()
    first = credit("credit")
    assert reverse("back", first).status_code == 201
    assert not client.get("/api/v1/receivables").json()["items"]
    second = credit("second")
    assert client.post("/api/v1/repayments", headers={"Idempotency-Key":"repay"},
                       json=dict(sale_id=second["id"], amount=100, method="cash")).status_code == 201
    assert reverse("reject", second).status_code == 409


def test_partial_recovery_and_cost_rounding(stock):
    with psycopg.connect(stock) as db:
        day = db.execute("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date").fetchone()[0]
        db.execute("UPDATE stock_balances SET average_cost=2500.5 WHERE product_id=1")
    sale = client.post(url, headers={"Idempotency-Key":"mix"},
                       json=dict(items=[line], paid=10500, transfer=6000)).json()

    def partial(key, qty=1, previous=0):
        return client.post("/api/v1/reversals", headers={"Idempotency-Key":key},
                           json=dict(kind="partial", sale_id=sale["id"], product_id=1,
                                     quantity=qty, previous=previous, reason="Salah beli"))

    first = partial("one")
    assert first.status_code == 201 and first.json()["cash"] == 3500
    assert partial("one").json() == first.json()
    assert partial("stale").status_code == 409
    assert reverse("all", sale).status_code == 409
    assert partial("many", 3, 1).status_code == 409
    assert history()["items"][0]["type"] == "partial"
    assert client.get("/api/v1/restock").json()["items"][0]["sold"] == 2
    report = "/api/v1/reports/daily?date=" + str(day)
    assert client.get(report).json()["revenue"] == 7000
    totals = client.get("/api/v1/profit?days=1").json()["totals"]
    assert totals["profit"] == client.get(report).json()["gross_profit"]
    assert totals["revenue"] == 7000
    second = partial("two", 2, 1).json()
    assert (second["cash"], second["transfer"]) == (1000, 6000)
    assert history()["quantity"] == 10
    result = client.get(report).json()
    assert result["revenue"] == result["cogs"] == 0
    assert client.get("/api/v1/profit").json()["totals"]["profit"] == 0
    assert result["cash_refunds"] == 4500
    assert len(client.get(url+"/"+str(sale["id"])).json()["partials"]) == 2
    assert client.get("/api/v1/restock").json()["counts"]["slow"] == 0


def test_pair_metrics_and_pruning():
    from app.baskets import analyze
    rows = [(s, p, p, p) for s, items in enumerate(["AAB", "AB", "A", "C", "C", "AD"]) for p in items]
    result = analyze(rows, 2, "b", 1, "lift")
    assert result["receipts"] == 6 and result["multi"] == 3
    pair, = result["items"]
    assert pair["left"]["code"] == "B"
    assert pair["support"] == 2/6 and pair["lift"] == 1.5
    assert pair["forward"] == 1 and pair["reverse"] == 0.5
    assert analyze(rows, 3, "", 1, "count")["total"] == 0


def test_baskets_after_returns(stock):
    path = "/api/v1/baskets?minimum=1"
    assert client.get(path).json()["receipts"] == 0
    for param in ["days=8", "minimum=0", "order=bad"]:
        assert client.get("/api/v1/baskets?" + param).status_code == 422
    other = dict(line, product_id=2, quantity=1)
    mixed = sell("mixed", line, other).json()
    single = sell("single", other).json()
    result = client.get(path).json()
    assert result["receipts"] == 2 and result["items"][0]["support"] == 0.5
    assert reverse("cancel", single, "void").status_code == 201
    assert client.get(path).json()["receipts"] == 1
    for qty, previous in [(1, 0), (2, 1)]:
        assert client.post("/api/v1/reversals", headers={"Idempotency-Key": "back"+str(qty)},
                           json=dict(kind="partial", sale_id=mixed["id"], product_id=1,
                                     quantity=qty, previous=previous, reason="Salah beli")).status_code == 201
        result = client.get(path).json()
        assert result["receipts"] == 1 and result["multi"] == (qty == 1)


def test_validation():
    assert client.post(url, json={"paid": 15000, "items": [line]}).status_code == 422
    for items in [[], [line, line], [dict(line, quantity=0)], [dict(line, quantity=True)]]:
        assert sell("invalid", *items).status_code == 422
