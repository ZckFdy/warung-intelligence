from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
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


def post(path, key, **body):
    return client.post(api + path, headers={"Idempotency-Key": key}, json=body)


@pytest.fixture
def shop(empty_database, monkeypatch):
    command.upgrade(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    assert post("/suppliers", "s", name="Demo").status_code == 201
    assert post("/products", "p", code="MI", name="Mi", unit="pcs", sale_price=3500, case_size=10).status_code == 201
    with psycopg.connect(empty_database) as db:
        today = db.execute("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date").fetchone()[0]
    return empty_database, today


def receive(key, **extra):
    return post("/purchases", key, supplier_id=1, items=[
        dict(product_id=1, quantity=1, package=dict(unit="dus", factor=10), unit_cost=25000, **extra)])


def sell(key, qty):
    return post("/sales", key, paid=100000, items=[dict(product_id=1, quantity=qty, expected_price=3500)])


def move(key, qty, destination="shelf"):
    return post("/transfers", key, lot_id=1, quantity=qty, destination=destination)


def locations():
    return client.get(api + "/products/1/locations").json()


def count(key, before, after, reason="count", **extra):
    fields = dict(product_id=1, lot_id=1, location="shelf", expected=before,
                  counted=after, reason=reason, note="Audit")
    return post("/stock-counts", key, **{**fields, **extra})


def test_count_and_report(shop):
    _, today = shop
    receive("buy")
    assert count("empty", 10, 7, note=" ").status_code == 422
    assert count("bad", 10, 11, "missing").status_code == 422
    assert count("negative", 10, -1).status_code == 422
    assert count("lot", 10, 8, lot_id=99).status_code == 404
    assert count("same", 10, 10).json()["amount"] == 0
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda k: count(k, 10, 8, "damaged"), ["a", "b"]))
    assert sorted(r.status_code for r in results) == [201, 409]
    key = "a" if results[0].status_code == 201 else "b"
    assert count(key, 10, 8, "damaged").status_code == 200
    assert count(key, 10, 7, "damaged").status_code == 409
    assert count("family", 8, 7, "family").status_code == 201
    assert count("missing", 7, 6, "missing").status_code == 201
    assert count("plus", 6, 7).status_code == 201
    assert locations()["lots"][0]["shelf"] == 7
    result = client.get(api + "/products/1/movements").json()
    assert result["quantity"] == 7 and result["total"] == 6
    assert result["items"][0]["type"] == "count" and result["items"][0]["note"] == "Audit"
    assert sum(i["delta"] for i in result["items"]) == 7
    report = client.get(api + "/reports/daily?date=" + str(today)).json()
    assert (report["stock_loss"], report["family_stock"], report["stock_surplus"]) == (7500, 2500, 2500)
    assert report["operating_result"] == -7500 and report["drawer"]["outgoing"] == 25000


def test_count_empty_and_expired_lots(shop):
    _, today = shop
    receive("buy", expires_on=str(today + timedelta(days=5)))
    assert count("early", 10, 0, "expired").status_code == 422
    assert sell("sell", 10).status_code == 201
    assert locations()["lots"] == []
    assert client.get(api + "/products/1/locations?include_empty=true").json()["lots"][0]["shelf"] == 0
    assert count("found", 0, 2).json()["amount"] == 5000
    receive("old", expires_on=str(today), location="warehouse")
    assert count("block", 0, 1, lot_id=2).status_code == 422
    old = count("discard", 10, 0, "expired", lot_id=2, location="warehouse")
    assert old.json()["amount"] == 25000
    assert client.get(api + "/products/1/movements").json()["quantity"] == 2


def test_transfer_retry_and_competing_checkout(shop):
    assert receive("buy", location="warehouse").status_code == 201
    assert sell("no", 1).status_code == 409
    first = move("move", 7)
    assert first.status_code == 201
    assert first.json()["warehouse_delta"] == -7
    assert move("move", 7).json() == first.json()
    assert move("move", 6).status_code == 409
    assert move("negative", 4).status_code == 409
    with ThreadPoolExecutor(2) as pool:
        sale = pool.submit(sell, "sell", 5)
        transfer = pool.submit(move, "back", 5, "warehouse")
        assert sorted([sale.result().status_code, transfer.result().status_code]) == [201, 409]
    lot = locations()["lots"][0]
    assert lot["shelf"] == 2
    balance = client.get(api + "/products/1/movements").json()
    assert balance["quantity"] == lot["warehouse"] + lot["shelf"]
    assert balance["average_cost"] == 2500


def test_expiry_and_fefo(shop):
    uri, today = shop
    assert receive("undated").status_code == 201
    assert receive("later", expires_on=str(today + timedelta(days=31))).status_code == 201
    assert receive("first", expires_on=str(today + timedelta(days=1))).status_code == 201
    assert receive("bad", expires_on="2026-02-31").status_code == 422
    assert receive("today", expires_on=str(today)).status_code == 422
    assert receive("expired", location="warehouse", expires_on=str(today)).status_code == 201
    expired = locations()["lots"][0]
    assert post("/transfers", "block", lot_id=expired["id"], quantity=1, destination="shelf").status_code == 409
    assert client.get(api + "/products?expiry=soon").json()["items"][0]["soon"] == 10
    assert sell("ok", 12).status_code == 201
    with psycopg.connect(uri) as db:
        assert db.execute("SELECT shelf FROM stock_lots ORDER BY id").fetchall() == [(10,), (8,), (0,), (0,)]
        db.execute("UPDATE stock_lots SET expires_on = %s WHERE shelf = 8", (today,))
    assert sell("rollback", 11).status_code == 409
    info = client.get(api + "/products?expiry=expired").json()["items"][0]
    assert (info["quantity"], info["available"], info["expired"]) == (28, 10, 18)
