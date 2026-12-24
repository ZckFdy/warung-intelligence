"""Owner-only XLSX preview and atomic, insert-only catalog import."""
from io import BytesIO
from zipfile import ZipFile

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from openpyxl import load_workbook
from pydantic import ValidationError
from app.transactions import owner_event
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from app.opening import apply_opening, read_opening
from app.catalog import catalog_connection, unavailable
from app.products import ProductCreate
from app.transactions import MAX_RUPIAH

router = APIRouter()
HEADERS = ["Kode", "Nama produk", "Satuan", "Harga jual (Rp)", "Barcode", "Kategori",
           "Stok minimum", "Isi pak", "Isi dus", "Min. grosir", "Harga grosir (Rp)"]
FIELDS = ["code", "name", "unit", "sale_price", "barcode", "category", "minimum_stock",
          "pack_size", "case_size", "wholesale_min", "wholesale_price"]
SIZE = 4 * 1024 * 1024


def invalid(message, status=422):
    return JSONResponse(status_code=status, content={"message": message})


def parse(data, opening=False):
    stream = BytesIO(data)
    with ZipFile(stream) as archive:
        files = archive.infolist()
        if len(files) > 150 or sum(f.file_size for f in files) > 20 * 1024 * 1024:
            return invalid("Berkas Excel terlalu besar.")
    book = load_workbook(stream, read_only=True, data_only=False, keep_links=False)
    try:
        sheet = book["Stok awal" if opening else "Produk"]
        sheet.reset_dimensions()
        if opening:
            return read_opening(sheet)
        products = []
        codes, bars = set(), set()
        for n, row in enumerate(sheet.iter_rows(min_row=6), 6):
            if n > 5006:
                return invalid("Maksimal 5.000 baris sampai baris 5006.")
            cells = [c.value for c in row]
            if any(c.data_type in ("f", "e") for c in row):
                return invalid(f"Baris {n} harus berisi nilai tanpa rumus atau galat.")
            if n == 6:
                if cells[1:12] != HEADERS:
                    return invalid("Judul kolom baris 6 harus sesuai template.")
                continue
            if not any(v is not None for v in cells):
                continue
            if cells[0] is not None or any(v is not None for v in cells[12:]):
                return invalid(f"Baris {n} hanya boleh diisi pada kolom B sampai L.")
            values = {k: v for k, v in zip(FIELDS, cells[1:]) if v is not None}
            try:
                product = ProductCreate.model_validate(values)
            except ValidationError as exc:
                loc = exc.errors()[0]["loc"]
                field = HEADERS[FIELDS.index(loc[0])] if loc else "aturan grosir"
                return invalid(f"Baris {n}. Periksa {field}. Kode dan barcode harus berupa teks.")
            if product.sale_price > MAX_RUPIAH:
                return invalid(f"Baris {n}. Harga jual terlalu besar.")
            if product.code in codes or (product.barcode and product.barcode in bars):
                return invalid(f"Baris {n}. Kode atau barcode duplikat di Excel.")
            codes.add(product.code)
            if product.barcode:
                bars.add(product.barcode)
            products.append((n, product.model_dump()))
        return products or invalid("Isi tab Produk mulai baris 7.")
    finally:
        book.close()


def import_rows(data, save, opening=False):
    try:
        rows = parse(data, opening)
    except Exception:
        return invalid("Gunakan template .xlsx yang sesuai dengan jenis impor.")
    if isinstance(rows, JSONResponse):
        return rows
    if opening:
        return apply_opening(rows, save)
    products = [p for _, p in rows]
    try:
        with catalog_connection() as db:
            existing = db.execute(text("""
                SELECT code, barcode FROM products WHERE code = ANY(:codes) OR barcode = ANY(:bars)
            """), dict(codes=[p["code"] for p in products], bars=[p["barcode"] for p in products if p["barcode"]])).all()
            codes = {r.code for r in existing}
            bars = {r.barcode for r in existing if r.barcode}
            for n, row in rows:
                if row["code"] in codes or row["barcode"] in bars:
                    return invalid(f"Baris {n}. Kode atau barcode sudah ada di katalog.", 409)
            if save:
                owner_event(db, "catalog", len(products))
                db.execute(text("""
                    WITH added AS (
                        INSERT INTO products(code,name,unit,sale_price,barcode,category,minimum_stock,
                                             pack_size,case_size,wholesale_min,wholesale_price)
                        VALUES (:code,:name,:unit,:sale_price,:barcode,:category,:minimum_stock,
                                :pack_size,:case_size,:wholesale_min,:wholesale_price)
                        RETURNING id
                    ) INSERT INTO stock_balances(product_id) SELECT id FROM added
                """), products)
    except IntegrityError:
        return invalid("Data bentrok dengan katalog. Periksa kode dan barcode.", 409)
    except SQLAlchemyError:
        return unavailable()
    return dict(count=len(products), sample=products[:5], saved=save)


@router.post("/catalog/import")
async def upload(request: Request, save: bool = False, opening: bool = False):
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > SIZE:
            return invalid("Ukuran maksimal 4 MB.", 413)
        body.extend(chunk)
    return await run_in_threadpool(import_rows, body, save, opening)
