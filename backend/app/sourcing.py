"""Compare historical supplier prices without changing receipts or stock."""
from fractions import Fraction

from sqlalchemy import text

from app.transactions import MAX_QUANTITY, MAX_RUPIAH


def recent_prices(db):
    rows = db.execute(text("""
        WITH ranked AS (
            SELECT i.product_id, p.supplier_id, p.supplier_name, p.occurred_at, p.id,
                   i.unit, i.factor, i.unit_cost,
                   row_number() OVER (PARTITION BY i.product_id, p.supplier_id
                                      ORDER BY p.occurred_at DESC, p.id DESC) AS position
            FROM purchase_items i JOIN purchases p ON p.id=i.purchase_id
        )
        SELECT * FROM ranked WHERE position <= 5 ORDER BY occurred_at DESC, id DESC
    """))
    prices = {}
    for r in rows:
        prices.setdefault(r.product_id, {}).setdefault(r.supplier_id, []).append(r)
    return prices


def compare_prices(item, suppliers):
    offers = item["offers"] = []
    item["saving"] = 0
    baseline = item["cost"]
    rates = {}
    for sid, rows in suppliers.items():
        r = rows[0]
        packs = (item["need"] + r.factor - 1) // r.factor
        cost = packs * r.unit_cost
        valid = (r.unit_cost > 0 and cost <= MAX_RUPIAH and
                 packs * r.factor + item["expired"] + item["usable"] <= MAX_QUANTITY)
        history = []
        for receipt in rows:
            rate = Fraction(receipt.unit_cost, receipt.factor)
            history.append(dict(day=receipt.occurred_at.date(), rate=float(rate)))
        if r.unit_cost:
            rates[sid] = Fraction(r.unit_cost, r.factor)
        change = None
        if sid in rates and len(rows) > 1 and rows[1].unit_cost:
            previous = Fraction(rows[1].unit_cost, rows[1].factor)
            change = round(float((rates[sid] / previous - 1) * 100), 2)
        offers.append(dict(id=sid, name=r.supplier_name, price=r.unit_cost, factor=r.factor,
                           pack_unit=r.unit, packs=packs, cost=cost if valid else None,
                           history=history, change=change))
    lowest = min(rates.values(), default=None)
    for offer in offers:
        offer["lowest"] = lowest is not None and rates.get(offer["id"]) == lowest
    # Stable minimum prefers the latest receipt on a tie.
    best = min((o for o in offers if o["cost"]), key=lambda o: o["cost"], default=None)
    if best:
        item.update({k: best[k] for k in ("price", "factor", "pack_unit", "packs", "cost")})
        item.update(issue=None, supplier_id=best["id"], supplier_name=best["name"],
                    saving=baseline - best["cost"] if baseline else 0)


def shopping_lists(items):
    groups = {}
    for item in items:
        if not item["buy"]:
            continue
        sid = item["supplier_id"]
        group = groups.setdefault(sid, dict(id=sid, name=item["supplier_name"], total=0, lines=[]))
        group["total"] += item["spend"]
        group["lines"].append({k: item[k] for k in
                               ("code", "name", "buy", "pack_unit", "factor", "unit", "spend")})
    return sorted(groups.values(), key=lambda g: (g["name"], g["id"]))
