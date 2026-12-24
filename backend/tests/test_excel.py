from io import BytesIO
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.main import app

ROOT = Path(__file__).resolve().parents[2]
TEMPLATE = ROOT / "frontend/public/Produk-Lismatrix.xlsx"


def fixture(*rows, opening=False):
    # Inject test values into the published template, keeping its real headers.
    data = BytesIO()
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    with ZipFile(TEMPLATE) as source, ZipFile(data, "w", ZIP_DEFLATED) as dest:
        for name in source.namelist():
            contents = source.read(name)
            if name == ("xl/worksheets/sheet3.xml" if opening else "xl/worksheets/sheet1.xml"):
                doc = ET.fromstring(contents)
                table = doc.find(ns+"sheetData")
                del table[5:]
                for n, values in enumerate(rows, 7):
                    row = ET.SubElement(table, ns+"row", r=str(n))
                    for col, value in zip("BCDEFGHIJKL", values):
                        cell = ET.SubElement(row, ns+"c", r=col+str(n), t="str" if isinstance(value, str) else "n")
                        ET.SubElement(cell, ns+"v").text = str(value)
                contents = ET.tostring(doc)
            dest.writestr(name, contents)
    return data.getvalue()


def test_excel(owner_api, empty_database, monkeypatch):
    command.upgrade(Config(str(ROOT / "backend/alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    client = TestClient(app)
    url = "/api/v1/catalog/import"
    first = ["mi01", "Mi", "bungkus", 3500, "001234", "Pangan", 5, 6, 40, 12, 3100]
    second = ["TE01", "Teh", "botol", 4000]
    for invalid in [b"bad", TEMPLATE.read_bytes(), fixture(first, second[:3]+[-1]),
                    fixture(first, ["MI01"]+second[1:]), fixture(first, second+["001234"])]:
        assert client.post(url+"?save=true", content=invalid).status_code == 422
    data = fixture(first, second)
    preview = client.post(url, content=data).json()
    assert preview["count"] == 2 and preview["sample"][0]["barcode"] == "001234"
    assert client.get("/api/v1/products").json()["total"] == 0
    assert client.post(url+"?save=true", content=data).json()["saved"]
    assert client.post(url+"?save=true", content=data).status_code == 409
    items = client.get("/api/v1/products").json()["items"]
    assert len(items) == 2 and all(p["quantity"] == 0 for p in items)


def test_opening(owner_api, empty_database, monkeypatch):
    command.upgrade(Config(str(ROOT / "backend/alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    client = TestClient(app)
    pid = client.post("/api/v1/products", json=dict(code="MI", name="Mi", unit="pcs", sale_price=3500)).json()["id"]
    url = "/api/v1/catalog/import?opening=true"
    save = url + "&save=true"
    line = ["mi", 4, 6, 2500]
    for bad in [["X", 1, 0, 100], ["MI", 1, 0, 100], ["A", -1, 1, 500], ["B", 0, 1, 0]]:
        assert client.post(save, content=fixture(line, bad, opening=True)).status_code == 422
    data = fixture(line, opening=True)
    assert client.post(url, content=data).json()["amount"] == 25000
    path = f"/api/v1/products/{pid}"
    assert client.get(path+"/movements").json()["total"] == 0
    assert client.post(save, content=data).json()["saved"]
    assert client.post(save, content=data).status_code == 409
    lot, = client.get(path+"/locations").json()["lots"]
    assert (lot["shelf"], lot["warehouse"]) == (4, 6)
    move, = client.get(path+"/movements").json()["items"]
    assert move["type"] == "opening" and move["delta"] == 10 and move["unit_cost"] == 2500
    response = client.post("/api/v1/sales", headers={"Idempotency-Key": "first-sale"},
                           json=dict(paid=10500, items=[dict(product_id=pid, quantity=3, expected_price=3500)]))
    assert response.status_code == 201
    assert client.get(path+"/movements").json()["quantity"] == 7
    import psycopg
    with psycopg.connect(empty_database) as db:
        assert db.execute("SELECT sum(quantity*unit_cost) FROM sale_items").fetchone()[0] == 7500
        db.execute("UPDATE opening_stock SET occurred_at=now()-interval '8 days'")
        for table in ("purchases", "expenses", "stock_counts"):
            assert db.execute(f"SELECT count(*) FROM {table}").fetchone()[0] == 0
    assert client.get("/api/v1/restock").json()["items"][0]["days"] == 9
