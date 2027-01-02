"""Review one physical count, then register it and its product atomically."""
from datetime import date
import json
import re
from http.client import HTTPSConnection, HTTPException

from fastapi import APIRouter, Path
from pydantic import Field, model_validator
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError, IntegrityError

from app.catalog import catalog_connection, unavailable
from app.opening import INSERT, invalid
from app.products import ProductCreate, BARCODE, barcode_conflict
from app.transactions import MAX_QUANTITY, MAX_RUPIAH, owner_event

router = APIRouter(tags=["Products"])
PHOTO = r"^https://images\.openfoodfacts\.org/images/products/[A-Za-z0-9_/-]+[.0-9A-Za-z_-]*\.jpg$"


@router.get("/scan/lookup/{code}")
def lookup(code: str = Path(pattern=r"^(?:[0-9]{8}|[0-9]{12,14})$")):
    # Fixed host and fields. No redirects, credentials, shop name or receipt data.
    conn = HTTPSConnection("world.openfoodfacts.org", timeout=4)
    try:
        fields = "code,product_name_id,product_name,brands,categories,image_front_small_url"
        conn.request("GET", f"/api/v2/product/{code}.json?fields={fields}", headers={
            "User-Agent": "Lismatrix/1.0 (https://github.com/ZckFdy/warung-intelligence)",
        })
        res = conn.getresponse()
        if res.status == 404:
            return {}
        if res.status != 200:
            return invalid("Pencarian online belum tersedia.", 503)
        data = json.loads(res.read(131072))
        p = data.get("product") or {}
        if str(p.get("code")) != code:
            return {}

        def value(key):
            v = p.get(key)
            return v.strip()[:150] if isinstance(v, str) else ""

        image = value("image_front_small_url")
        return dict(name=value("product_name_id") or value("product_name"), brand=value("brands"),
                    category=value("categories").split(",")[-1].strip(),
                    photo_url=image if re.fullmatch(PHOTO, image) else None)
    except (OSError, HTTPException, ValueError, AttributeError):
        return invalid("Pencarian gagal. Isi manual.", 503)
    finally:
        conn.close()


class Registration(ProductCreate):
    wholesale_min: int = Field(default=0, ge=0, le=0)
    wholesale_price: int = Field(default=0, ge=0, le=0)
    barcode: str = Field(pattern=BARCODE)
    pack_barcode: str | None = Field(None, pattern=BARCODE)
    case_barcode: str | None = Field(None, pattern=BARCODE)
    brand: str | None = Field(None, max_length=150, pattern=r"^[^\x00]+$")
    photo_url: str | None = Field(None, max_length=250, pattern=PHOTO)
    shelf: int = Field(ge=0, le=MAX_QUANTITY)
    warehouse: int = Field(ge=0, le=MAX_QUANTITY)
    cost: int = Field(gt=0, le=MAX_RUPIAH)
    expires_on: str | None = Field(None, pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    existing_id: int | None = Field(None, gt=0)

    @model_validator(mode="after")
    def check_count(self):
        if self.expires_on:
            date.fromisoformat(self.expires_on)
        qty = self.shelf + self.warehouse
        if not 0 < qty <= MAX_QUANTITY or self.cost * qty > MAX_RUPIAH or self.sale_price > MAX_RUPIAH:
            raise ValueError("Invalid count or value")
        if self.pack_barcode and (self.pack_size < 2 or self.unit.lower() == "pak"):
            raise ValueError("Invalid pack")
        if self.case_barcode and (self.case_size < 2 or self.unit.lower() == "dus"):
            raise ValueError("Invalid case")
        return self


@router.post("/scan", status_code=201)
def register(item: Registration):
    try:
        with catalog_connection() as db:
            today = db.scalar(text("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date"))
            if item.expires_on and item.expires_on <= today.isoformat():
                return invalid("Pisahkan barang kedaluwarsa.")
            args = item.model_dump()
            if item.existing_id is None:
                pid = db.scalar(text("""
                    INSERT INTO products(code,barcode,name,category,unit,sale_price,minimum_stock,
                        pack_size,case_size,pack_barcode,case_barcode,brand,photo_url)
                    VALUES (:code,:barcode,:name,:category,:unit,:sale_price,:minimum_stock,
                        :pack_size,:case_size,:pack_barcode,:case_barcode,:brand,:photo_url)
                    ON CONFLICT (code) DO NOTHING RETURNING id
                """), args)
                if pid is None:
                    return invalid("Kode sudah terdaftar. Periksa katalog.", 409)
                db.execute(text("INSERT INTO stock_balances(product_id) VALUES (:id)"), {"id": pid})
                owner_event(db, "product", item.code)
            else:
                pid = item.existing_id
                current = db.execute(text("""
                    SELECT p.code,p.barcode,p.pack_barcode,p.case_barcode,p.pack_size,p.case_size,
                           p.unit,p.sale_price,b.quantity,b.average_cost
                    FROM products p JOIN stock_balances b ON b.product_id=p.id
                    WHERE p.id=:id FOR UPDATE OF b FOR SHARE OF p
                """), {"id": pid}).mappings().first()
                if not current or any(current[k] != args[k] for k in current if k in args):
                    return invalid("Katalog berubah. Pindai ulang.", 409)
                if current["quantity"] or current["average_cost"] or db.scalar(text("""
                    SELECT EXISTS(SELECT FROM stock_movements WHERE product_id=:id
                                  UNION ALL SELECT FROM stock_lots WHERE product_id=:id)
                """), {"id": pid}):
                    return invalid("Sudah ada riwayat. Gunakan Barang masuk atau opname.", 409)
            owner_event(db, "opening", 1)
            db.execute(INSERT, {"rows": json.dumps([dict(product_id=pid, shelf=item.shelf,
                       warehouse=item.warehouse, cost=item.cost, expires_on=item.expires_on)])})
            return dict(id=pid, code=item.code, quantity=item.shelf + item.warehouse)
    except IntegrityError as exc:
        return barcode_conflict(exc) or invalid("Data bertabrakan. Periksa katalog.", 409)
    except SQLAlchemyError:
        return unavailable()
