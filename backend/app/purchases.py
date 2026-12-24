"""Record one purchase and all stock changes in one transaction."""
from datetime import date, timedelta, timezone
from typing import Literal
from decimal import Decimal, ROUND_HALF_UP, localcontext

from fastapi import APIRouter, Header, Query, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable
from app.transactions import MAX_QUANTITY, MAX_RUPIAH, Rejected, claim_request

WIB = timezone(timedelta(hours=7))
router = APIRouter(tags=["Purchases"])


class Package(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    unit: Literal["pak", "dus", "kg"]
    factor: int = Field(ge=2, le=MAX_QUANTITY)


class Line(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    product_id: int = Field(gt=0, le=2**63 - 1)
    quantity: int = Field(gt=0, le=MAX_QUANTITY)
    unit_cost: int = Field(ge=0, le=MAX_RUPIAH)
    package: Package | None = None
    location: Literal["shelf", "warehouse"] | None = None
    expires_on: str | None = Field(None, pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")

    @model_validator(mode="after")
    def valid_date(self):
        if self.expires_on:
            date.fromisoformat(self.expires_on)
        return self


class Purchase(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    supplier_id: int = Field(gt=0, le=2**63 - 1)
    items: list[Line] = Field(min_length=1)
    due_on: str | None = Field(None, pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    advance: int | None = Field(None, ge=0, le=MAX_RUPIAH)

    @property
    def total(self):
        return sum(line.quantity * line.unit_cost for line in self.items)

    @model_validator(mode="after")
    def check_items(self):
        if len({item.product_id for item in self.items}) != len(self.items):
            raise ValueError("Duplicate product")
        if self.due_on:
            date.fromisoformat(self.due_on)
            if (self.advance or 0) >= self.total:
                raise ValueError("No outstanding balance")
        elif self.advance is not None:
            raise ValueError("Due date required")
        if self.total > MAX_RUPIAH:
            raise ValueError("Total too large")
        return self


def receipt(db, purchase_id):
    header = db.execute(text("""
        SELECT id, number, supplier_id, supplier_name, occurred_at, total, due_on, advance
        FROM purchases WHERE id = :id
    """), {"id": purchase_id}).mappings().first()
    if not header:
        return JSONResponse(status_code=404, content={
            "code": "PURCHASE_NOT_FOUND", "message": "Bukti pembelian tidak ditemukan.",
        })
    rows = db.execute(text("""
        SELECT i.product_id, i.code, i.name, i.unit, i.quantity, i.unit_cost, i.subtotal,
               i.factor, i.base_unit, i.stock_quantity, l.received_at AS location, l.expires_on
        FROM purchase_items i LEFT JOIN stock_lots l ON l.purchase_item_id = i.id
        WHERE i.purchase_id = :id ORDER BY i.id
    """), {"id": purchase_id})
    return {**header, "items": [dict(row) for row in rows.mappings()]}


def register(db, key, purchase):
    request_id, created = claim_request(db, key, "purchase", purchase)
    if not created:
        return db.execute(text("SELECT id FROM purchases WHERE request_id = :id"),
                          {"id": request_id}).scalar_one(), False

    supplier = db.scalar(text("SELECT name FROM suppliers WHERE id = :id"),
                         {"id": purchase.supplier_id})
    if not supplier:
        raise Rejected(404, "SUPPLIER_NOT_FOUND", "Pemasok tidak ditemukan.")

    # Always acquire locks in product order, even for carts in reverse order.
    rows = db.execute(text("""
        SELECT p.id, p.code, p.name, p.unit, p.pack_size, p.case_size, b.quantity, b.average_cost
        FROM products p JOIN stock_balances b ON p.id = b.product_id
        WHERE p.id = ANY(:ids) ORDER BY p.id FOR UPDATE OF b FOR SHARE OF p
    """), {"ids": [item.product_id for item in purchase.items]})
    balances = {row.id: row for row in rows}
    if len(balances) != len(purchase.items):
        raise Rejected(404, "PRODUCT_NOT_FOUND", "Barang atau saldo tidak ditemukan.")

    due = date.fromisoformat(purchase.due_on) if purchase.due_on else None
    if due and due < db.scalar(text("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date")):
        raise Rejected(422, "INVALID_DUE", "Tanggal jatuh tempo sudah lewat.")
    purchase_id, occurred_at = db.execute(text("""
        INSERT INTO purchases (number, supplier_id, supplier_name, total, request_id, due_on, advance)
        VALUES (:number, :supplier, :name, :total, :request, :due, :advance) RETURNING id, occurred_at
    """), dict(number=f"BM-{request_id:06d}", supplier=purchase.supplier_id,
               due=due, advance=purchase.advance or 0, name=supplier, total=purchase.total, request=request_id)).one()

    for line in purchase.items:
        stock = balances[line.product_id]
        unit, factor = stock.unit, 1
        if line.package:
            unit = line.package.unit
            base = stock.unit.strip().lower()
            factors = {"pak": stock.pack_size, "dus": stock.case_size,
                       "kg": 1000 if base in ("g", "gram") else 0}
            factor = factors[unit]
            if unit == base or factor != line.package.factor:
                raise Rejected(409, "UNIT_CHANGED", "Periksa isi kemasan dan muat ulang data barang.")
        delta = line.quantity * factor
        location = line.location or "shelf"
        expires = date.fromisoformat(line.expires_on) if line.expires_on else None
        if expires and expires <= occurred_at.astimezone(WIB).date() and location == "shelf":
            raise Rejected(422, "EXPIRED", "Barang kedaluwarsa tidak boleh masuk rak.")
        quantity = stock.quantity + delta
        if quantity > MAX_QUANTITY:
            raise Rejected(422, "STOCK_LIMIT", "Jumlah stok melebihi kapasitas.")
        with localcontext() as ctx:
            ctx.prec = 48
            value = stock.quantity * stock.average_cost + line.quantity * line.unit_cost
            average = (value / quantity).quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)
        item_id = db.scalar(text("""
            INSERT INTO purchase_items
                (purchase_id, product_id, code, name, unit, quantity, unit_cost, factor, base_unit)
            VALUES (:purchase, :product_id, :code, :name, :unit, :quantity, :unit_cost, :factor, :base_unit)
            RETURNING id
        """), dict(purchase=purchase_id, code=stock.code, name=stock.name,
                   unit=unit, factor=factor, base_unit=stock.unit, **line.model_dump(exclude={"package"})))
        db.execute(text("""
            INSERT INTO stock_lots(product_id, purchase_item_id, received_at, expires_on, shelf, warehouse)
            VALUES (:product, :item, :location, :expires, :shelf, :warehouse)
        """), dict(product=stock.id, item=item_id, location=location, expires=expires,
                   shelf=delta if location == "shelf" else 0,
                   warehouse=delta if location == "warehouse" else 0))
        db.execute(text("""
            UPDATE stock_balances SET quantity = :quantity, average_cost = :average
            WHERE product_id = :product
        """), dict(product=stock.id, quantity=quantity, average=average))
        db.execute(text("""
            INSERT INTO stock_movements (product_id, purchase_item_id, delta, occurred_at)
            VALUES (:product, :item, :delta, :time)
        """), dict(product=stock.id, item=item_id, delta=delta, time=occurred_at))
    return purchase_id, True


@router.post("/purchases", status_code=201, responses={200: {"description": "Original receipt"}})
def purchase_goods(purchase: Purchase, response: Response,
                   idempotency_key: str = Header(min_length=1, max_length=128, pattern=r"^\S+$")):
    try:
        with catalog_connection() as db:
            purchase_id, created = register(db, idempotency_key, purchase)
            response.status_code = 201 if created else 200
            return receipt(db, purchase_id)
    except Rejected as exc:
        return JSONResponse(status_code=exc.status, content={"code": exc.code, "message": exc.message})
    except SQLAlchemyError:
        return unavailable()


@router.get("/purchases/{purchase_id}")
def get_purchase(purchase_id: int):
    try:
        with catalog_connection() as db:
            return receipt(db, purchase_id)
    except SQLAlchemyError:
        return unavailable()


@router.get("/products/{product_id}/movements")
def movements(product_id: int, page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100)):
    try:
        with catalog_connection() as db:
            db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"))
            args = dict(id=product_id, limit=limit, offset=(page - 1) * limit)
            stock = db.execute(text("""
                SELECT quantity, average_cost FROM stock_balances WHERE product_id = :id
            """), args).mappings().first()
            if not stock:
                return JSONResponse(status_code=404, content={
                    "code": "PRODUCT_NOT_FOUND", "message": "Barang tidak ditemukan.",
                })
            count = db.scalar(text("SELECT count(*) FROM stock_movements WHERE product_id = :id"), args)
            rows = db.execute(text("""
                SELECT m.id, m.delta, m.occurred_at,
                       CASE WHEN m.partial_id IS NOT NULL THEN 'partial' WHEN m.reversal_item_id IS NOT NULL THEN r.kind WHEN m.opening_id IS NOT NULL THEN 'opening' WHEN m.count_id IS NOT NULL THEN 'count' WHEN m.delta > 0 THEN 'purchase' ELSE 'sale' END AS type,
                       coalesce(p.id, s.id, m.count_id, m.opening_id) AS source_id, coalesce(p.number, s.number) AS number,
                       c.reason, c.location, c.lot_id, c.expected, c.counted, c.note, c.amount, o.shelf, o.warehouse, o.expires_on,
                       p.supplier_name, coalesce(i.unit_cost, c.unit_cost, o.cost) AS unit_cost, i.unit, i.quantity, i.factor, si.unit_price
                FROM stock_movements m
                LEFT JOIN opening_stock o ON o.product_id = m.opening_id
                LEFT JOIN stock_counts c ON c.request_id = m.count_id
                LEFT JOIN purchase_items i ON m.purchase_item_id = i.id
                LEFT JOIN purchases p ON i.purchase_id = p.id
                LEFT JOIN partial_returns pr ON pr.request_id=m.partial_id
                LEFT JOIN sale_items si ON coalesce(m.sale_item_id,m.reversal_item_id) = si.id
                    OR (pr.sale_id=si.sale_id AND pr.product_id=si.product_id)
                LEFT JOIN reversals r ON r.sale_id=si.sale_id
                LEFT JOIN sales s ON si.sale_id = s.id
                WHERE m.product_id = :id
                ORDER BY m.occurred_at DESC, m.id DESC LIMIT :limit OFFSET :offset
            """), args)
            return {**stock, "total": count, "page": page, "limit": limit,
                    "items": [dict(row) for row in rows.mappings()]}
    except SQLAlchemyError:
        return unavailable()
