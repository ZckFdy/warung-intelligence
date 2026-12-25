"""Cash checkout with immutable receipt lines and per-product stock locks."""
from app.auth import authorize
from fastapi import Depends, APIRouter, Header, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable
from app.locations import allocate
from app.transactions import MAX_QUANTITY, MAX_RUPIAH, Rejected, claim_request

router = APIRouter(tags=["Sales"])


class SaleLine(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    product_id: int = Field(gt=0, le=2**63 - 1)
    quantity: int = Field(gt=0, le=MAX_QUANTITY)
    expected_price: int = Field(gt=0, le=MAX_RUPIAH)


class Sale(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    paid: int = Field(ge=0, le=MAX_RUPIAH)
    transfer: int | None = Field(None, ge=0, le=MAX_RUPIAH)
    customer: str | None = Field(None, min_length=1, max_length=100, pattern=r"^[^\x00-\x1f]+$")
    items: list[SaleLine] = Field(min_length=1)

    @model_validator(mode="after")
    def distinct_products(self):
        if self.customer is not None and not self.customer.strip():
            raise ValueError("Customer required")
        if len({line.product_id for line in self.items}) != len(self.items):
            raise ValueError("Duplicate product")
        return self


def receipt(db, sale_id):
    header = db.execute(text("""
        SELECT s.id,s.number,s.occurred_at,s.total,s.paid,s.change_due,s.customer,s.credit,s.transfer,
               r.staff_role AS cashier FROM sales s JOIN requests r ON r.id=s.request_id WHERE s.id=:id
    """), {"id": sale_id}).mappings().first()
    if not header:
        return JSONResponse(status_code=404, content={
            "code": "SALE_NOT_FOUND", "message": "Struk tidak ditemukan.",
        })
    items = db.execute(text("""
        SELECT product_id, code, name, unit, quantity, unit_price, subtotal
        FROM sale_items WHERE sale_id = :id ORDER BY id
    """), {"id": sale_id})
    reversal = db.execute(text("SELECT kind, reason, occurred_at FROM reversals WHERE sale_id=:id"),
                          {"id": sale_id}).mappings().first()
    partials = db.execute(text("""
        SELECT product_id, quantity, amount, cash, reason, occurred_at FROM partial_returns
        WHERE sale_id=:id ORDER BY occurred_at,request_id
    """), {"id": sale_id}).mappings().all()
    return {**header, **({"partials": [dict(r) for r in partials]} if partials else {}), **({"reversal": dict(reversal)} if reversal else {}), "items": [dict(row) for row in items.mappings()]}


def register(db, key, sale, role="owner"):
    request_id, created = claim_request(db, key, "sale", sale, role)
    if not created:
        return db.execute(text("SELECT id FROM sales WHERE request_id = :id"),
                          {"id": request_id}).scalar_one(), False

    # Use the same lock order as receiving. Read the balance after any competing writer.
    rows = db.execute(text("""
        SELECT p.id, p.code, p.name, p.unit, p.sale_price, p.wholesale_min, p.wholesale_price, b.quantity, b.average_cost
        FROM products p JOIN stock_balances b ON b.product_id = p.id
        WHERE p.id = ANY(:ids) ORDER BY p.id FOR UPDATE OF b FOR SHARE OF p
    """), {"ids": [line.product_id for line in sale.items]})
    products = {row.id: row for row in rows}
    total = 0
    for line in sale.items:
        product = products.get(line.product_id)
        if product is None:
            raise Rejected(404, "PRODUCT_NOT_FOUND", "Barang tidak ditemukan.", product_id=line.product_id)
        price = (product.wholesale_price if product.wholesale_min and line.quantity >= product.wholesale_min
                 else product.sale_price)
        if price != line.expected_price:
            raise Rejected(409, "PRICE_CHANGED", f"Harga {product.name} berubah. Periksa harga baru.",
                           product_id=product.id, sale_price=price)
        if product.quantity < line.quantity:
            raise Rejected(409, "INSUFFICIENT_STOCK", f"Stok {product.name} tersisa {product.quantity}.",
                           product_id=product.id, available=product.quantity)
        total += price * line.quantity
    transfer = sale.transfer or 0
    if total > MAX_RUPIAH or transfer > min(sale.paid, total):
        raise Rejected(422, "INVALID_PAYMENT", "Periksa total dan nominal transfer.")
    if sale.customer and sale.paid >= total:
        raise Rejected(422, "NO_BALANCE", "Tidak ada sisa untuk dicatat sebagai bon.")
    if not sale.customer and sale.paid < total:
        raise Rejected(422, "INSUFFICIENT_PAYMENT", "Uang tunai kurang.",
                       field="paid", shortfall=total - sale.paid)

    sale_id, time = db.execute(text("""
        INSERT INTO sales (number, total, paid, request_id, transfer, customer)
        VALUES (:number, :total, :paid, :request, :transfer, :customer) RETURNING id, occurred_at
    """), dict(number=f"PJ-{request_id:06d}", total=total, paid=sale.paid, request=request_id,
               transfer=transfer, customer=sale.customer.strip() if sale.customer else None)).one()
    for line in sale.items:
        product = products[line.product_id]
        item_id = db.scalar(text("""
            INSERT INTO sale_items (sale_id, product_id, code, name, unit, quantity, unit_price, unit_cost)
            VALUES (:sale, :product, :code, :name, :unit, :quantity, :price, :cost) RETURNING id
        """), dict(sale=sale_id, product=product.id, code=product.code, name=product.name,
                   unit=product.unit, quantity=line.quantity, price=line.expected_price,
                   cost=product.average_cost))
        allocate(db, item_id, product, line.quantity, time)
        db.execute(text("""
            UPDATE stock_balances SET quantity = quantity - :quantity WHERE product_id = :product
        """), dict(product=product.id, quantity=line.quantity))
        db.execute(text("""
            INSERT INTO stock_movements (product_id, sale_item_id, delta, occurred_at)
            VALUES (:product, :item, :delta, :time)
        """), dict(product=product.id, item=item_id, delta=-line.quantity, time=time))
    return sale_id, True


@router.post("/sales", status_code=201, responses={200: {"description": "Original receipt"}})
def checkout(sale: Sale, response: Response, role: str = Depends(authorize),
             idempotency_key: str = Header(min_length=1, max_length=128, pattern=r"^\S+$")):
    if sale.customer and role != "owner":
        return JSONResponse(status_code=403, content={"message": "Bon hanya dapat dibuat pemilik."})
    try:
        with catalog_connection() as db:
            sale_id, created = register(db, idempotency_key, sale, role)
            response.status_code = 201 if created else 200
            return receipt(db, sale_id)
    except Rejected as exc:
        return JSONResponse(status_code=exc.status, content={
            "code": exc.code, "message": exc.message, **exc.details,
        })
    except SQLAlchemyError:
        return unavailable()


@router.get("/sales/latest")
def latest_sale(role: str = Depends(authorize)):
    """Only the caller's latest sale. Include refunds and never create a payment."""
    try:
        with catalog_connection() as db:
            db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            latest = db.scalar(text("""
                SELECT s.id FROM sales s JOIN requests r ON r.id=s.request_id
                WHERE r.staff_role=:role ORDER BY s.occurred_at DESC,s.id DESC LIMIT 1
            """), {"role": role})
            return receipt(db, latest) if latest is not None else None
    except SQLAlchemyError:
        return unavailable()


@router.get("/sales/{sale_id}")
def get_sale(sale_id: int):
    try:
        with catalog_connection() as db:
            return receipt(db, sale_id)
    except SQLAlchemyError:
        return unavailable()
