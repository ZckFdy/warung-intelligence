from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.main import app
from app.products import ProductCreate

pytestmark = pytest.mark.usefixtures("owner_api")
client = TestClient(app)
endpoint = "/api/v1/products"
product = dict(code=" Mi01 ", name="Mi instan", unit="bungkus", sale_price=3500, minimum_stock=7)


@pytest.mark.parametrize("code", ["MI01", " mi01 ", "\tMi01\n"])
def test_normalization(code):
    assert ProductCreate(**{**product, "code": code}).code == "MI01"


@pytest.mark.parametrize("field,value", [
    ("code", "  "), ("name", ""), ("unit", " "), ("sale_price", 0),
    ("sale_price", True), ("minimum_stock", -1), ("quantity", 100), ("average_cost", 50),
])
def test_invalid_product(field, value, monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    response = client.post(endpoint, json={**product, field: value})
    assert response.status_code == 422
    assert response.json()["field"] == field


def test_product_and_balance_are_atomic(empty_database, monkeypatch):
    command.upgrade(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    response = client.post(endpoint, json=product)
    assert response.status_code == 201
    assert response.json() == {
        **product, "pack_size": 0, "case_size": 0, "id": 1, "category": None, "code": "MI01", "quantity": 0, "average_cost": 0,
    }
    invalid = client.post(endpoint, json={**product, "name": "", "sale_price": -5000})
    assert invalid.status_code == 422
    assert invalid.json()["field"] == "name"
    duplicate = client.post(endpoint, json={**product, "code": "MI01"})
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == "DUPLICATE_PRODUCT_CODE"

    with psycopg.connect(empty_database, autocommit=True) as db:
        # Reject the second write only, after the new product has been inserted.
        db.execute("ALTER TABLE stock_balances ADD CONSTRAINT force_failure CHECK (false) NOT VALID")
        failed = client.post(endpoint, json={**product, "code": "MI02"})
        assert failed.status_code == 503
        assert "force_failure" not in failed.text
        assert db.execute("SELECT code FROM products").fetchall() == [("MI01",)]
        assert db.execute("SELECT product_id, quantity, average_cost FROM stock_balances").fetchall() == [
            (1, 0, 0)
        ]
