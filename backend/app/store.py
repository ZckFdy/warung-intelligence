"""Store settings for receipts and owner opening checks."""
from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.catalog import catalog_connection, unavailable
from app.transactions import owner_event

router = APIRouter(tags=["Store"])
PRINTABLE = r"^[^\x00-\x1f\x7f]*$"


class Profile(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)
    name: str = Field(min_length=1, max_length=64, pattern=PRINTABLE)
    address: str = Field(max_length=120, pattern=PRINTABLE)
    contact: str = Field(max_length=40, pattern=PRINTABLE)
    footer: str = Field(max_length=100, pattern=PRINTABLE)


@router.get("/store")
def profile():
    try:
        with catalog_connection() as db:
            return dict(db.execute(text("""
                SELECT name,address,contact,footer,confirmed FROM store_profile WHERE singleton
            """)).mappings().one())
    except SQLAlchemyError:
        return unavailable()


@router.put("/store")
def update_profile(data: Profile):
    try:
        with catalog_connection() as db:
            row = db.execute(text("""
                UPDATE store_profile SET name=:name,address=:address,contact=:contact,
                  footer=:footer,confirmed=true WHERE singleton
                RETURNING name,address,contact,footer,confirmed
            """), data.model_dump()).mappings().one()
            owner_event(db, "profile", "")
            return dict(row)
    except SQLAlchemyError:
        return unavailable()


@router.get("/readiness")
def readiness():
    try:
        with catalog_connection() as db:
            db.execute(text("SET LOCAL TIME ZONE 'Asia/Jakarta'"))
            return dict(db.execute(text("""
                SELECT current_date AS day, (SELECT practice FROM store_mode) AS practice,
                    (SELECT count(*) FROM products) AS products,
                    (SELECT count(DISTINCT product_id) FROM stock_lots
                     WHERE shelf>0 AND (expires_on IS NULL OR expires_on>current_date)) AS on_shelf,
                    (SELECT kind FROM cash_events WHERE business_day=current_date
                     AND kind IN ('open','close') ORDER BY occurred_at DESC,request_id DESC LIMIT 1) AS drawer,
                    (SELECT count(*) FROM staff) AS accounts
            """)).mappings().one())
    except SQLAlchemyError:
        return unavailable()
