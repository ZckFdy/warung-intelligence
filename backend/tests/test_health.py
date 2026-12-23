from unittest.mock import MagicMock

import psycopg
from fastapi.testclient import TestClient

from app import main

client = TestClient(main.app)


def test_database_ready(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/test")
    connect = MagicMock()
    connection = connect.return_value.__enter__.return_value
    connection.execute.return_value.fetchone.return_value = (1,)
    monkeypatch.setattr(main.psycopg, "connect", connect)

    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"service": "ok", "database": "ok"}
    connection.execute.assert_called_once_with("SELECT 1")


def test_database_offline(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://localhost/test")
    connect = MagicMock(side_effect=psycopg.OperationalError("private details"))
    monkeypatch.setattr(main.psycopg, "connect", connect)

    response = client.get("/api/v1/health")
    assert response.status_code == 503
    assert response.json()["code"] == "DATABASE_UNAVAILABLE"
    assert response.json()["service"] == "ok"
    assert "private details" not in response.text


def test_missing_configuration(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    response = client.get("/api/v1/health")
    assert response.status_code == 503
    assert response.json()["database"] == "unavailable"
