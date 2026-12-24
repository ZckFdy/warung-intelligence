"""Reconcile physical stock under the same balance lock as checkout."""
from typing import Literal

from fastapi import APIRouter, Header, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable
from app.transactions import MAX_QUANTITY, MAX_RUPIAH, Rejected, claim_request

router = APIRouter(tags=["Inventory"])


class Count(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", str_strip_whitespace=True)
    product_id: int = Field(gt=0, le=2**63 - 1)
    lot_id: int = Field(gt=0, le=2**63 - 1)
    location: Literal["shelf", "warehouse"]
    expected: int = Field(ge=0, le=MAX_QUANTITY)
    counted: int = Field(ge=0, le=MAX_QUANTITY)
    reason: Literal["count", "damaged", "expired", "missing", "family"]
    note: str = Field(min_length=1, max_length=200, pattern=r"^[^\x00]+$")


def reconcile(db, key, data):
    args = dict(data.model_dump(), key=key)
    balance = db.execute(text("""
        SELECT quantity, average_cost FROM stock_balances WHERE product_id=:product_id FOR UPDATE
    """), args).first()
    lot = db.execute(text("""
        SELECT shelf, warehouse, expires_on <= (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date AS expired
        FROM stock_lots WHERE id=:lot_id AND product_id=:product_id FOR UPDATE
    """), args).mappings().first()
    if not balance or not lot:
        raise Rejected(404, "UNKNOWN_LOT", "Batch barang tidak ditemukan.")
    if lot[data.location] != data.expected:
        raise Rejected(409, "STALE_COUNT", "Stok berubah. Hitung ulang sebelum menyimpan.")
    delta = data.counted - data.expected
    if data.reason != "count" and delta >= 0:
        raise Rejected(422, "INVALID_REASON", "Pilih opname untuk stok tetap atau bertambah.")
    if data.reason == "expired" and lot["expired"] is False:
        raise Rejected(422, "NOT_EXPIRED", "Tanggal kedaluwarsa batch belum lewat.")
    if lot["expired"] and ((data.location == "shelf" and delta > 0) or data.reason == "family"):
        raise Rejected(422, "EXPIRED", "Barang kedaluwarsa tidak boleh ditambah ke rak atau dikonsumsi.")
    if not 0 <= balance.quantity + delta <= MAX_QUANTITY or abs(delta) * balance.average_cost > MAX_RUPIAH:
        raise Rejected(422, "COUNT_LIMIT", "Jumlah atau nilai koreksi terlalu besar.")
    args.update(cost=balance.average_cost, delta=delta)
    db.execute(text("""
        INSERT INTO stock_counts(request_id, product_id, lot_id, location, expected, counted, reason, note, unit_cost)
        VALUES (:key, :product_id, :lot_id, :location, :expected, :counted, :reason, :note, :cost)
    """), args)
    if delta:
        db.execute(text("""
            UPDATE stock_lots SET shelf=CASE WHEN :location='shelf' THEN :counted ELSE shelf END,
                warehouse=CASE WHEN :location='warehouse' THEN :counted ELSE warehouse END WHERE id=:lot_id
        """), args)
        db.execute(text("UPDATE stock_balances SET quantity=quantity+:delta WHERE product_id=:product_id"), args)
    db.execute(text("""
        INSERT INTO stock_movements(product_id, count_id, delta, occurred_at)
        SELECT product_id, request_id, delta, occurred_at FROM stock_counts WHERE request_id=:key
    """), args)


@router.post("/stock-counts")
def record_count(data: Count, response: Response,
                 idempotency_key: str = Header(min_length=1, max_length=128, pattern=r"^\S+$")):
    try:
        with catalog_connection() as db:
            key, created = claim_request(db, idempotency_key, "stock_count", data)
            if created:
                reconcile(db, key, data)
            response.status_code = 201 if created else 200
            return dict(db.execute(text("SELECT * FROM stock_counts WHERE request_id=:key"),
                                   {"key": key}).mappings().one())
    except Rejected as exc:
        return JSONResponse(status_code=exc.status, content={"code": exc.code, "message": exc.message})
    except SQLAlchemyError:
        return unavailable()
