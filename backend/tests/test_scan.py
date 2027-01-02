from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.main import app

pytestmark = pytest.mark.usefixtures("owner_api")
client = TestClient(app)
scan = "/api/v1/scan"
products = "/api/v1/products"
data = dict(code="00123", barcode="00123", pack_barcode="002", case_barcode="003",
            name="Mi", unit="pcs", sale_price=3500, cost=2500, shelf=3, warehouse=40,
            pack_size=5, case_size=40)


@pytest.fixture
def shop(empty_database, monkeypatch):
    command.upgrade(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    return empty_database


def test_register_and_conflicts(shop):
    assert client.post(scan, json={**data, "expires_on": "2000-01-01"}).status_code == 422
    assert client.post(scan, json={**data, "case_size": 0}).status_code == 422
    assert client.post(scan, json={**data, "case_barcode": "002"}).status_code == 409
    r = client.post(scan, json=data)
    assert r.status_code == 201, r.text
    pid = r.json()["id"]
    for code in ("00123", "002", "003"):
        item, = client.get(products, params={"barcode": code}).json()["items"]
        assert item["id"] == pid and item["quantity"] == 43 and item["available"] == 3
    assert client.post(scan, json=data).status_code == 409
    assert client.post(scan, json={**data, "existing_id": pid}).status_code == 409
    assert client.post(products, json=dict(code="B", barcode="002", name="b",
                                          sale_price=10, unit="pcs")).status_code == 409
    assert client.patch(f"{products}/{pid}", json={"pack_size": 0}).status_code == 422
    assert client.patch(f"{products}/{pid}", json={"pack_barcode": "004"}).status_code == 200
    assert not client.get(products, params={"barcode":"002"}).json()["items"]
    with psycopg.connect(shop) as db:
        assert db.execute("SELECT quantity, average_cost FROM stock_balances").fetchall() == [(43,2500)]
        assert db.execute("SELECT delta FROM stock_movements").fetchall() == [(43,)]
        assert not db.execute("SELECT FROM purchases").fetchall()


def test_existing_empty_catalog_item(shop):
    pid = client.post(products, json=dict(code="MI", barcode="00123", unit="pcs",
                                         name="Mi", sale_price=3500)).json()["id"]
    body = dict(code="MI", barcode="00123", existing_id=pid, unit="pcs", name="Mi", sale_price=3500,
                cost=2500, shelf=2, warehouse=0)
    assert client.post(scan, json={**body, "sale_price": 3000}).status_code == 409
    assert client.post(scan, json=body).status_code == 201
    assert client.post(scan, json=body).status_code == 409


def test_lookup_fixed_host_and_fields(monkeypatch):
    class Lookup:
        status = 200

        def __init__(self, host, timeout):
            assert host == "world.openfoodfacts.org"

        def request(self, method, path, headers):
            assert path.startswith("/api/v2/product/00123456.json?")

        def getresponse(self):
            return self

        def read(self, size):
            return b'{"product":{"code":"00123456","product_name_id":"Mi","image_front_small_url":"https://evil.invalid/foo.jpg"}}'

        def close(self):
            pass

    monkeypatch.setattr("app.scan.HTTPSConnection", Lookup)
    assert client.get(scan+"/lookup/INVALID").status_code == 422
    result = client.get(scan+"/lookup/00123456").json()
    assert result["name"] == "Mi" and result["photo_url"] is None
