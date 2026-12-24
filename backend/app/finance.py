"""Daily operating results from historical sale lines and cash expenses."""
from datetime import date as Date

from fastapi import APIRouter, Header, Query, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection
from app.drawer import drawer_state, CashEvent, save_event
from app.transactions import MAX_RUPIAH, Rejected, claim_request

router = APIRouter(tags=["Finance"])


class Expense(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", str_strip_whitespace=True)
    category: str = Field(min_length=1, max_length=100, pattern=r"^[^\x00]+$")
    amount: int = Field(gt=0, le=MAX_RUPIAH)
    note: str | None = Field(default=None, max_length=500, pattern=r"^[^\x00]*$")


def unavailable():
    return JSONResponse(status_code=503, content={
        "code": "FINANCE_UNAVAILABLE", "message": "Data keuangan tidak tersedia. Coba lagi.",
    })


@router.post("/expenses", status_code=201, responses={200: {"description": "Original expense"}})
def record_expense(expense: Expense, response: Response,
                   idempotency_key: str = Header(min_length=1, max_length=128, pattern=r"^\S+$")):
    try:
        with catalog_connection() as db:
            request_id, created = claim_request(db, idempotency_key, "expense", expense)
            if created:
                db.execute(text("""
                    INSERT INTO expenses (request_id, category, amount, note)
                    VALUES (:request_id, :category, :amount, :note)
                """), {"request_id": request_id, **expense.model_dump()})
            response.status_code = 201 if created else 200
            return dict(db.execute(text("""
                SELECT id, occurred_at, category, amount, note FROM expenses WHERE request_id = :id
            """), {"id": request_id}).mappings().one())
    except Rejected as exc:
        return JSONResponse(status_code=exc.status, content={"code": exc.code, "message": exc.message})
    except SQLAlchemyError:
        return unavailable()


@router.post("/cash-events")
def cash_event(event: CashEvent, response: Response,
               idempotency_key: str = Header(min_length=1, max_length=128, pattern=r"^\S+$")):
    try:
        with catalog_connection() as db:
            key, created = claim_request(db, idempotency_key, "cash_event", event)
            if created:
                save_event(db, key, event, build_report)
            response.status_code = 201 if created else 200
            return dict(db.execute(text("SELECT * FROM cash_events WHERE request_id = :key"),
                                   {"key": key}).mappings().one())
    except Rejected as exc:
        return JSONResponse(status_code=exc.status, content={"code": exc.code, "message": exc.message})
    except SQLAlchemyError:
        return unavailable()


@router.get("/reports/daily")
def daily_report(response: Response, date: str = Query(pattern=r"^\d{4}-\d{2}-\d{2}$")):
    try:
        day = Date.fromisoformat(date)
    except ValueError:
        return JSONResponse(status_code=422, content={
            "code": "INVALID_DATE", "field": "date", "message": "Tanggal tidak valid.",
        })
    response.headers["Cache-Control"] = "no-store"
    try:
        with catalog_connection() as db:
            # Both lists must reflect the same snapshot, even during concurrent checkout.
            db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            return build_report(db, day)
    except SQLAlchemyError:
        return unavailable()


def build_report(db, day):
    bounds = db.execute(text("""
        SELECT CAST(:day AS date)::timestamp AT TIME ZONE 'Asia/Jakarta' AS start_at,
               (CAST(:day AS date) + 1)::timestamp AT TIME ZONE 'Asia/Jakarta' AS end_at
    """), {"day": day}).mappings().one()
    sales = [dict(row) for row in db.execute(text("""
        SELECT s.id, s.number, s.occurred_at, s.total, s.transfer, s.credit, sum(i.cogs) AS cogs
        FROM sales s JOIN sale_items i ON i.sale_id = s.id
        WHERE s.occurred_at >= :start_at AND s.occurred_at < :end_at
        GROUP BY s.id ORDER BY s.occurred_at DESC, s.id DESC
    """), dict(bounds)).mappings()]
    refunds = [dict(row) for row in db.execute(text("""
        SELECT s.id, s.number, r.request_id, r.kind, r.reason, r.occurred_at, s.total, s.transfer, s.credit,
               s.total-s.transfer-s.credit AS cash, sum(i.cogs) AS cogs
        FROM reversals r JOIN sales s ON s.id=r.sale_id JOIN sale_items i ON i.sale_id=s.id
        WHERE r.occurred_at >= :start_at AND r.occurred_at < :end_at
        GROUP BY r.request_id, s.id
        UNION ALL
        SELECT s.id,s.number,r.request_id,'partial',r.reason,r.occurred_at,r.amount,r.amount-r.cash,
               0,r.cash,r.cogs
        FROM partial_returns r JOIN sales s ON s.id=r.sale_id
        WHERE r.occurred_at >= :start_at AND r.occurred_at < :end_at
        ORDER BY occurred_at DESC
    """), dict(bounds)).mappings()]
    activity = [dict(row) for row in db.execute(text("""
        SELECT staff_role, action, reference, occurred_at FROM staff_activity
        WHERE occurred_at >= :start_at AND occurred_at < :end_at
        UNION ALL
        SELECT q.staff_role, q.operation, coalesce(s.number,p.number,original.number, '#' || q.id), q.created_at
        FROM requests q LEFT JOIN sales s ON s.request_id=q.id LEFT JOIN purchases p ON p.request_id=q.id
        LEFT JOIN reversals r ON r.request_id=q.id LEFT JOIN partial_returns pr ON pr.request_id=q.id
        LEFT JOIN sales original ON original.id=coalesce(r.sale_id,pr.sale_id)
        WHERE q.staff_role IS NOT NULL AND q.created_at >= :start_at AND q.created_at < :end_at
        ORDER BY occurred_at DESC
    """), dict(bounds)).mappings()]
    collections = db.execute(text("""
        SELECT count(*) FILTER (WHERE method = 'cash') AS movements,
               coalesce(sum(amount) FILTER (WHERE method = 'cash'), 0) AS cash,
               coalesce(sum(amount) FILTER (WHERE method = 'transfer'), 0) AS transfer
        FROM repayments WHERE occurred_at >= :start_at AND occurred_at < :end_at
    """), dict(bounds)).one()
    reminders = db.execute(text("""
        WITH open_bills AS (
            SELECT p.due_on - (now() AT TIME ZONE 'Asia/Jakarta')::date AS days
            FROM purchases p LEFT JOIN supplier_payments sp ON sp.purchase_id = p.id
            WHERE p.due_on IS NOT NULL GROUP BY p.id
            HAVING p.total - p.advance > coalesce(sum(sp.amount), 0)
        )
        SELECT count(*) FILTER (WHERE days < 0) AS overdue,
               count(*) FILTER (WHERE days = 0) AS today,
               count(*) FILTER (WHERE days BETWEEN 1 AND 7) AS upcoming
        FROM open_bills
    """)).mappings().one()
    purchases = db.execute(text("""
        SELECT count(*) FILTER (WHERE (CASE WHEN due_on IS NULL THEN total ELSE advance END) > 0) AS movements,
               coalesce(sum(CASE WHEN due_on IS NULL THEN total ELSE advance END), 0) AS upfront,
               coalesce(sum(total - advance) FILTER (WHERE due_on IS NOT NULL), 0) AS debt
        FROM purchases WHERE occurred_at >= :start_at AND occurred_at < :end_at
    """), dict(bounds)).one()
    supplier_paid = db.execute(text("""
        SELECT count(*) FILTER (WHERE method = 'cash') AS movements,
               coalesce(sum(amount) FILTER (WHERE method = 'cash'), 0) AS cash,
               coalesce(sum(amount) FILTER (WHERE method = 'transfer'), 0) AS transfer
        FROM supplier_payments WHERE occurred_at >= :start_at AND occurred_at < :end_at
    """), dict(bounds)).one()
    adjustments = db.execute(text("""
        SELECT coalesce(sum(amount) FILTER (WHERE delta < 0 AND reason <> 'family'), 0) AS loss,
               coalesce(sum(amount) FILTER (WHERE reason = 'family'), 0) AS family,
               coalesce(sum(amount) FILTER (WHERE delta > 0), 0) AS surplus
        FROM stock_counts WHERE occurred_at >= :start_at AND occurred_at < :end_at
    """), dict(bounds)).one()
    expenses = [dict(row) for row in db.execute(text("""
        SELECT id, category, amount, note, occurred_at FROM expenses
        WHERE occurred_at >= :start_at AND occurred_at < :end_at
        ORDER BY occurred_at DESC, id DESC
    """), dict(bounds)).mappings()]
    revenue = sum(s["total"] for s in sales) - sum(r["total"] for r in refunds)
    cogs = sum(int(s["cogs"]) for s in sales) - sum(int(r["cogs"]) for r in refunds)
    costs = sum(e["amount"] for e in expenses)
    result = {
        "refunds": refunds, "activity": activity, "cash_refunds": sum(r["cash"] for r in refunds),
        "date": day, "timezone": "Asia/Jakarta", "sales": sales, "expenses": expenses,
        "current_supplier_reminders": dict(reminders),
        "purchase_cash": int(purchases.upfront), "new_payables": int(purchases.debt),
        "supplier_cash": int(supplier_paid.cash), "supplier_transfer": int(supplier_paid.transfer),
        "cash_sales": sum(s["total"] - s["credit"] - s["transfer"] for s in sales),
        "transfer_sales": sum(s["transfer"] for s in sales),
        "credit_sales": sum(s["credit"] for s in sales),
        "cash_collections": int(collections.cash), "transfer_collections": int(collections.transfer),
        "revenue": revenue, "cogs": cogs, "gross_profit": revenue - cogs,
        "stock_loss": int(adjustments.loss), "family_stock": int(adjustments.family),
        "stock_surplus": int(adjustments.surplus), "operating_expenses": costs,
        "operating_result": revenue - cogs - costs - int(adjustments.loss),
    }
    movements = (sum(s["total"] > s["transfer"] + s["credit"] for s in sales)
                 + sum(r["cash"] > 0 for r in refunds) + len(expenses) + purchases.movements + supplier_paid.movements + collections.movements)
    result["drawer"] = drawer_state(db, day, result, movements)
    return result
