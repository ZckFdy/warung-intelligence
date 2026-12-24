"""Shared request deduplication for purchases, sales and expenses."""
from hashlib import sha256

from sqlalchemy import text

MAX_QUANTITY = 2**31 - 1
MAX_RUPIAH = 2**53 - 1  # Keep integer amounts exact in JavaScript.


class Rejected(Exception):
    def __init__(self, status, code, message, **details):
        self.status, self.code, self.message = status, code, message
        self.details = details


def owner_event(db, action, reference):
    db.execute(text("""
        INSERT INTO staff_activity(staff_role,action,reference) VALUES ('owner',:action,:reference)
    """), dict(action=action, reference=str(reference)))


def claim_request(db, key, operation, payload, staff_role="owner"):
    """Return the request ID and whether this transaction won the unique key."""
    args = dict(key=key, operation=operation, staff_role=staff_role,
                fingerprint=sha256(payload.model_dump_json(exclude_none=True).encode()).hexdigest())
    request_id = db.scalar(text("""
        INSERT INTO requests (key, operation, payload_fingerprint, staff_role)
        VALUES (:key, :operation, :fingerprint, :staff_role)
        ON CONFLICT (key) DO NOTHING RETURNING id
    """), args)
    if request_id is not None:
        # A till count must see every completed financial write. Regular writers
        # share a lock and can still run concurrently with one another.
        if operation == "cash_event":
            db.execute(text("SELECT pg_advisory_xact_lock(16, 1)"))
        elif operation != "transfer":
            db.execute(text("SELECT pg_advisory_xact_lock_shared(16, 1)"))
        return request_id, True

    # A concurrent INSERT finishes before ON CONFLICT returns. Read its committed row.
    original = db.scalar(text("""
        SELECT id FROM requests WHERE key = :key AND operation = :operation
            AND payload_fingerprint = :fingerprint
    """), args)
    if original is None:
        raise Rejected(409, "KEY_CONFLICT", "Kunci sudah dipakai untuk transaksi lain.")
    return original, False
