"""Local operator tool. Restore trusted local dumps only into a NEW database."""
import argparse
from datetime import datetime, timezone
import os
from pathlib import Path
import shutil
import subprocess
from uuid import uuid4

from cryptography.fernet import Fernet
import psycopg
from psycopg import sql

from practice import NAME, ROOT, url

DIRECTORY = ROOT / ".local/backups"


KEY = ROOT / ".local/keys/backup.key"


def initialize():
    KEY.parent.mkdir(parents=True, exist_ok=True)
    with KEY.open("xb") as file:
        file.write(Fernet.generate_key())
    print("Keep an offline copy of", KEY)


def run(tool, db, *args, data=None):
    binary = ROOT / ".local/pgsql/bin" / (tool + ".exe")
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith("PG")}
    env.update(PGHOST=db.host, PGPORT=str(db.port or 5432), PGUSER=db.username,
               PGPASSWORD=db.password or "", PGCONNECT_TIMEOUT="5")
    return subprocess.run([str(binary) if binary.exists() else shutil.which(tool) or tool,
                    "--no-password", "--dbname", db.database, *args], env=env, input=data, stdout=subprocess.PIPE, check=True).stdout


def backup(source, mode):
    DIRECTORY.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    path = DIRECTORY / f"{mode}-{stamp}-{uuid4().hex[:8]}.dump.enc"
    partial = path.with_suffix(".partial")
    cipher = Fernet(KEY.read_bytes())
    with psycopg.connect(source.render_as_string(hide_password=False)) as db:
        if db.execute("SELECT practice FROM store_mode").fetchone() != (mode == "practice",):
            raise ValueError("Wrong store mode")
    raw = run("pg_dump", source, "--format=custom", "--exclude-table-data=public.staff_sessions")
    if not raw.startswith(b"PGDMP"):
        raise RuntimeError("Missing PostgreSQL archive")
    partial.write_bytes(cipher.encrypt(raw))
    if cipher.decrypt(partial.read_bytes()) != raw:
        raise RuntimeError("Backup verification failed")
    partial.rename(path)
    print("Backup", path.name)
    return path


def restore(owner, path, *, drill_mode=None):
    if path.parent.resolve() != DIRECTORY.resolve() or not path.name.endswith((".dump", ".dump.enc")) or not path.is_file() or path.is_symlink():
        raise ValueError("Choose a trusted local .dump filename")
    data = path.read_bytes()
    if path.name.endswith(".enc"):
        data = Fernet(KEY.read_bytes()).decrypt(data)
    admin = url(".local/admin.env", "ADMIN_DATABASE_URL")
    if admin.port != owner.port:
        raise ValueError("Use the same local PostgreSQL cluster")
    target = owner.set(database="lismatrix_restore_" + uuid4().hex[:12])
    with psycopg.connect(admin.render_as_string(hide_password=False), autocommit=True) as db:
        db.execute(sql.SQL("CREATE DATABASE {} OWNER {}").format(
            sql.Identifier(target.database), sql.Identifier(owner.username)))
    if drill_mode is None:
        print("New database", target.database)
    try:
        restore_archive(target, data)
        if drill_mode is not None:
            from app.products import database
            from readiness import inspect_store

            app_url = url(".env", "DATABASE_URL")
            if app_url.port != owner.port or app_url.host != owner.host:
                raise ValueError("Use the same local cluster")
            runtime = app_url.set(database=target.database)
            engine = database(runtime.render_as_string(hide_password=False))
            try:
                with engine.begin() as db:
                    result = inspect_store(db, drill_mode == "practice")
                if not result["passed"]:
                    raise RuntimeError(result["differences"])
                print("Restored checks passed", result["counts"])
            finally:
                engine.dispose()
    finally:
        # Only the randomly named database created above belongs to this drill.
        if drill_mode is not None:
            with psycopg.connect(admin.render_as_string(hide_password=False), autocommit=True) as db:
                db.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(target.database)))


def restore_archive(target, data):
    run("pg_restore", target, "--exit-on-error", "--single-transaction", "--no-owner", data=data)
    with psycopg.connect(target.render_as_string(hide_password=False)) as db:
        result = db.execute("""
            SELECT (SELECT version_num FROM alembic_version), (SELECT count(*) FROM products),
                   (SELECT count(*) FROM sales), (SELECT count(*) FROM staff_sessions),
                   (SELECT count(*) FROM products p LEFT JOIN stock_balances b ON b.product_id=p.id
                    LEFT JOIN (SELECT product_id,sum(delta) net FROM stock_movements GROUP BY 1) m ON m.product_id=p.id
                    LEFT JOIN (SELECT product_id,sum(shelf+warehouse) held FROM stock_lots GROUP BY 1) l ON l.product_id=p.id
                    WHERE b.quantity IS NULL OR b.quantity<>coalesce(net,0) OR b.quantity<>coalesce(held,0))
        """).fetchone()
        print("Revision, products, sales, sessions, stock differences", result)
        if not result[0] or result[3:] != (0, 0):
            raise RuntimeError("Restore needs review")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["init", "backup", "restore", "drill"])
    parser.add_argument("source", nargs="?", help="main or practice for backup, trusted dump filename for restore")
    args = parser.parse_args()
    if args.action == "init":
        initialize()
        raise SystemExit(0)
    if not args.source:
        parser.error("A database mode or filename is required")
    owner = url(".local/migration.env", "MIGRATION_DATABASE_URL")
    if args.action == "restore":
        restore(owner, DIRECTORY / args.source)
    elif args.source in ("main", "practice") and owner.database != NAME:
        path = backup(owner if args.source == "main" else owner.set(database=NAME), args.source)
        if args.action == "drill":
            restore(owner, path, drill_mode=args.source)
    else:
        parser.error("Choose main or practice")
