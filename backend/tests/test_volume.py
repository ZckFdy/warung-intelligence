"""Exercise the authenticated product endpoint against the full synthetic catalog."""
from pathlib import Path
import runpy
import secrets
from time import perf_counter

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import psycopg

from app.accounts import set_password
from app.main import app

ROOT = Path(__file__).resolve().parents[2]


def test_full_catalog(empty_database, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", empty_database)
    command.upgrade(Config(str(ROOT / "backend/alembic.ini")), "head")
    products = runpy.run_path(str(ROOT / "simulation/generate.py"))["catalog"]()
    assert len(products) == 5000
    password = secrets.token_urlsafe(24)
    with psycopg.connect(empty_database) as db:
        set_password(db, "helper", password)
        with db.cursor().copy("""
            COPY products (code, name, category, unit, sale_price, minimum_stock) FROM STDIN
        """) as copy:
            for p in products:
                copy.write_row((p["code"], p["name"], p["category"], p["unit"], p["retail"], 5))
        db.execute("INSERT INTO stock_balances (product_id) SELECT id FROM products")
        db.execute("ANALYZE products")
        db.execute("ANALYZE stock_balances")

    with TestClient(app, headers={"X-Lismatrix": "1"}) as client:
        assert client.post("/api/v1/auth/login", json={"role": "helper", "password": password}).status_code == 200

        def fetch(**params):
            response = client.get("/api/v1/products", params=params)
            assert response.status_code == 200
            return response

        start = perf_counter()
        first = fetch(page=1, limit=20)
        elapsed = perf_counter() - start
        assert first.json()["total"] == 5000
        assert len(first.json()["items"]) == 20
        assert first.json()["items"][0]["code"] == "SIM05000"
        assert fetch(page=250, limit=20).json()["items"][-1]["code"] == "SIM00001"
        assert fetch(q=" sim00001 ").json()["items"][0]["id"] == 1
        assert fetch(q="rinso").json()["total"] == 5
        assert fetch(q="missing").json()["total"] == 0
        subset = fetch(ids=[1, 5000]).json()
        assert {p["id"] for p in subset["items"]} == {1, 5000}
        assert all("average_cost" not in p for p in subset["items"])

        # Reproduce the former sequential page walk for a payload comparison.
        start = perf_counter()
        previous = sum(len(fetch(page=i, limit=100).content) for i in range(1, 51))
        old_elapsed = perf_counter() - start
        assert len(first.content) < previous / 100
        print(f"First page: 1 request, {len(first.content)} bytes, {elapsed:.3f}s")
        print(f"Full catalog: 50 requests, {previous} bytes, {old_elapsed:.3f}s")
