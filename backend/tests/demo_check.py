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
    ctx = multiprocessing.get_context("spawn")
    for phase in ("checkout", "reopen"):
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
