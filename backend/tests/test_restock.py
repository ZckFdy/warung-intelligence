from datetime import timedelta
from pathlib import Path

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.main import app

pytestmark = pytest.mark.usefixtures("owner_api")
client = TestClient(app)


@pytest.fixture
def shop(empty_database, monkeypatch):
    command.upgrade(Config(str(Path(__file__).resolve().parents[1] / "alembic.ini")), "head")
    monkeypatch.setenv("DATABASE_URL", empty_database)
    assert client.post("/api/v1/suppliers", json={"name": "Demo"}).status_code == 201
    with psycopg.connect(empty_database) as db:
        today = db.execute("SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date").fetchone()[0]
    return empty_database, today


def post(path, key, **body):
    res = client.post("/api/v1/" + path, headers={"Idempotency-Key": key}, json=body)
    assert res.status_code == 201, res.text
    return res.json()


def stock(code, price=25000, **extra):
    product = post("products", code, name=code, code=code, unit="pcs", sale_price=3500, case_size=10)
    pid = product["id"]
    post("purchases", "buy" + code, supplier_id=1, items=[dict(product_id=pid, quantity=1,
         package=dict(unit="dus", factor=10), unit_cost=price, **extra)])
    return pid


def sell(pid, qty, key):
    post("sales", key, paid=qty * 3500, items=[dict(product_id=pid, quantity=qty, expected_price=3500)])


def read(**params):
    result = client.get("/api/v1/restock", params=params)
    assert result.status_code == 200, result.text
    return result.json()


def test_budget_priorities_and_filters(shop):
    a = stock("MI")
    b = stock("TEH", 12000)
    stock("BARU")
    sell(a, 10, "empty")
    sell(b, 8, "low")
    result = read(budget=37000, horizon=2)
    assert result["estimated"] == 74000
    # The most urgent SKU gets one full case, then the cheaper one also fits.
    assert [i["buy"] for i in result["items"]] == [1, 1, 0]
    assert result["remaining"] == 0 and result["spent"] == 37000
    assert read(budget=12000, horizon=2, group="buy")["items"][0]["code"] == "TEH"
    assert read(budget=25000, q="teh")["items"][0]["buy"] == 0
    assert read(budget=0)["spent"] == 0
    assert read(group="unknown")["items"][0]["coverage"] is None
    assert read(group="needed")["total"] == 2
    assert client.get("/api/v1/products/2/movements").json()["quantity"] == 2


def test_daily_budget_funds_both_before_second_day(shop):
    for code in ("A", "B"):
        sell(stock(code), 10, code + "sold")
    base = read(horizon=7, budget=50000)
    assert [p["buy"] for p in base["items"]] == [2, 0]
    opts = dict(horizon=7, budget=50000, strategy="daily", method="auto")
    daily = read(**opts)
    assert [p["buy"] for p in daily["items"]] == [1, 1]
    assert daily["spent"] == daily["suppliers"][0]["total"] == 50000
    assert read(**opts, q="B")["items"][0]["after"] == 1
    assert read(**opts, group="exposed")["total"] == 2
    assert read(strategy="daily", budget=150000, group="exposed")["total"] == 0
    assert read(strategy="daily", budget=150000, group="urgent")["total"] == 2
    assert read(strategy="daily", budget=0)["spent"] == 0
    assert read(strategy="daily")["spent"] == daily["estimated"]
    assert client.get("/api/v1/restock?strategy=bad").status_code == 422


def test_history_expiry_and_days_with_sales(shop):
    uri, today = shop
    pid = stock("MI")
    stock("OLD")
    stock("PAST", location="warehouse", expires_on=str(today))
    for day in range(7):
        sell(pid, 1, "day" + str(day))
    with psycopg.connect(uri) as db:
        db.execute("UPDATE purchases SET occurred_at=occurred_at-interval '35 days'")
        db.execute("UPDATE sales SET occurred_at=occurred_at-(id-1)*interval '1 day'")
    result = read()
    assert result["counts"]["dead"] == result["counts"]["fast"] == 1
    assert read(group="dead")["items"][0]["code"] == "OLD"
    assert read(q="past")["items"][0]["expired"] == 10
    assert read(group="fast")["items"][0]["coverage"] == pytest.approx(90/7)
    near = stock("SOON", expires_on=str(today + timedelta(days=1)))
    sell(near, 2, "near")
    item = read(q="soon")["items"][0]
    assert (item["usable"], item["at_risk"], item["coverage"], item["need"]) == (8, 6, 1, 12)


