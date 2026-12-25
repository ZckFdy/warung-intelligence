import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text

from app.products import database
from readiness import inspect_store


def test_readiness_detects_wrong_mode_and_missing_balance(empty_database):
    command.upgrade(Config("alembic.ini"), "head")
    engine = database(empty_database)
    with engine.begin() as db:
        db.execute(text("""
            INSERT INTO products(code,name,unit,sale_price) VALUES ('A','Example','pcs',1000)
        """))
    with engine.begin() as db:
        result = inspect_store(db, False)
        assert db.scalar(text("SHOW transaction_read_only")) == "on"
        assert not result["passed"]
        assert result["differences"]["stock"] == 1
        assert result["differences"]["missing_roles"] == 2
    with engine.begin() as db, pytest.raises(ValueError, match="mode"):
        inspect_store(db, True)
