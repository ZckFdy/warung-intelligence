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


def fixture(*rows):
    # Inject test values into the published template, keeping its real headers.
    data = BytesIO()
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    with ZipFile(TEMPLATE) as source, ZipFile(data, "w", ZIP_DEFLATED) as dest:
        for name in source.namelist():
            contents = source.read(name)
            if name == "xl/worksheets/sheet1.xml":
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
