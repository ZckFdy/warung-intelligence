import os
from functools import lru_cache

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from app.transactions import owner_event
from sqlalchemy import create_engine, make_url, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.pool import NullPool

router = APIRouter(tags=["Products"])


BARCODE = r"^[A-Za-z0-9._/-]{1,64}$"


def barcode_conflict(exc):
    if getattr(getattr(exc.orig, "diag", None), "constraint_name", None) in ("product_barcode_unique", "scan_codes_pkey"):
        return JSONResponse(status_code=409, content={
            "code": "DUPLICATE_BARCODE", "field": "barcode", "message": "Barcode sudah digunakan.",
        })


class ProductCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)

    code: str = Field(min_length=1)
    name: str = Field(min_length=1)
    barcode: str | None = Field(None, pattern=BARCODE)
    category: str | None = None
    unit: str = Field(min_length=1)
    sale_price: int = Field(gt=0, le=2**63 - 1)
    wholesale_min: int = Field(default=0, ge=0, le=2**31 - 1)
    wholesale_price: int = Field(default=0, ge=0, le=2**53 - 1)

    @model_validator(mode="after")
    def validate_wholesale(self):
        if self.wholesale_min or self.wholesale_price:
            if self.wholesale_min < 2 or not 0 < self.wholesale_price < self.sale_price:
                raise ValueError("Invalid wholesale tier")
        return self

    pack_size: int = Field(default=0, ge=0, le=2**31 - 1)
    case_size: int = Field(default=0, ge=0, le=2**31 - 1)

    @field_validator("pack_size", "case_size")
    @classmethod
    def valid_size(cls, value):
        if value == 1:
            raise ValueError("Package must contain at least two base units")
        return value

    minimum_stock: int = Field(default=0, ge=0, le=2**31 - 1)

    @field_validator("code")
    @classmethod
    def normalize_code(cls, code: str) -> str:
        return code.upper()

    @field_validator("code", "name", "unit", "category")
    @classmethod
    def reject_null_bytes(cls, value: str | None) -> str | None:
        if value and "\x00" in value:
            raise ValueError("Karakter NUL tidak diizinkan.")
        return value


class ProductCreated(ProductCreate):
    id: int
    quantity: int
    average_cost: int


@lru_cache(maxsize=1)
def database(url: str):
    return create_engine(
        make_url(url).set(drivername="postgresql+psycopg"),
        connect_args={"connect_timeout": 3}, poolclass=NullPool,
    )


@router.post("/products", status_code=201, response_model=ProductCreated)
def create_product(product: ProductCreate):
    url = os.getenv("DATABASE_URL")
    if url:
        try:
            with database(url).begin() as connection:
                # The unique index also covers simultaneous registrations.
                product_id = connection.scalar(text("""
                    INSERT INTO products (code, barcode, name, category, unit, sale_price, minimum_stock, pack_size, case_size, wholesale_min, wholesale_price)
                    VALUES (:code, :barcode, :name, :category, :unit, :sale_price, :minimum_stock, :pack_size, :case_size, :wholesale_min, :wholesale_price)
                    ON CONFLICT (code) DO NOTHING RETURNING id
                """), product.model_dump())
                if product_id is None:
                    return JSONResponse(status_code=409, content={
                        "code": "DUPLICATE_PRODUCT_CODE", "field": "code",
                        "message": "Kode produk sudah digunakan.",
                    })
                balance = connection.execute(text("""
                    INSERT INTO stock_balances (product_id) VALUES (:id)
                    RETURNING quantity, average_cost
                """), {"id": product_id}).one()
                owner_event(connection, "product", product.code)
                return ProductCreated(
                    **product.model_dump(), id=product_id,
                    quantity=balance.quantity, average_cost=int(balance.average_cost),
                )
        except IntegrityError as exc:
            conflict = barcode_conflict(exc)
            if conflict:
                return conflict
        except SQLAlchemyError:
            # Leaving the transaction on an exception rolls back both writes.
            pass
    return JSONResponse(status_code=503, content={
        "code": "PRODUCT_WRITE_FAILED",
        "message": "Produk tidak dapat disimpan. Periksa koneksi database.",
    })
