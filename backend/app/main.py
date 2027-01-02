import os
from contextlib import asynccontextmanager
from sqlalchemy import create_engine, make_url
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.intelligence import router as intelligence_router
from app.scan import router as scan_router
from app.store import router as store_router
from app.baskets import router as baskets_router
from app.profit import router as profit_router
from app.evaluation import router as evaluation_router
from app.reversals import router as reversal_router
from app.excel import router as excel_router
from app.restock import router as restock_router
from app.dashboard import router as dashboard_router
from app.counts import router as counts_router
from app.credit import router as credit_router
from app.locations import router as locations_router
from app.auth import authorize, router as auth_router
from app.products import router
from app.catalog import router as catalog_router
from app.purchases import router as purchase_router
from app.sales import router as sales_router
from app.finance import router as finance_router

load_dotenv(Path(__file__).resolve().parents[1] / ".env")


@asynccontextmanager
async def lifespan(app):
    url = os.getenv("DATABASE_URL")
    engine = create_engine(make_url(url).set(drivername="postgresql+psycopg"),
                           pool_size=4, max_overflow=4, pool_pre_ping=True, pool_timeout=3,
                           connect_args={"connect_timeout": 3}) if url else None
    try:
        yield {"read_pool": engine}
    finally:
        if engine is not None:
            engine.dispose()


app = FastAPI(title="Lismatrix", lifespan=lifespan)
app.include_router(auth_router, prefix="/api/v1")
for protected in (router, catalog_router, purchase_router, sales_router, finance_router, locations_router, credit_router, counts_router, dashboard_router, restock_router, excel_router, reversal_router, evaluation_router, profit_router, baskets_router, store_router, intelligence_router, scan_router):
    app.include_router(protected, prefix="/api/v1", dependencies=[Depends(authorize)])


@app.get("/api/v1/auth/session")
def session(role: str = Depends(authorize)):
    return {"role": role}


@app.exception_handler(RequestValidationError)
async def invalid_input(request, error: RequestValidationError):
    issue = error.errors()[0]
    field = issue["loc"][-1] if issue["loc"] else "body"
    return JSONResponse(status_code=422, content={
        "code": "INVALID_INPUT", "field": field,
        "message": f"Periksa kembali nilai {field}.",
    })


def database_ready() -> bool:
    url = os.getenv("DATABASE_URL")
    if not url:
        return False
    try:
        with psycopg.connect(url, connect_timeout=3, autocommit=True) as connection:
            return connection.execute("SELECT 1").fetchone() == (1,)
    except psycopg.Error:
        return False


@app.get("/api/v1/health", responses={503: {"description": "Database unavailable"}})
def health(response: Response) -> dict[str, str]:
    response.headers["Cache-Control"] = "no-store"
    if database_ready():
        return {"service": "ok", "database": "ok"}

    response.status_code = 503
    return {
        "service": "ok",
        "database": "unavailable",
        "code": "DATABASE_UNAVAILABLE",
        "message": "Database tidak tersedia.",
    }
