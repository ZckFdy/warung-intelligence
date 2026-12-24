"""Owner-only payments against saved sales and purchases."""
from typing import Literal

from fastapi import APIRouter, Header, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable
from app.transactions import claim_request, MAX_RUPIAH, Rejected

router = APIRouter(tags=["Credit"])


class Repayment(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    sale_id: int = Field(gt=0, le=2**63 - 1)
    amount: int = Field(gt=0, le=MAX_RUPIAH)
    method: Literal["cash", "transfer"]


@router.get("/receivables")
def receivables():
    try:
        with catalog_connection() as db:
            rows = db.execute(text("""
                SELECT s.id, s.number, s.customer, s.occurred_at, s.credit,
                       s.credit - coalesce(sum(r.amount), 0) AS remaining,
                       coalesce(json_agg(r ORDER BY r.occurred_at, r.request_id)
                                FILTER (WHERE r.request_id IS NOT NULL), '[]') AS payments
                FROM sales s LEFT JOIN repayments r ON r.sale_id = s.id
                WHERE s.credit > 0 AND NOT EXISTS (SELECT FROM reversals WHERE sale_id=s.id) GROUP BY s.id ORDER BY s.occurred_at DESC, s.id DESC
            """)).mappings()
            return {"items": [dict(row) for row in rows]}
    except SQLAlchemyError:
        return unavailable()


class SupplierPayment(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    purchase_id: int = Field(gt=0, le=2**63 - 1)
    amount: int = Field(gt=0, le=MAX_RUPIAH)
    method: Literal["cash", "transfer"]


@router.get("/payables")
def payables():
    try:
        with catalog_connection() as db:
            rows = db.execute(text("""
                SELECT p.id, p.number, p.supplier_name, p.supplier_id, p.occurred_at,
                       p.due_on, p.total, p.advance, p.total - p.advance AS credit,
                       p.due_on - (now() AT TIME ZONE 'Asia/Jakarta')::date AS days_left,
                       p.total - p.advance - coalesce(sum(r.amount), 0) AS remaining,
                       coalesce(json_agg(r ORDER BY r.occurred_at, r.request_id)
                                FILTER (WHERE r.request_id IS NOT NULL), '[]') AS payments
                FROM purchases p LEFT JOIN supplier_payments r ON r.purchase_id = p.id
                WHERE p.due_on IS NOT NULL GROUP BY p.id ORDER BY p.due_on, p.id
            """)).mappings()
            return {"items": [dict(row) for row in rows]}
    except SQLAlchemyError:
        return unavailable()


@router.post("/supplier-payments")
def pay_supplier(payment: SupplierPayment, response: Response,
                 idempotency_key: str = Header(min_length=1, max_length=128, pattern=r"^\S+$")):
    try:
        with catalog_connection() as db:
            key, created = claim_request(db, idempotency_key, "supplier_payment", payment)
            if created:
                # Negative keys keep purchase locks independent of sales.
                db.execute(text("SELECT pg_advisory_xact_lock(CAST(:id AS bigint))"),
                           {"id": -payment.purchase_id})
                balance = db.scalar(text("""
                    SELECT total - advance - coalesce(
                        (SELECT sum(amount) FROM supplier_payments WHERE purchase_id = :id), 0)
                    FROM purchases WHERE id = :id AND due_on IS NOT NULL
                """), {"id": payment.purchase_id})
                if balance is None:
                    raise Rejected(404, "NO_PAYABLE", "Pembelian tempo tidak ditemukan.")
                if payment.amount > balance:
                    raise Rejected(409, "EXCESS_PAYMENT", "Pembayaran melebihi sisa utang.")
                db.execute(text("""
                    INSERT INTO supplier_payments(request_id, purchase_id, amount, method)
                    VALUES (:key, :purchase_id, :amount, :method)
                """), {"key": key, **payment.model_dump()})
            response.status_code = 201 if created else 200
            return dict(db.execute(text("SELECT * FROM supplier_payments WHERE request_id = :key"),
                                   {"key": key}).mappings().one())
    except Rejected as exc:
        return JSONResponse(status_code=exc.status, content={"code": exc.code, "message": exc.message})
    except SQLAlchemyError:
        return unavailable()


@router.post("/repayments")
def repay(payment: Repayment, response: Response,
          idempotency_key: str = Header(min_length=1, max_length=128, pattern=r"^\S+$")):
    try:
        with catalog_connection() as db:
            key, created = claim_request(db, idempotency_key, "repayment", payment)
            if created:
                # Serialize collections per receipt without granting UPDATE on immutable sales.
                db.execute(text("SELECT pg_advisory_xact_lock(CAST(:id AS bigint))"), {"id": payment.sale_id})
                remaining = db.scalar(text("""
                    SELECT credit - coalesce((SELECT sum(amount) FROM repayments WHERE sale_id = :id), 0)
                    FROM sales WHERE id = :id AND credit > 0 AND NOT EXISTS (SELECT FROM reversals WHERE sale_id=:id)
                """), {"id": payment.sale_id})
                if remaining is None:
                    raise Rejected(404, "NO_CREDIT", "Bon tidak ditemukan.")
                if payment.amount > remaining:
                    raise Rejected(409, "EXCESS_PAYMENT", "Jumlah melebihi sisa bon. Periksa riwayat pembayaran.")
                db.execute(text("""
                    INSERT INTO repayments(request_id, sale_id, amount, method)
                    VALUES (:key, :sale_id, :amount, :method)
                """), {"key": key, **payment.model_dump()})
            response.status_code = 201 if created else 200
            return dict(db.execute(text("SELECT * FROM repayments WHERE request_id = :key"),
                                   {"key": key}).mappings().one())
    except Rejected as exc:
        return JSONResponse(status_code=exc.status, content={"code": exc.code, "message": exc.message})
    except SQLAlchemyError:
        return unavailable()
