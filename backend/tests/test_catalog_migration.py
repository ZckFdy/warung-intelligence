"""Exercise the full migration cycle in a newly created disposable database."""
from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config


def test_catalog_round_trip(empty_database):
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    command.upgrade(config, "head")
    command.upgrade(config, "head")
    with psycopg.connect(empty_database, autocommit=True) as db:
        db.execute("INSERT INTO suppliers (name) VALUES ('Toko Jaya')")
        insert = """INSERT INTO products (code, name, unit, sale_price)
                    VALUES (%s, 'Mi instan', 'bungkus', %s) RETURNING id"""
        product_id = db.execute(insert, ("MI01", 3500)).fetchone()[0]
        balance = """INSERT INTO stock_balances (product_id)
                     VALUES (%s) RETURNING quantity, average_cost"""
        assert db.execute(balance, (product_id,)).fetchone() == (0, 0)
        with pytest.raises(psycopg.errors.UniqueViolation):
            db.execute(insert, ("MI01", 3500))
        with pytest.raises(psycopg.errors.UniqueViolation):
            db.execute(balance, (product_id,))
        with pytest.raises(psycopg.errors.ForeignKeyViolation):
            db.execute(balance, (-1,))
        with pytest.raises(psycopg.errors.CheckViolation):
            db.execute(insert, ("MI02", 0))
        with pytest.raises(psycopg.errors.CheckViolation):
            db.execute("UPDATE stock_balances SET quantity = -1")

    command.downgrade(config, "base")
    with psycopg.connect(empty_database) as db:
        for table in ("products", "stock_balances", "suppliers"):
            assert db.execute("SELECT to_regclass(%s)", (table,)).fetchone() == (None,)
    command.upgrade(config, "head")
