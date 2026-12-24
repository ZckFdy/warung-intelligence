"""Daily operating results from historical sale lines and cash expenses."""
from datetime import date as Date

from fastapi import APIRouter, Header, Query, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection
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
            collections = db.execute(text("""
                SELECT coalesce(sum(amount) FILTER (WHERE method = 'cash'), 0) AS cash,
                       coalesce(sum(amount) FILTER (WHERE method = 'transfer'), 0) AS transfer
                FROM repayments WHERE occurred_at >= :start_at AND occurred_at < :end_at
            """), dict(bounds)).one()
            expenses = [dict(row) for row in db.execute(text("""
                SELECT id, category, amount, note, occurred_at FROM expenses
                WHERE occurred_at >= :start_at AND occurred_at < :end_at
                ORDER BY occurred_at DESC, id DESC
            """), dict(bounds)).mappings()]
    except SQLAlchemyError:
        return unavailable()

    revenue = sum(s["total"] for s in sales)
    cogs = sum(int(s["cogs"]) for s in sales)
    costs = sum(e["amount"] for e in expenses)
    return {
        "date": day, "timezone": "Asia/Jakarta", "sales": sales, "expenses": expenses,
        "cash_sales": sum(s["total"] - s["credit"] - s["transfer"] for s in sales),
        "transfer_sales": sum(s["transfer"] for s in sales),
        "credit_sales": sum(s["credit"] for s in sales),
        "cash_collections": int(collections.cash), "transfer_collections": int(collections.transfer),
        "revenue": revenue, "cogs": cogs, "gross_profit": revenue - cogs,
        "operating_expenses": costs, "operating_result": revenue - cogs - costs,
    }
