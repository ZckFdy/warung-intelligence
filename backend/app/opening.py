"""One opening lot per previously unused SKU, at a verified base-unit cost."""
from datetime import date, datetime
import json

from fastapi.responses import JSONResponse
from app.transactions import owner_event
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.catalog import catalog_connection, unavailable
from app.transactions import MAX_QUANTITY, MAX_RUPIAH

HEADERS = ["Kode", "Rak", "Gudang", "Modal per satuan (Rp)", "Kedaluwarsa (tgl)"]


def invalid(message, status=422):
    return JSONResponse(status_code=status, content={"message": message})


def read_opening(sheet):
    result = {}
    for n, row in enumerate(sheet.iter_rows(min_row=6), 6):
        if n > 5006:
            return invalid("Maksimal 5.000 baris stok awal.")
        values = [c.value for c in row]
        if n == 6:
            if values[1:6] != HEADERS:
                return invalid("Gunakan judul kolom Stok awal dari template.")
            continue
        if not any(v is not None for v in values):
            continue
        if values[0] is not None or any(v is not None for v in values[6:]) or any(c.data_type in ("e", "f") for c in row):
            return invalid(f"Baris {n}. Isi hanya B sampai F tanpa rumus.")
        code, shelf, warehouse, cost, expiry = (values + [None]*5)[1:6]
        if not isinstance(code, str) or not code.strip() or code.strip().upper() in result:
            return invalid(f"Baris {n}. Kode wajib teks dan unik.")
        if any(type(x) is not int or x < 0 for x in (shelf, warehouse)) or not 0 < shelf + warehouse <= MAX_QUANTITY:
            return invalid(f"Baris {n}. Isi rak dan gudang dengan bilangan bulat mulai nol. Total harus positif.")
        if type(cost) is not int or not 0 < cost <= MAX_RUPIAH:
            return invalid(f"Baris {n}. Modal per satuan harus rupiah bulat positif.")
        if isinstance(expiry, datetime):
            expiry = expiry.date()
        if expiry is not None and not isinstance(expiry, date):
            return invalid(f"Baris {n}. Gunakan tanggal Excel atau kosongkan kedaluwarsa.")
        code = code.strip().upper()
        result[code] = dict(code=code, row=n, shelf=shelf, warehouse=warehouse, cost=cost,
                            expires_on=expiry, amount=(shelf + warehouse)*cost)
    if not result or sum(r["amount"] for r in result.values()) > MAX_RUPIAH:
        return invalid("Stok awal kosong atau total modal terlalu besar.")
    return result


INSERT = text("""
    WITH added AS (
        INSERT INTO opening_stock(product_id,shelf,warehouse,cost,expires_on)
        SELECT * FROM json_to_recordset(CAST(:rows AS json))
          AS x(product_id bigint,shelf integer,warehouse integer,cost bigint,expires_on date)
        RETURNING *
    ), balances AS (
        UPDATE stock_balances b SET quantity=a.quantity, average_cost=a.cost
        FROM added a WHERE b.product_id=a.product_id
    ), lots AS (
        INSERT INTO stock_lots(product_id,received_at,shelf,warehouse,expires_on)
        SELECT product_id, CASE WHEN shelf>0 THEN 'shelf' ELSE 'warehouse' END, shelf,warehouse,expires_on
        FROM added
    )
    INSERT INTO stock_movements(product_id,opening_id,delta,occurred_at)
    SELECT product_id,product_id,quantity,occurred_at FROM added
""")


def apply_opening(rows, save):
    try:
        with catalog_connection() as db:
            today = db.scalar(text("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date"))
            # Use checkout's lock order, then check history in a fresh statement.
            query = """
                SELECT p.id, p.code, p.name, p.unit, p.sale_price, b.quantity, b.average_cost
                FROM products p JOIN stock_balances b ON b.product_id=p.id
                WHERE p.code = ANY(:codes) ORDER BY p.id
            """
            if save:
                query += " FOR UPDATE OF b FOR SHARE OF p"
            products = {r.code: r for r in db.execute(text(query), {"codes": list(rows)})}
            used = set(db.scalars(text("""
                SELECT product_id FROM stock_movements WHERE product_id=ANY(:ids)
                UNION SELECT product_id FROM stock_lots WHERE product_id=ANY(:ids)
            """), {"ids": [p.id for p in products.values()]}))
            for code, line in rows.items():
                p = products.get(code)
                prefix = f"Baris {line['row']} ({code}). "
                if not p:
                    return invalid(prefix + "Tambahkan produk ke katalog terlebih dahulu.")
                if p.id in used or p.quantity or p.average_cost:
                    return invalid(prefix + "Produk sudah punya stok atau riwayat.", 409)
                if line["expires_on"] and line["expires_on"] <= today:
                    return invalid(prefix + "Pisahkan barang kedaluwarsa.")
                line.update(product_id=p.id, name=p.name, unit=p.unit, sale_price=p.sale_price)
            lines = list(rows.values())
            if save:
                owner_event(db, "opening", len(lines))
                db.execute(INSERT, {"rows": json.dumps(lines, default=str)})
            return dict(count=len(lines), sample=lines, saved=save,
                        amount=sum(r["amount"] for r in lines),
                        warnings=sum(r["cost"] >= r["sale_price"] for r in lines))
    except IntegrityError:
        return invalid("Stok sudah berubah. Periksa ulang.", 409)
    except SQLAlchemyError:
        return unavailable()
