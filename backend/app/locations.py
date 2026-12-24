"""Owner-only location management and shelf allocation under the product balance lock."""
from typing import Literal

from fastapi import APIRouter, Header, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable
from app.transactions import MAX_QUANTITY, Rejected, claim_request

router = APIRouter(tags=["Inventory"])


class Transfer(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    lot_id: int = Field(gt=0, le=2**63 - 1)
    destination: Literal["shelf", "warehouse"]
    quantity: int = Field(gt=0, le=MAX_QUANTITY)


@router.get("/products/{product_id}/locations")
def locations(product_id: int, include_empty: bool = False):
    try:
        with catalog_connection() as db:
            db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"))
            params = {"id": product_id, "all_lots": include_empty}
            lots = db.execute(text("""
                SELECT l.id, l.shelf, l.warehouse, l.expires_on, p.number,
                       l.expires_on - (now() AT TIME ZONE 'Asia/Jakarta')::date AS days_left
                FROM stock_lots l
                LEFT JOIN purchase_items i ON i.id = l.purchase_item_id
                LEFT JOIN purchases p ON p.id = i.purchase_id
                WHERE l.product_id = :id AND (:all_lots OR shelf > 0 OR warehouse > 0)
                ORDER BY expires_on NULLS LAST, l.id
            """), params).mappings().all()
            transfers = db.execute(text("""
                SELECT t.* FROM location_transfers t JOIN stock_lots l ON l.id = t.lot_id
                WHERE l.product_id = :id ORDER BY t.occurred_at DESC, t.request_id DESC LIMIT 20
            """), params).mappings().all()
            return {"lots": [dict(r) for r in lots], "transfers": [dict(r) for r in transfers]}
    except SQLAlchemyError:
        return unavailable()


@router.post("/transfers")
def transfer(data: Transfer, response: Response,
             idempotency_key: str = Header(min_length=1, max_length=128, pattern=r"^\S+$")):
    try:
        with catalog_connection() as db:
            request_id, created = claim_request(db, idempotency_key, "transfer", data)
            if created:
                product = db.scalar(text("""
                    SELECT b.product_id FROM stock_balances b JOIN stock_lots l ON l.product_id = b.product_id
                    WHERE l.id = :lot FOR UPDATE OF b
                """), {"lot": data.lot_id})
                if product is None:
                    raise Rejected(404, "LOT_NOT_FOUND", "Batch tidak ditemukan.")
                delta = data.quantity if data.destination == "shelf" else -data.quantity
                moved = db.scalar(text("""
                    UPDATE stock_lots SET shelf = shelf + :delta, warehouse = warehouse - :delta
                    WHERE id = :lot AND shelf >= -:delta AND warehouse >= :delta
                      AND (:delta < 0 OR expires_on IS NULL OR expires_on > (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date)
                    RETURNING id
                """), {"lot": data.lot_id, "delta": delta})
                if moved is None:
                    raise Rejected(409, "TRANSFER_REJECTED", "Stok asal kurang atau batch kedaluwarsa.")
                db.execute(text("""
                    INSERT INTO location_transfers(request_id, lot_id, shelf_delta) VALUES (:id,:lot,:delta)
                """), {"id": request_id, "lot": moved, "delta": delta})
            response.status_code = 201 if created else 200
            return dict(db.execute(text("SELECT * FROM location_transfers WHERE request_id = :id"),
                                   {"id": request_id}).mappings().one())
    except Rejected as exc:
        return JSONResponse(status_code=exc.status, content={"code": exc.code, "message": exc.message})
    except SQLAlchemyError:
        return unavailable()


def allocate(db, item_id, product, quantity, sale_time):
    # The caller locks all balance rows before touching any lots.
    lots = db.execute(text("""
        SELECT id, shelf FROM stock_lots WHERE product_id = :product AND shelf > 0
          AND (expires_on IS NULL OR expires_on > (:sold AT TIME ZONE 'Asia/Jakarta')::date)
        ORDER BY expires_on NULLS LAST, id FOR UPDATE
    """), {"product": product.id, "sold": sale_time})
    remaining = quantity
    for lot in lots:
        take = min(remaining, lot.shelf)
        params = {"lot": lot.id, "qty": take, "item": item_id}
        db.execute(text("UPDATE stock_lots SET shelf = shelf - :qty WHERE id = :lot"), params)
        db.execute(text("""
            INSERT INTO sale_allocations(sale_item_id, lot_id, quantity) VALUES (:item, :lot, :qty)
        """), params)
        remaining -= take
        if not remaining:
            return
    raise Rejected(409, "INSUFFICIENT_STOCK", f"Stok rak layak jual {product.name} tersisa {quantity - remaining}.",
                   product_id=product.id, available=quantity - remaining)
