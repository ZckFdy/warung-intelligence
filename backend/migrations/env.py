"""Run migrations with a dedicated PostgreSQL login."""
import os
from pathlib import Path

from alembic import context
from dotenv import dotenv_values
from sqlalchemy import create_engine, make_url
from sqlalchemy.pool import NullPool


def run_migrations():
    path = Path(__file__).resolve().parents[1] / ".local" / "migration.env"
    uri = os.getenv("MIGRATION_DATABASE_URL") or dotenv_values(path).get("MIGRATION_DATABASE_URL")
    if not uri:
        raise RuntimeError("Set MIGRATION_DATABASE_URL in the environment or .local/migration.env")
    url = make_url(uri)
    if url.get_backend_name() != "postgresql" or not url.database:
        raise ValueError("Specify a PostgreSQL database for migrations")

    engine = create_engine(url.set(drivername="postgresql+psycopg"), poolclass=NullPool)
    with engine.connect() as connection:
        context.configure(connection=connection)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    context.configure(dialect_name="postgresql", literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    run_migrations()
