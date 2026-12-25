import hashlib
import os
import secrets
from contextlib import contextmanager
from threading import BoundedSemaphore
from typing import Literal

import psycopg
from sqlalchemy.exc import SQLAlchemyError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, SecretStr

from app.accounts import derive

router = APIRouter(prefix="/auth")
PRACTICE = os.getenv("LISMATRIX_PRACTICE") == "1"
COOKIE = "lismatrix_practice_session" if PRACTICE else "lismatrix_session"
TTL = 8 * 3600
capacity = BoundedSemaphore(2)


class Login(BaseModel):
    role: Literal["owner", "helper"]
    password: SecretStr = Field(min_length=1, max_length=128)


@contextmanager
def connection(pool=None):
    try:
        # Authentication reads can reuse a socket, but never a prior session decision.
        if pool is not None:
            with pool.begin() as conn:
                db = conn.connection.driver_connection
                if db.execute("SELECT practice FROM store_mode WHERE singleton").fetchone() != (PRACTICE,):
                    raise HTTPException(503, "Mode database tidak sesuai.")
                yield db
            return
        with psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=3) as db:
            if db.execute("SELECT practice FROM store_mode WHERE singleton").fetchone() != (PRACTICE,):
                raise HTTPException(503, "Mode database tidak sesuai.")
            yield db
    except (KeyError, psycopg.Error, SQLAlchemyError):
        raise HTTPException(503, "Layanan akun tidak tersedia.") from None


def digest(token):
    return hashlib.sha256(token.encode()).digest()


def check_write(request):
    if request.headers.get("X-Store-Mode", "main") != ("practice" if PRACTICE else "main"):
        raise HTTPException(403, "Mode aplikasi tidak sesuai.")
    # Cross-origin HTML forms cannot set this header. No cross-origin CORS grants.
    if request.method != "GET" and request.headers.get("X-Lismatrix") != "1":
        raise HTTPException(403, "Permintaan tidak diizinkan.")


def authorize(request: Request, response: Response):
    token = request.cookies.get(COOKIE)
    if not token:
        raise HTTPException(401, "Silakan masuk.")
    with connection(getattr(request.state, "read_pool", None)) as db:
        row = db.execute("""
            SELECT role FROM staff_sessions WHERE digest = %s AND expires_at > now()
        """, (digest(token),)).fetchone()
    if not row:
        raise HTTPException(401, "Sesi berakhir.")
    check_write(request)
    role = row[0]
    allowed = {("GET", "/api/v1/sales/latest"),
               ("POST", "/api/v1/auth/password"), ("GET", "/api/v1/store"),
               ("GET", "/api/v1/products"), ("POST", "/api/v1/sales"),
               ("GET", "/api/v1/auth/session")}
    if role != "owner" and (request.method, request.url.path) not in allowed:
        raise HTTPException(403, "Hanya untuk pemilik.")
    response.headers["Cache-Control"] = "no-store"
    return role


@router.post("/login")
def login(data: Login, request: Request, response: Response):
    check_write(request)
    if not capacity.acquire(blocking=False):
        raise HTTPException(429, "Coba lagi nanti.")
    try:
        with connection() as db:
            row = db.execute("""
                SELECT salt, password_hash, locked_until > now() FROM staff
                WHERE role = %s FOR UPDATE
            """, (data.role,)).fetchone()
            if row and row[2]:
                raise HTTPException(429, "Tunggu 5 menit sebelum mencoba lagi.")
            candidate = derive(data.password.get_secret_value(), row[0] if row else bytes(16))
            if not row or not secrets.compare_digest(candidate, row[1]):
                db.execute("""
                    UPDATE staff SET failures = mod(failures + 1, 5),
                    locked_until = CASE WHEN failures >= 4 THEN now() + interval '5 minutes' END
                    WHERE role = %s
                """, (data.role,))
                # Return normally so failed attempt counters commit.
                response.status_code = 401
                return {"detail": "Akun atau kata sandi salah."}
            db.execute("UPDATE staff SET failures = 0, locked_until = NULL WHERE role = %s", (data.role,))
            db.execute("DELETE FROM staff_sessions WHERE expires_at <= now() OR digest = %s",
                       (digest(request.cookies.get(COOKIE, "")),))
            db.execute("INSERT INTO staff_activity(staff_role,action) VALUES (%s,'login')", (data.role,))
            token = secrets.token_urlsafe(32)
            db.execute("INSERT INTO staff_sessions VALUES (%s, %s, now() + %s * interval '1 second')",
                       (digest(token), data.role, TTL))
    finally:
        capacity.release()
    response.set_cookie(COOKIE, token, httponly=True, samesite="strict", max_age=TTL,
                        secure=request.url.scheme == "https", path="/api/v1")
    response.headers["Cache-Control"] = "no-store"
    return {"role": data.role}


class PasswordChange(BaseModel, extra="forbid"):
    current: SecretStr = Field(min_length=1, max_length=128)
    replacement: SecretStr = Field(min_length=12, max_length=128)


@router.post("/password")
def change_password(data: PasswordChange, response: Response, role: str = Depends(authorize)):
    old, new = data.current.get_secret_value(), data.replacement.get_secret_value()
    if not new.strip() or old == new:
        raise HTTPException(422, "Gunakan kata sandi baru yang berbeda.")
    if not capacity.acquire(blocking=False):
        raise HTTPException(429, "Coba lagi nanti.")
    try:
        with connection() as db:
            salt, current, locked = db.execute("""
                SELECT salt,password_hash,locked_until>now() FROM staff WHERE role=%s FOR UPDATE
            """, (role,)).fetchone()
            if locked:
                raise HTTPException(429, "Tunggu 5 menit sebelum mencoba lagi.")
            if not secrets.compare_digest(derive(old, salt), current):
                db.execute("""
                    UPDATE staff SET failures=mod(failures+1,5),
                    locked_until=CASE WHEN failures>=4 THEN now()+interval '5 minutes' END
                    WHERE role=%s
                """, (role,))
                response.status_code = 403
                return {"detail": "Kata sandi saat ini salah."}
            fresh = secrets.token_bytes(16)
            db.execute("""
                UPDATE staff SET salt=%s,password_hash=%s,failures=0,locked_until=NULL WHERE role=%s
            """, (fresh, derive(new, fresh), role))
            db.execute("DELETE FROM staff_sessions WHERE role=%s", (role,))
            db.execute("INSERT INTO staff_activity(staff_role,action) VALUES (%s,'password')", (role,))
    finally:
        capacity.release()
    response.delete_cookie(COOKIE, path="/api/v1", httponly=True, samesite="strict")
    return {"ok": True}


@router.post("/logout")
def logout(request: Request, response: Response):
    check_write(request)
    with connection() as db:
        db.execute("""WITH ended AS (DELETE FROM staff_sessions WHERE digest = %s RETURNING role)
                      INSERT INTO staff_activity(staff_role,action) SELECT role,'logout' FROM ended""",
                   (digest(request.cookies.get(COOKIE, "")),))
    response.delete_cookie(COOKIE, path="/api/v1", httponly=True, samesite="strict")
    return {"ok": True}