def test_catalog_pagination_preserves_whole_budget(shop):
    uri, _ = shop
    pid = stock("MI")
    sell(pid, 10, "sold")
    with psycopg.connect(uri) as db:
        db.execute("""
            WITH products_added AS (
                INSERT INTO products(code, name, unit, sale_price)
                SELECT 'SKU' || n, 'Demo ' || n, 'pcs', 5000 FROM generate_series(1,4999) n
                RETURNING id
            )
            INSERT INTO stock_balances(product_id) SELECT id FROM products_added
        """)
    first = read(budget=25000)
    last = read(budget=25000, page=250)
    assert first["total"] == last["total"] == 5000
    assert first["spent"] == last["spent"] == 25000
    assert len(first["items"]) == len(last["items"]) == 20
    assert first["items"][0]["code"] == "MI"
    assert not {p["id"] for p in first["items"]}.intersection(p["id"] for p in last["items"])
    assert read(q="SKU4999")["total"] == 1


def test_forecast_drives_order_only_when_selected(shop):
    uri, today = shop
    pid = stock("DEMO")
    assert read(method="auto")["counts"]["forecast"] == 0
    for i in range(9):
        sell(pid, 1, f"test{i}")
    with psycopg.connect(uri) as db:
        db.execute("UPDATE purchases SET occurred_at=occurred_at-interval '181 days'")
        db.execute("""UPDATE sales SET occurred_at = (CAST(%s AS date) - 180 + id::int)::timestamp
                      AT TIME ZONE 'Asia/Jakarta' WHERE id <= 7""", (today,))
        db.execute("""UPDATE sales SET occurred_at = (CAST(%s AS date) - 1)::timestamp
                      AT TIME ZONE 'Asia/Jakarta' WHERE id = 8""", (today,))
    assert client.get("/api/v1/evaluation?horizon=14").status_code == 422
    item, = client.get("/api/v1/evaluation?horizon=7").json()["items"]
    assert item["recent"] == item["windows"][-1]["actual"] == 1
    assert item["scores"] == read(horizon=7)["items"][0]["forecast"]["scores"]
    # Eight past receipts and one today. Only one completed-day unit in the past 28 days.
    base = read(horizon=30)["items"][0]
    assert base["target"] == 2 and base["applied"] is None
    assert base["forecast"]["scores"][0]["units"] == 1.07
    moving = read(horizon=7, method="moving")["items"][0]
    assert read(horizon=7, group="forecast")["total"] == 1
    assert read(horizon=14, group="forecast")["total"] == 0
    assert moving["target"] == 1 and moving["buy"] == 0 and moving["applied"] == "Moving Average"
    for method in ["forest", "linear", "auto"]:
        data = read(horizon=30, method=method, budget=0)
        assert data["spent"] == 0 and data["counts"]["forecast"] == 1
    assert read(horizon=14, method="forest")["counts"]["forecast"] == 0
    assert client.get("/api/v1/restock?method=bad").status_code == 422


def test_supplier_comparison_and_export_scope(shop):
    pid = stock("MI")
    post("suppliers", "new", name="Ecer")
    for cost in (2500, 2700):
        post("purchases", str(cost), supplier_id=2,
             items=[dict(product_id=pid, quantity=1, unit_cost=cost)])
    sell(pid, 7, "sold")
    small = read(horizon=1)
    line = small["items"][0]
    assert line["need"] == 2 and line["supplier_name"] == "Ecer"
    assert line["offers"][0]["change"] == 8
    assert line["offers"][1]["lowest"] and line["cost"] == 5400
    assert read(horizon=1, budget=3000)["suppliers"][0]["lines"][0]["buy"] == 1
    # 16 units require two cases, so singles still win. At 30, cases win.
    assert read(horizon=3)["estimated"] == 43200
    large = read(horizon=5, q="absent", budget=50000)
    assert not large["items"] and large["saving"] == 6000
    assert large["estimated"] == 75000 and large["spent"] == 50000
    group, = large["suppliers"]
    assert group["name"] == "Demo" and group["total"] == 50000
    assert group["lines"][0]["buy"] == 2
    assert not read(horizon=5, budget=0)["suppliers"]
    post("purchases", "free", supplier_id=2,
         items=[dict(product_id=pid, quantity=1, unit_cost=0)])
    assert read(horizon=1)["items"][0]["supplier_name"] == "Demo"


