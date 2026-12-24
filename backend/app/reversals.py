"""Full refunds are posted today, never backdated to the original checkout."""
from typing import Literal

from fastapi import APIRouter, Header, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable
from app.transactions import MAX_QUANTITY, Rejected, claim_request

router = APIRouter(tags=["Sales"])


class Reversal(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", str_strip_whitespace=True)
    sale_id: int = Field(gt=0, le=2**63-1)
    kind: Literal["return", "void"]
    reason: str = Field(min_length=1, max_length=200, pattern=r"^[^\x00]+$")


def reverse(db, request_id, data):
    args = dict(**data.model_dump(), request_id=request_id)
    # Collections take the same lock. Only undo credit before its first repayment.
    db.execute(text("SELECT pg_advisory_xact_lock(CAST(:sale_id AS bigint))"), args)
    if not db.scalar(text("SELECT id FROM sales WHERE id=:sale_id"), args):
        raise Rejected(404, "MISSING", "Struk tidak ditemukan.")
    if db.scalar(text("SELECT EXISTS (SELECT FROM reversals WHERE sale_id=:sale_id)"), args):
        raise Rejected(409, "REVERSED", "Struk sudah diretur atau dibatalkan.")
    if db.scalar(text("SELECT EXISTS (SELECT FROM repayments WHERE sale_id=:sale_id)"), args):
        raise Rejected(409, "COLLECTED", "Bon sudah dicicil. Retur otomatis tidak tersedia.")
    lines = db.execute(text("""
        SELECT i.id, i.product_id, i.quantity, i.unit_cost, b.quantity AS current_stock
        FROM sale_items i JOIN stock_balances b ON b.product_id=i.product_id
        WHERE i.sale_id=:sale_id ORDER BY i.product_id FOR UPDATE OF b
    """), args).all()
    if not lines:
        raise Rejected(409, "EMPTY", "Struk tanpa rincian.")
    when = db.scalar(text("""
        INSERT INTO reversals(request_id,sale_id,kind,reason)
        VALUES (:request_id,:sale_id,:kind,:reason) RETURNING occurred_at
    """), args)
    for line in lines:
        if line.current_stock + line.quantity > MAX_QUANTITY:
            raise Rejected(409, "LIMIT", "Stok melebihi batas.")
        params = dict(item=line.id, product=line.product_id, qty=line.quantity, cost=line.unit_cost,
                      when=when, void=data.kind == "void")
        # A return goes to the warehouse for inspection. A void restores the original shelf.
        units = db.execute(text("""
            UPDATE stock_lots l SET
                shelf=l.shelf + CASE WHEN :void THEN a.quantity ELSE 0 END,
                warehouse=l.warehouse + CASE WHEN :void THEN 0 ELSE a.quantity END
            FROM sale_allocations a WHERE a.sale_item_id=:item AND a.lot_id=l.id
                AND l.product_id=:product RETURNING a.quantity
        """), params).scalars()
        if sum(units) != line.quantity:
            raise Rejected(409, "LOT_HISTORY", "Riwayat batch tidak lengkap.")
        db.execute(text("""
            UPDATE stock_balances SET
                average_cost=round((quantity*average_cost + :qty * CAST(:cost AS numeric))/(quantity+:qty),6),
                quantity=quantity+:qty WHERE product_id=:product
        """), params)
        db.execute(text("""
            INSERT INTO stock_movements(product_id,reversal_item_id,delta,occurred_at)
            VALUES (:product,:item,:qty,:when)
        """), params)


@router.post("/reversals")
def record(data: Reversal, response: Response,
           idempotency_key: str = Header(min_length=1, max_length=128, pattern=r"^\S+$")):
    try:
        with catalog_connection() as db:
            key, created = claim_request(db, idempotency_key, data.kind, data)
            if created:
                reverse(db, key, data)
            response.status_code = 201 if created else 200
            return dict(db.execute(text("SELECT * FROM reversals WHERE request_id=:key"),
                                   {"key": key}).mappings().one())
    except Rejected as exc:
        return JSONResponse(status_code=exc.status, content={"code": exc.code, "message": exc.message})
    except SQLAlchemyError:
        return unavailable()
