import os
from contextlib import contextmanager
from typing import Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator
from app.transactions import owner_event
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.products import BARCODE, barcode_conflict, database
from app.transactions import MAX_RUPIAH

router = APIRouter()


class SupplierCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)
    name: str = Field(min_length=1, pattern=r"^[^\x00]+$")
    note: str | None = Field(default=None, pattern=r"^[^\x00]*$")


@contextmanager
def catalog_connection():
    url = os.getenv("DATABASE_URL")
    if not url:
        raise SQLAlchemyError("Missing database configuration")
    with database(url).begin() as connection:
        yield connection


def unavailable():
    return JSONResponse(status_code=503, content={
        "code": "CATALOG_UNAVAILABLE",
        "message": "Katalog tidak tersedia. Periksa koneksi database.",
    })


class ProductUpdate(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    sale_price: int | None = Field(default=None, gt=0, le=MAX_RUPIAH)
    minimum_stock: int | None = Field(default=None, ge=0, le=2**31 - 1)

    barcode: str | None = Field(None, pattern=BARCODE)
    pack_barcode: str | None = Field(None, pattern=BARCODE)
    case_barcode: str | None = Field(None, pattern=BARCODE)
    wholesale_min: int | None = Field(None, ge=0, le=2**31 - 1)
    wholesale_price: int | None = Field(None, ge=0, le=MAX_RUPIAH)
    pack_size: int | None = Field(default=None, ge=0, le=2**31 - 1)
    case_size: int | None = Field(default=None, ge=0, le=2**31 - 1)

    @model_validator(mode="after")
    def require_values(self):
        if 1 in (self.pack_size, self.case_size):
            raise ValueError("Invalid package size")
        if not self.model_fields_set or None in self.model_dump(exclude_unset=True, exclude={"barcode", "pack_barcode", "case_barcode"}).values():
            raise ValueError("Provide a price or stock threshold")
        return self


@router.patch("/products/{product_id}", tags=["Products"])
def update_product(product_id: int, change: ProductUpdate):
    try:
        with catalog_connection() as db:
            row = db.execute(text("""
                UPDATE products SET barcode = CASE WHEN :set_barcode THEN :barcode ELSE barcode END,
                                    pack_barcode = CASE WHEN :set_pack THEN :pack_barcode ELSE pack_barcode END,
                                    case_barcode = CASE WHEN :set_case THEN :case_barcode ELSE case_barcode END,
                                    wholesale_min = coalesce(:wholesale_min, wholesale_min),
                                    wholesale_price = coalesce(:wholesale_price, wholesale_price),
                                    sale_price = coalesce(:sale_price, sale_price),
                                    minimum_stock = coalesce(:minimum_stock, minimum_stock),
                                    pack_size = coalesce(:pack_size, pack_size),
                                    case_size = coalesce(:case_size, case_size)
                WHERE id = :id RETURNING id, name, barcode, sale_price, wholesale_min, wholesale_price, minimum_stock, pack_size, case_size
            """), {"id": product_id, "set_barcode": "barcode" in change.model_fields_set,
                  "set_pack": "pack_barcode" in change.model_fields_set,
                  "set_case": "case_barcode" in change.model_fields_set, **change.model_dump()}).mappings().first()
            if row is None:
                return JSONResponse(status_code=404, content={
                    "code": "PRODUCT_NOT_FOUND", "message": "Barang tidak ditemukan.",
                })
            owner_event(db, "edit", row["name"])
            return dict(row)
    except IntegrityError as exc:
        if getattr(exc.orig.diag, "constraint_name", None) == "wholesale_valid":
            return JSONResponse(status_code=422, content={"message": "Periksa jumlah dan harga grosir."})
        if getattr(exc.orig.diag, "constraint_name", None) == "scan_sizes":
            return JSONResponse(status_code=422, content={"message": "Isi kemasan minimal 2 atau hapus barcode kemasan."})
        return barcode_conflict(exc) or unavailable()
    except SQLAlchemyError:
        return unavailable()


@router.post("/suppliers", tags=["Suppliers"], status_code=201)
def create_supplier(supplier: SupplierCreate):
    try:
        with catalog_connection() as db:
            owner_event(db, "supplier", supplier.name)
            return dict(db.execute(text("""
                INSERT INTO suppliers (name, note) VALUES (:name, :note)
                RETURNING id, name, note
            """), supplier.model_dump()).mappings().one())
    except SQLAlchemyError:
        return unavailable()


def listing(query, params, page, limit, *, rank_code=False, pool=None):
    # Only internal SQL templates are interpolated. User input stays in bind parameters.
    try:
        with (pool.begin() if pool is not None else catalog_connection()) as db:
            total = db.scalar(text(f"SELECT count(*) FROM ({query}) AS matches"), params)
            order = "id DESC"
            if rank_code and params["q"]:
                order = "(lower(code) = lower(:q)) DESC, id DESC"
            rows = db.execute(text(f"{query} ORDER BY {order} LIMIT :limit OFFSET :offset"),
                              {**params, "limit": limit, "offset": (page - 1) * limit})
            return {"items": [dict(row) for row in rows.mappings()], "total": total,
                    "page": page, "limit": limit}
    except SQLAlchemyError:
        return unavailable()


@router.get("/products", tags=["Products"])
def products(request: Request, q: str = Query("", pattern=r"^[^\x00]*$"),
             barcode: str | None = Query(None, pattern=BARCODE),
             expiry: Literal["expired", "soon"] | None = None,
             ids: list[int] | None = Query(None, max_length=100),
             status: Literal["habis", "menipis", "aman"] | None = None,
             page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100)):
    query = """
        SELECT * FROM (
            SELECT p.id, p.code, p.barcode, p.pack_barcode, p.case_barcode, p.brand, p.photo_url, p.name, p.category, p.unit, p.sale_price,
                   p.wholesale_min, p.wholesale_price, p.minimum_stock, p.pack_size, p.case_size, b.quantity,
                   coalesce(l.warehouse, 0) AS warehouse, coalesce(l.available, 0) AS available,
                   coalesce(l.expired, 0) AS expired, coalesce(l.soon, 0) AS soon,
                   CASE WHEN b.quantity = 0 THEN 'habis'
                        WHEN b.quantity <= p.minimum_stock THEN 'menipis'
                        ELSE 'aman' END AS status
            FROM products p JOIN stock_balances b ON b.product_id = p.id
            LEFT JOIN LATERAL (
                SELECT sum(warehouse) AS warehouse,
                       sum(shelf) FILTER (WHERE expires_on IS NULL OR expires_on > today) AS available,
                       sum(shelf + warehouse) FILTER (WHERE expires_on <= today) AS expired,
                       sum(shelf + warehouse) FILTER (WHERE expires_on BETWEEN today + 1 AND today + 30) AS soon
                FROM stock_lots CROSS JOIN (SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today) d
                WHERE product_id=p.id AND (shelf > 0 OR warehouse > 0)
            ) l ON true
            WHERE (strpos(lower(p.name), lower(:q)) > 0
               OR strpos(lower(p.code), lower(:q)) > 0 OR :q IN (p.barcode, p.pack_barcode, p.case_barcode))
        ) AS catalog
        WHERE true
    """
    params = {"q": q.strip()}
    if status:
        query += " AND status = :status"
        params["status"] = status
    if barcode is not None:
        query += " AND :barcode IN (barcode, pack_barcode, case_barcode)"
        params["barcode"] = barcode
    if expiry:
        query += " AND expired > 0" if expiry == "expired" else " AND soon > 0"
    if ids:
        query += " AND id = ANY(CAST(:ids AS bigint[]))"
        params["ids"] = ids
    return listing(query, params, page, limit, rank_code=True, pool=getattr(request.state, "read_pool", None))


@router.get("/suppliers", tags=["Suppliers"])
def suppliers(q: str = Query("", pattern=r"^[^\x00]*$"),
              page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100)):
    return listing("""
        SELECT id, name, note FROM suppliers
        WHERE strpos(lower(name), lower(:q)) > 0
    """, {"q": q.strip()}, page, limit)
