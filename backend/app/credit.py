"""Owner-only payments against a specific saved sale."""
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
                WHERE s.credit > 0 GROUP BY s.id ORDER BY s.occurred_at DESC, s.id DESC
            """)).mappings()
            return {"items": [dict(row) for row in rows]}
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
                    FROM sales WHERE id = :id AND credit > 0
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
