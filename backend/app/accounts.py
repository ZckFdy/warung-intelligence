"""Set or rotate a local password with the migration role."""
import argparse
from getpass import getpass
import hashlib
import os
from pathlib import Path
import secrets

from dotenv import dotenv_values
import psycopg


def derive(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**17, r=8, p=1,
                          maxmem=192 * 1024**2, dklen=32)


def set_password(db, role, password):
    if not 12 <= len(password) <= 128 or not password.strip():
        raise ValueError("Gunakan 12 sampai 128 karakter.")
    salt = secrets.token_bytes(16)
    db.execute("""
        INSERT INTO staff (role, salt, password_hash) VALUES (%s, %s, %s)
        ON CONFLICT (role) DO UPDATE SET salt = excluded.salt,
            password_hash = excluded.password_hash, failures = 0, locked_until = NULL
    """, (role, salt, derive(password, salt)))
    db.execute("DELETE FROM staff_sessions WHERE role = %s", (role,))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("role", choices=["owner", "helper"])
    args = parser.parse_args()
    path = Path(__file__).resolve().parents[1] / ".local/migration.env"
    uri = os.getenv("MIGRATION_DATABASE_URL") or dotenv_values(path)["MIGRATION_DATABASE_URL"]
    password = getpass("Kata sandi baru (12–128 karakter) : ")
    if password != getpass("Ulangi kata sandi : "):
        raise SystemExit("Kata sandi tidak sama.")
    with psycopg.connect(uri) as db:
        set_password(db, args.role, password)
    print("Kata sandi diperbarui. Semua sesi akun ini telah dicabut.")
