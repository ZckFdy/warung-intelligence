"""Explicit full-stack check. Requires a built frontend and disposable PostgreSQL."""
import multiprocessing
import os
from pathlib import Path
import socket
import subprocess
import threading
import secrets
import psycopg
from app.accounts import set_password

from alembic import command
from alembic.config import Config
import uvicorn

ROOT = Path(__file__).resolve().parents[2]


def serve(sock, stop):
    server = uvicorn.Server(uvicorn.Config("app.main:app", log_level="warning"))

    def shutdown():
        stop.wait()
        server.should_exit = True

    threading.Thread(target=shutdown, daemon=True).start()
    server.run(sockets=[sock])


def test_restart(empty_database, monkeypatch):
    command.upgrade(Config(str(ROOT / "backend/alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    password = secrets.token_urlsafe(24)
    with psycopg.connect(empty_database) as db:
        set_password(db, "owner", password)
    run_browser(password, ("checkout", "reopen"))


def test_bulk_mobile(empty_database, monkeypatch):
    from time import perf_counter
    from fastapi.testclient import TestClient
    from app.main import app
    from test_excel import fixture

    command.upgrade(Config(str(ROOT / "backend/alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    password = secrets.token_urlsafe(24)
    with psycopg.connect(empty_database) as db:
        set_password(db, "owner", password)
    codes = [f"AU{i:05}" for i in range(5000)]
    with TestClient(app, headers={"X-Lismatrix": "1"}) as client:
        assert client.post("/api/v1/auth/login", json=dict(role="owner", password=password)).status_code == 200
        for opening in (False, True):
            rows = [[code, 4, 6, 2500] if opening else
                    [code, "Uji " + code, "pcs", 3500, "00" + str(i).zfill(8)] for i, code in enumerate(codes)]
            content = fixture(*rows, opening=opening)
            url = "/api/v1/catalog/import?opening=" + str(opening).lower()
            for save in (False, True):
                start = perf_counter()
                response = client.post(url + "&save=" + str(save).lower(), content=content)
                print(f"opening={opening} save={save} seconds={perf_counter()-start:.3f}")
                assert response.status_code == 200
                result = response.json()
                assert result["count"] == 5000 and result["saved"] == save
                if opening:
                    assert result["amount"] == 125000000
            assert client.post(url + "&save=true", content=content).status_code == 409
        assert client.get("/api/v1/products").json()["total"] == 5000
    run_browser(password, ("mobile",))
    with psycopg.connect(empty_database) as db:
        assert db.execute("SELECT count(*),sum(quantity) FROM stock_balances").fetchone() == (5000,49999)
        assert db.execute("SELECT count(*),sum(subtotal),sum(cogs) FROM sale_items").fetchone() == (1,3500,2500)


def run_browser(password, phases):
    ctx = multiprocessing.get_context("spawn")
    for phase in phases:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            # Queue the first request until the child starts accepting connections.
            sock.listen()
            port = sock.getsockname()[1]
            stop = ctx.Event()
            api = ctx.Process(target=serve, args=(sock, stop))
            api.start()
            try:
                sock.close()
                env = {k: v for k, v in os.environ.items() if not k.endswith(("DATABASE_URL", "POSTGRES_URL"))}
                env["DEMO_PASSWORD"] = password
                subprocess.run(["node", "demo.mjs", str(port), phase], env=env,
                               cwd=ROOT / "frontend", check=True, timeout=90)
            finally:
                stop.set()
                api.join(5)
                if api.is_alive():
                    api.terminate()
                    api.join()
            assert api.exitcode == 0
