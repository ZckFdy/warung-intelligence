from pathlib import Path
import secrets

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import psycopg
import pytest

from app.accounts import set_password
from app.main import app

api = "/api/v1"
auth = api + "/auth"
headers = {"X-Lismatrix": "1"}


@pytest.fixture
def accounts(empty_database, monkeypatch):
    command.upgrade(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    password = secrets.token_urlsafe(20)
    with psycopg.connect(empty_database) as db:
        for role in ("helper", "owner"):
            set_password(db, role, password)
    with TestClient(app, headers=headers) as client:
        yield client, password, empty_database


def test_store_and_password(accounts):
    client, password, uri = accounts
    settings = dict(name="Lisma Jaya SRC", address="Jalan Uji", contact="0800", footer="Sampai jumpa")
    assert client.get(api+"/store").status_code == 401
    for role in ("owner", "helper"):
        assert client.post(auth+"/login", json=dict(role=role, password=password)).status_code == 200
        if role == "owner":
            assert not client.get(api+"/store").json()["confirmed"]
            assert client.put(api+"/store", json=dict(settings, name=" ")).status_code == 422
            assert client.put(api+"/store", json=dict(settings, footer="bad\nname")).status_code == 422
            assert client.put(api+"/store", json=settings).status_code == 200
            assert client.get(api+"/readiness").json()["accounts"] == 2
        else:
            assert client.put(api+"/store", json=settings).status_code == 403
            assert client.get(api+"/readiness").status_code == 403
        assert client.get(api+"/store").json() == dict(settings, confirmed=True)
        with TestClient(app, headers=headers) as other:
            assert other.post(auth+"/login", json=dict(role=role, password=password)).status_code == 200
            update = dict(current=password, replacement=secrets.token_urlsafe(20))
            for invalid in (dict(role="owner"), dict(replacement=password), dict(replacement="short")):
                assert client.post(auth+"/password", json={**update, **invalid}).status_code == 422
            assert client.post(auth+"/password", json=dict(update, current="wrong")).status_code == 403
            assert client.post(auth+"/password", json=update).status_code == 200
            assert client.get(auth+"/session").status_code == 401
            assert other.get(auth+"/session").status_code == 401
            assert client.post(auth+"/login", json=dict(role=role, password=password)).status_code == 401
            assert client.post(auth+"/login", json=dict(role=role, password=update["replacement"])).status_code == 200


def test_mode_mismatch(accounts):
    client, password, uri = accounts
    data = dict(role="owner", password=password)
    assert client.post(auth+"/login", json=data, headers={"X-Store-Mode": "practice"}).status_code == 403
    with psycopg.connect(uri) as db:
        db.execute("UPDATE store_mode SET practice=true")
    assert client.post(auth+"/login", json=data).status_code == 503


def test_access(accounts):
    client, password, uri = accounts
    assert client.get(api + "/products").status_code == 401
    assert client.get(api + "/health").status_code == 200
    for role in ("helper", "owner"):
        payload = dict(role=role, password=password)
        assert TestClient(app).post(auth + "/login", json=payload).status_code == 403
        login = client.post(auth + "/login", json=payload)
        assert "HttpOnly" in login.headers["set-cookie"]
        assert client.get(auth + "/session").json() == {"role": role}
        assert client.get(api + "/products").status_code == 200
        assert client.post(api + "/sales", json={}).status_code == 422
        if role == "helper":
            assert client.post(api + "/sales", headers={"Idempotency-Key": "bon"}, json={
                "paid": 0, "customer": "Demo", "items": [{"product_id": 1, "quantity": 1, "expected_price": 1}]
            }).status_code == 403
            for method, path in [("POST", "/reversals"), ("GET", "/reports/daily"), ("POST", "/expenses"),
                                 ("POST", "/cash-events"), ("GET", "/dashboard"), ("GET", "/restock"), ("GET", "/evaluation"), ("GET", "/profit"), ("GET", "/baskets"), ("GET", "/turnover"), ("GET", "/intelligence"), ("POST", "/scan"), ("GET", "/scan/lookup/12345678"), ("POST", "/catalog/import"), ("GET", "/payables"), ("POST", "/supplier-payments"),
                                 ("GET", "/receivables"), ("POST", "/repayments"),
                                 ("GET", "/products/1/locations"), ("POST", "/transfers"), ("POST", "/stock-counts"),
                                 ("GET", "/products/1/movements"), ("GET", "/purchases/1"),
                                 ("PATCH", "/products/1"), ("POST", "/products"),
                                 ("GET", "/suppliers"), ("GET", "/sales/1")]:
                assert client.request(method, api + path).status_code == 403
        else:
            assert client.get(api + "/reports/daily?date=2026-01-01").status_code == 200
        cookie = client.cookies.get("lismatrix_session")
        assert client.post(auth + "/logout").status_code == 200
        assert client.get(auth + "/session", headers={"Cookie": "lismatrix_session=" + cookie}).status_code == 401


def test_lock_expiry_and_rotation(accounts):
    client, password, uri = accounts

    def login(value):
        return client.post(auth + "/login", json=dict(role="owner", password=value)).status_code

    for _ in range(5):
        assert login("incorrect") == 401
    assert login(password) == 429
    with psycopg.connect(uri) as db:
        db.execute("UPDATE staff SET locked_until = now() - interval '1 second'")
    assert login(password) == 200
    with psycopg.connect(uri) as db:
        db.execute("UPDATE staff_sessions SET expires_at = now() - interval '1 second'")
    assert client.get(auth + "/session").status_code == 401
    assert login(password) == 200
    with psycopg.connect(uri) as db:
        set_password(db, "owner", secrets.token_urlsafe(20))
    assert client.get(auth + "/session").status_code == 401
