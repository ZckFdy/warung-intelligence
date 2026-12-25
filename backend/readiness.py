"""Read-only local checks. Print counts and discrepancies, never individual records."""
from datetime import timedelta
import json

from sqlalchemy import text

from app.finance import build_report
from app.products import database
from app.profit import products
from practice import NAME, url


def inspect_store(db, practice):
    db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
    db.execute(text("SET LOCAL TIME ZONE 'Asia/Jakarta'"))
    if db.scalar(text("SELECT practice FROM store_mode WHERE singleton")) != practice:
        raise ValueError("Unexpected database mode")
    counts = dict(db.execute(text("""
        SELECT (SELECT count(*) FROM products) products, (SELECT count(*) FROM sales) sales,
               (SELECT count(*) FROM purchases) purchases, (SELECT count(*) FROM opening_stock) openings
    """)).mappings().one())
    checks = dict(db.execute(text("""
        SELECT
        (SELECT count(*) FROM products p LEFT JOIN stock_balances b ON b.product_id=p.id
         LEFT JOIN (SELECT product_id,sum(delta) net FROM stock_movements GROUP BY 1) m ON m.product_id=p.id
         LEFT JOIN (SELECT product_id,sum(shelf+warehouse) held FROM stock_lots GROUP BY 1) l ON l.product_id=p.id
         WHERE b.quantity IS NULL OR b.quantity<0 OR b.quantity<>coalesce(net,0)
               OR b.quantity<>coalesce(held,0)) stock,
        (SELECT count(*) FROM sales s LEFT JOIN
         (SELECT sale_id,sum(subtotal) amount FROM sale_items GROUP BY 1) i ON s.id=i.sale_id
         WHERE s.total IS DISTINCT FROM i.amount) receipts,
        (SELECT count(*) FROM purchases p LEFT JOIN
         (SELECT purchase_id,sum(subtotal) amount FROM purchase_items GROUP BY 1) i ON p.id=i.purchase_id
         WHERE p.total IS DISTINCT FROM i.amount) purchases,
        (SELECT count(*) FROM sale_items i LEFT JOIN
         (SELECT sale_id,product_id,sum(quantity) qty,sum(amount) amount,sum(cogs) cost
          FROM partial_returns GROUP BY 1,2) t ON i.sale_id=t.sale_id AND i.product_id=t.product_id
         WHERE t.qty>i.quantity OR t.amount>i.subtotal OR t.cost>i.cogs OR
              (t.qty IS NOT NULL AND EXISTS (SELECT FROM reversals WHERE sale_id=i.sale_id))) returns,
        (SELECT count(*) FROM (VALUES ('helper'),('owner')) AS required(role)
         WHERE NOT EXISTS (SELECT FROM staff WHERE role=required.role)) missing_roles,
        (SELECT count(*) FROM pg_roles WHERE rolname=current_user AND
         (rolsuper OR rolcreatedb OR rolcreaterole OR has_schema_privilege('public','CREATE')
          OR has_table_privilege('products','DELETE') OR has_table_privilege('sales','UPDATE'))) elevated_role
    """)).mappings().one())
    today = db.scalar(text("SELECT current_date"))
    items = products(db, today - timedelta(days=29), today)
    totals = dict(revenue=0, cogs=0, gross_profit=0)
    for day in range(30):
        report = build_report(db, today-timedelta(days=day))
        for key in totals:
            totals[key] += report[key]
    for key, value in totals.items():
        field = "profit" if key == "gross_profit" else key
        checks[key] = value - sum(i[field] for i in items)
    return dict(counts=counts, differences=checks, passed=not any(checks.values()))


def run():
    main = url(".env", "DATABASE_URL")
    results = {}
    for mode, source in (("main", main), ("practice", main.set(database=NAME))):
        with database(source.render_as_string(hide_password=False)).begin() as db:
            results[mode] = inspect_store(db, mode == "practice")
    print(json.dumps(results, indent=2))
    return all(r["passed"] for r in results.values())


if __name__ == "__main__":
    raise SystemExit(0 if run() else 1)
