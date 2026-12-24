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
