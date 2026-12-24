"""Reconcile a Jakarta calendar day with an immutable physical count."""
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import text

from app.transactions import MAX_RUPIAH, Rejected


class CashEvent(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", str_strip_whitespace=True)
    business_day: str = Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    kind: Literal["open", "in", "out", "withdraw", "close"]
    amount: int = Field(ge=0, le=MAX_RUPIAH)
    note: str | None = Field(None, max_length=200, pattern=r"^[^\x00]*$")
    expected: int | None = Field(None, ge=-MAX_RUPIAH, le=MAX_RUPIAH)
    movements: int | None = Field(None, ge=0, le=MAX_RUPIAH)

    @model_validator(mode="after")
    def validate_event(self):
        date.fromisoformat(self.business_day)
        if self.kind in ("in", "out", "withdraw") and (not self.amount or not self.note):
            raise ValueError("Amount and note required")
        if self.kind == "close":
            if self.expected is None or self.movements is None:
                raise ValueError("Reconciliation required")
        elif self.expected is not None or self.movements is not None:
            raise ValueError("Only closing accepts a balance")
        return self


def drawer_state(db, day, report, movements):
    events = [dict(row) for row in db.execute(text("""
        SELECT request_id, kind, amount, note, expected, movements, occurred_at
        FROM cash_events WHERE business_day = :day ORDER BY occurred_at, request_id
    """), {"day": day}).mappings()]
    opening = next((e["amount"] for e in events if e["kind"] == "open"), None)
    closing = next((e for e in reversed(events) if e["kind"] == "close"), None)
    manual = [e for e in events if e["kind"] in ("in", "out", "withdraw")]
    movements += len(manual)
    incoming = report["cash_sales"] + report["cash_collections"]
    outgoing = report.get("cash_refunds", 0) + report["purchase_cash"] + report["supplier_cash"] + report["operating_expenses"]
    incoming += sum(e["amount"] for e in manual if e["kind"] == "in")
    outgoing += sum(e["amount"] for e in manual if e["kind"] != "in")
    expected = None if opening is None else opening + incoming - outgoing
    status = "unopened" if opening is None else "open"
    if closing:
        status = "closed" if (closing["movements"], closing["expected"]) == (movements, expected) else "recount"
    return dict(status=status, opening=opening, incoming=incoming, outgoing=outgoing,
                expected=expected, movements=movements, events=events,
                counted=closing["amount"] if closing else None,
                difference=closing["amount"] - closing["expected"] if closing else None)


def save_event(db, key, event, build_report):
    day = date.fromisoformat(event.business_day)
    today = db.scalar(text("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date"))
    if day != today and not (event.kind == "close" and day < today):
        raise Rejected(409, "WRONG_DAY", "Pilih laporan hari ini untuk mencatat kas.")
    drawer = build_report(db, day)["drawer"]
    if (event.kind == "open") != (drawer["opening"] is None):
        raise Rejected(409, "OPENING_CHANGED", "Periksa kembali modal awal hari ini.")
    if drawer["status"] == "closed":
        raise Rejected(409, "ALREADY_CLOSED", "Kas sudah ditutup.")
    if event.kind == "close" and (event.expected != drawer["expected"] or event.movements != drawer["movements"]):
        raise Rejected(409, "BALANCE_CHANGED", "Kas berubah. Hitung ulang sebelum menutup kas.")
    db.execute(text("""
        INSERT INTO cash_events (request_id, business_day, kind, amount, note, expected, movements)
        VALUES (:key, :business_day, :kind, :amount, :note, :expected, :movements)
    """), {**event.model_dump(), "business_day": day, "key": key})
