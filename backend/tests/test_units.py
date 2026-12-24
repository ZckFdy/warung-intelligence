from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.main import app

api = "/api/v1"
client = TestClient(app)


def post(path, key, **payload):
    return client.post(api + path, json=payload, headers={"Idempotency-Key": key})


@pytest.mark.usefixtures("owner_api")
def test_conversions(empty_database, monkeypatch):
    command.upgrade(Config("alembic.ini"), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    assert post("/suppliers", "supplier", name="Demo").status_code == 201
    for code, unit, price in [("MI", "bungkus", 3500), ("BR", "gram", 15)]:
        assert post("/products", code, code=code, name=code, unit=unit, sale_price=price).status_code == 201
    url = api + "/products/1"
    assert client.patch(url, json={"case_size": 1}).status_code == 422
    assert client.patch(url, json={"case_size": 40, "pack_size": 5}).status_code == 200
    box = dict(product_id=1, quantity=1, unit_cost=100000, package=dict(unit="dus", factor=40))
    rice = dict(product_id=2, quantity=2, unit_cost=12500, package=dict(unit="kg", factor=1000))

    def receive(key, *lines):
        return post("/purchases", key, supplier_id=1, items=lines)

    assert receive("bad", box, dict(rice, package=dict(unit="kg", factor=10))).status_code == 409
    assert client.get(url + "/movements").json()["quantity"] == 0
    assert receive("overflow", dict(box, quantity=100000000)).status_code == 422
    receipt = receive("start", box, rice)
    assert receipt.status_code == 201
    assert receipt.json()["total"] == 125000
    assert [r["stock_quantity"] for r in receipt.json()["items"]] == [40, 2000]
    assert client.patch(url, json={"case_size": 24}).status_code == 200
    assert receive("start", box, rice).json() == receipt.json()
    assert receive("changed", box).status_code == 409
    assert post("/sales", "sale", paid=15000, items=[
        dict(product_id=1, quantity=3, expected_price=3500),
        dict(product_id=2, quantity=250, expected_price=15),
    ]).json()["change_due"] == 750
    with psycopg.connect(empty_database) as db:
        assert db.execute("SELECT cogs FROM sale_items ORDER BY id").fetchall() == [(7500,), (3125,)]
    assert receive("pack", dict(box, package=dict(unit="pak", factor=5), unit_cost=12500)).status_code == 201
    assert client.get(url + "/movements").json()["quantity"] == 42
    assert client.get(api + "/products/2/movements").json()["quantity"] == 1750


def test_upgrade_with_old_purchase(empty_database):
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    command.upgrade(config, "0002_purchases")
    with psycopg.connect(empty_database) as db:
        db.execute("""
            INSERT INTO products(code,name,unit,sale_price) VALUES ('MI','Mi','pcs',3500);
            INSERT INTO stock_balances(product_id,quantity,average_cost) VALUES (1,10,2500);
            INSERT INTO suppliers(name) VALUES ('Demo');
            INSERT INTO requests(key,operation,payload_fingerprint) VALUES ('legacy','purchase','old');
            INSERT INTO purchases(number,supplier_id,supplier_name,total,request_id)
                VALUES ('BM-1',1,'Demo',25000,1);
            INSERT INTO purchase_items(purchase_id,product_id,code,name,unit,quantity,unit_cost)
                VALUES (1,1,'MI','Mi','pcs',10,2500);
            INSERT INTO stock_movements(product_id,purchase_item_id,delta,occurred_at) VALUES (1,1,10,now())
        """)
    command.upgrade(config, "head")
    with psycopg.connect(empty_database) as db:
        assert db.execute("SELECT stock_quantity, base_unit, factor, subtotal FROM purchase_items").fetchone() == (10, "pcs", 1, 25000)
        assert db.execute("SELECT shelf, warehouse, expires_on FROM stock_lots").fetchall() == [(10, 0, None)]
    command.downgrade(config, "0005_auth")
