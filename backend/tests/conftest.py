import os
from uuid import uuid4

import psycopg
import pytest
from psycopg import sql
from sqlalchemy import make_url


@pytest.fixture
def empty_database(monkeypatch):
    uri = os.getenv("TEST_POSTGRES_URL")
    if not uri:
        pytest.skip("Set TEST_POSTGRES_URL to run the disposable PostgreSQL test")

    name = "warung_test_" + uuid4().hex
    database = sql.Identifier(name)
    with psycopg.connect(uri, autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE DATABASE {}").format(database))
        try:
            url = make_url(uri).set(database=name).render_as_string(hide_password=False)
            monkeypatch.setenv("MIGRATION_DATABASE_URL", url)
            yield url
        finally:
            admin.execute(sql.SQL("DROP DATABASE {}").format(database))


@pytest.fixture
def owner_api(monkeypatch):
    """Isolate legacy business-rule tests from session setup."""
    from app.auth import authorize
    from app.main import app
    monkeypatch.setitem(app.dependency_overrides, authorize, lambda: "owner")
