"""Refunds are posted today, never backdated to the original checkout."""
from typing import Literal

from fastapi import APIRouter, Header, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable
from app.transactions import MAX_QUANTITY, Rejected, claim_request

router = APIRouter(tags=["Sales"])


class Reversal(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", str_strip_whitespace=True)
    sale_id: int = Field(gt=0, le=2**63-1)
    kind: Literal["return", "void", "partial"]
    product_id: int | None = Field(None, gt=0, le=2**63-1)
    quantity: int | None = Field(None, gt=0, le=MAX_QUANTITY)
    previous: int | None = Field(None, ge=0, le=MAX_QUANTITY)
    reason: str = Field(min_length=1, max_length=200, pattern=r"^[^\x00]+$")

    @model_validator(mode="after")
    def validate_fields(self):
        if any((value is not None) != (self.kind == "partial")
               for value in (self.product_id, self.quantity, self.previous)):
            raise ValueError("Periksa rincian retur.")
        return self


def partial(db, args):
    # Called under the receipt lock. Refuse stale previews even across different SKUs.
    sale = db.execute(text("""
        SELECT s.credit, s.total-s.transfer AS cash, count(r.request_id) AS previous,
               coalesce(sum(r.cash),0) AS refunded
        FROM sales s LEFT JOIN partial_returns r ON r.sale_id=s.id
        WHERE s.id=:sale_id GROUP BY s.id
    """), args).one()
    if sale.credit:
        raise Rejected(409, "CREDIT", "Retur sebagian hanya untuk penjualan tanpa bon.")
    if sale.previous != args["previous"]:
        raise Rejected(409, "STALE", "Riwayat retur berubah. Buka ulang struk.")
    line = db.execute(text("""
        SELECT i.id, i.quantity, i.unit_price, i.unit_cost, b.quantity AS stock,
               coalesce((SELECT sum(quantity) FROM partial_returns
                         WHERE sale_id=i.sale_id AND product_id=i.product_id),0) AS returned
        FROM sale_items i JOIN stock_balances b ON b.product_id=i.product_id
        WHERE i.sale_id=:sale_id AND i.product_id=:product_id FOR UPDATE OF b
    """), args).first()
    qty = args["quantity"]
    if not line or line.returned + qty > line.quantity or line.stock + qty > MAX_QUANTITY:
        raise Rejected(409, "LIMIT", "Jumlah retur melebihi sisa penjualan atau batas stok.")
    amount = qty * line.unit_price
    args.update(item=line.id, cost=line.unit_cost, returned=line.returned,
                amount=amount, cash=min(amount, sale.cash-sale.refunded))
    # Differences of rounded cumulative costs reconcile exactly on the last return.
    args["stamp"] = db.scalar(text("""
        INSERT INTO partial_returns(request_id,sale_id,product_id,quantity,amount,cash,cogs,reason)
        VALUES (:request_id,:sale_id,:product_id,:quantity,:amount,:cash,
            round((:returned+:quantity)*CAST(:cost AS numeric))-round(:returned*CAST(:cost AS numeric)),:reason)
        RETURNING occurred_at
    """), args)
    lots = db.execute(text("""
        SELECT a.lot_id, a.quantity-coalesce(sum(t.quantity),0) AS available
        FROM sale_allocations a JOIN stock_lots l ON l.id=a.lot_id
        LEFT JOIN (SELECT t.lot_id,t.quantity FROM returned_lots t JOIN partial_returns r USING(request_id)
                   WHERE r.sale_id=:sale_id AND r.product_id=:product_id) t ON t.lot_id=a.lot_id
        WHERE a.sale_item_id=:item AND l.product_id=:product_id
        GROUP BY a.lot_id,a.quantity,l.expires_on ORDER BY l.expires_on NULLS LAST,a.lot_id
    """), args).all()
    left = qty
    for lot in lots:
        units = min(left, lot.available)
        if units <= 0:
            continue
        params = dict(lot=lot.lot_id, units=units, key=args["request_id"])
        db.execute(text("UPDATE stock_lots SET warehouse=warehouse+:units WHERE id=:lot"), params)
        db.execute(text("INSERT INTO returned_lots(request_id,lot_id,quantity) VALUES (:key,:lot,:units)"), params)
        left -= units
    if left:
        raise Rejected(409, "LOT_HISTORY", "Riwayat batch tidak lengkap.")
    db.execute(text("""
        UPDATE stock_balances SET average_cost=round(
            (quantity*average_cost+:quantity*CAST(:cost AS numeric))/(quantity+:quantity),6),
            quantity=quantity+:quantity WHERE product_id=:product_id
    """), args)
    db.execute(text("""
        INSERT INTO stock_movements(product_id,partial_id,delta,occurred_at)
        VALUES (:product_id,:request_id,:quantity,:stamp)
    """), args)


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
    if data.kind == "partial":
        return partial(db, args)
    if db.scalar(text("SELECT EXISTS (SELECT FROM partial_returns WHERE sale_id=:sale_id)"), args):
        raise Rejected(409, "PARTIAL", "Sudah ada retur. Kembalikan hanya barang yang tersisa.")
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
            if data.kind == "partial":
                return dict(db.execute(text("SELECT *, amount-cash AS transfer FROM partial_returns WHERE request_id=:key"),
                                       {"key": key}).mappings().one())
            return dict(db.execute(text("SELECT * FROM reversals WHERE request_id=:key"),
                                   {"key": key}).mappings().one())
    except Rejected as exc:
        return JSONResponse(status_code=exc.status, content={"code": exc.code, "message": exc.message})
    except SQLAlchemyError:
        return unavailable()