def test_decline_before_ml_eligibility(shop):
    uri, _ = shop
    assert client.get("/api/v1/evaluation").json()["items"] == []
    sell(stock("MI"), 10, "sold")
    with psycopg.connect(uri) as db:
        db.execute("UPDATE purchases SET occurred_at=occurred_at-interval '60 days'")
        db.execute("UPDATE sales SET occurred_at=occurred_at-interval '35 days'")
    data = client.get("/api/v1/evaluation").json()
    assert data["items"] == [] and data["monitored"] == 1
    assert data["declines"][0]["drop"] == 100


def test_product_profit_and_idle(shop):
    uri, today = shop
    stock("DEAD")
    stock("EXPIRED", location="warehouse", expires_on=str(today))
    sell(stock("GAIN"), 8, "gain")
    sell(stock("LOSS", 40000), 1, "loss")
    with psycopg.connect(uri) as db:
        db.execute("UPDATE purchases SET occurred_at=occurred_at-interval '35 days'")
    url = "/api/v1/profit"
    data = client.get(url).json()
    assert data["totals"] == dict(profit=7500, revenue=31500, cogs=24000, capital=25000)
    assert data["counts"]["idle"] == data["counts"]["low"] == data["counts"]["loss"] == 1
    assert data["items"][0]["abc"] == "A" and data["items"][1]["abc"] is None
    assert client.get(url+"?group=idle").json()["items"][0]["code"] == "DEAD"
    filtered = client.get(url+"?q=gain&threshold=30&group=low").json()
    assert filtered["total"] == 1 and filtered["totals"] == data["totals"]
    for arg in ("threshold=101", "days=6", "group=x"):
        assert client.get(url+"?"+arg).status_code == 422


def test_abc_cutoffs():
    from app.profit import classify
    items = [dict(code=str(v), revenue=100, profit=v) for v in (5, 15, 80, 0)]
    assert classify(items, 15) == 100
    assert [i["abc"] for i in items] == ["A", "B", "C", None]
    assert not items[1]["low"]


def test_zero_cost_and_limits(shop):
    assert read()["items"] == []
    pid = stock("FREE", 0)
    sell(pid, 10, "free")
    result = read()
    assert result["unresolved"] == 1 and result["items"][0]["buy"] == 0
    for bad in ["budget=-1", "horizon=0", "horizon=91", "group=x", "page=0"]:
        assert client.get("/api/v1/restock?" + bad).status_code == 422


def test_turnover_completed_days_and_weighted_stock(shop):
    uri, today = shop
    path = "/api/v1/turnover"
    assert client.get(path).json()["turns"] is None
    pid = stock("MODAL")
    sell(pid, 4, "sold")
    with psycopg.connect(uri) as db:
        db.execute("SET LOCAL TIME ZONE 'Asia/Jakarta'")
        db.execute("""UPDATE stock_movements SET occurred_at =
                   current_date - CASE WHEN delta > 0 THEN 60 ELSE 15 END""")
        db.execute("UPDATE sales SET occurred_at = current_date - 15")
    sell(pid, 1, "today")
    data = client.get(path).json()
    assert data["capital"] == 20000
    assert data["turns"] == 0.5
    assert data["gross"] == 4000 and data["previous"] == 0
    assert data["end"] == str(today - timedelta(days=1))


def test_owner_recommendations(shop):
    uri, today = shop
    path = "/api/v1/intelligence"
    assert client.get(path).json()["urgent_count"] == 0
    stock("DIAM")
    with psycopg.connect(uri) as db:
        db.execute("UPDATE purchases SET occurred_at = now() - interval '31 days'")
    sell(stock("HABIS"), 10, "sold")
    data = client.get(path).json()
    assert data["urgent_count"] == 1 and data["urgent"][0]["code"] == "HABIS"
    assert data["idle_count"] == 1 and data["idle"][0]["code"] == "DIAM"
    assert data["idle_capital"] == 25000
    assert not data["pairs"] and data["turnover"]["previous"] is None


def test_promo_keeps_full_denominator_and_excludes_unavailable_products():
    from app.baskets import analyze

    rows = [(sale, pid, pid, pid) for sale in range(10) for pid in "ABC"]
    args = (10, "", 1, "count")
    assert not analyze(rows, *args, eligible={"A", "B"})["items"]  # lift = 1
    rows.append((11, "D", "D", "D"))
    result = analyze(rows, *args, eligible={"A", "B"})
    assert result["total"] == 1
    assert result["items"][0]["lift"] == pytest.approx(1.1)
    assert result["items"][0]["support"] == pytest.approx(10/11)
