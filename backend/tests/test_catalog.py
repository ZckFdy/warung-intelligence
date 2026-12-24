import pytest
from pathlib import Path

import psycopg
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.main import app

pytestmark = pytest.mark.usefixtures("owner_api")
client = TestClient(app)
products = "/api/v1/products"
suppliers = "/api/v1/suppliers"


def test_catalog(empty_database, monkeypatch):
    command.upgrade(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    assert client.post(suppliers, json={"name": "  "}).status_code == 422
    supplier = client.post(suppliers, json={"name": " Toko Jaya ", "note": "Grosir"})
    assert supplier.status_code == 201
    assert supplier.json()["name"] == "Toko Jaya"
    assert client.get(suppliers, params={"q": "jAy"}).json()["items"] == [supplier.json()]

    for code, name in [(" mi01 ", "Mi Instan"), ("SU01", "Susu"), ("TE01", "Teh")]:
        response = client.post(products, json=dict(code=code, name=name, sale_price=3500,
                                                   unit="bungkus", minimum_stock=7))
        assert response.status_code == 201
    with psycopg.connect(empty_database) as db:
        db.execute("UPDATE stock_balances SET quantity = 7 WHERE product_id = 2")
        db.execute("UPDATE stock_balances SET quantity = 8 WHERE product_id = 3")
    for q in [" mi01 ", "INStan"]:
        result = client.get(products, params={"q": q}).json()
        assert result["total"] == 1
        assert result["items"][0]["code"] == "MI01"
    assert client.get(products, params={"q": "%"}).json()["total"] == 0
    for status, code in [("habis", "MI01"), ("menipis", "SU01"), ("aman", "TE01")]:
        result = client.get(products, params={"status": status}).json()
        assert result["total"] == 1
        assert result["items"][0]["code"] == code
    page = client.get(products, params={"page": 2, "limit": 2}).json()
    assert page["total"] == 3 and len(page["items"]) == 1
    subset = client.get(products, params={"ids": [1, 3], "status": "aman"}).json()
    assert [item["id"] for item in subset["items"]] == [3]
    assert client.post(products, json=dict(code="MI010", name="Mi", unit="pcs", sale_price=1000)).status_code == 201
    exact = client.get(products, params={"q": " mi01 ", "limit": 1}).json()
    assert exact["total"] == 2 and exact["items"][0]["code"] == "MI01"


def test_offline_catalog(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert client.get(products).status_code == 503
    assert client.get(suppliers).status_code == 503
    assert client.post(suppliers, json={"name": "Toko Jaya"}).status_code == 503


def test_invalid_filters_are_rejected_before_reading_database(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    for endpoint in (products, suppliers):
        assert client.get(endpoint, params={"page": 0}).status_code == 422
        assert client.get(endpoint, params={"limit": 101}).status_code == 422
    assert client.get(products, params={"status": "unknown"}).status_code == 422
    assert client.get(products, params={"ids": list(range(101))}).status_code == 422
