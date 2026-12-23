# Warung Intelligence

A learning project for small neighborhood shops in Indonesia. It explores how a cash sale changes inventory, daily profit estimates and the sales history used for forecasting.

**Current status** — The React status page checks FastAPI and PostgreSQL connectivity. Checkout and reporting are planned.

## Run the backend locally

Use Python 3.12, [uv](https://docs.astral.sh/uv/) and a running PostgreSQL database. From the repository root in PowerShell, run the following commands.

```powershell
cd backend
uv venv --python 3.12 .venv
uv pip install -r requirements-dev.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Set `DATABASE_URL` in `backend/.env` to your local PostgreSQL connection URI. Replace the example password and port with your local values. Use a dedicated login such as `warung_app` with only `CONNECT` on the application database for this health check. Keep administrator credentials separate. The application does not need superuser access, schema creation privileges or tables to run `SELECT 1`.

Keep PostgreSQL on a supported, patched version and bind local services to loopback. Keep secrets out of Git and out of frontend code. Only placeholder values belong in `backend/.env.example`.

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

Open [the health endpoint](http://127.0.0.1:8000/api/v1/health) or [Swagger UI](http://127.0.0.1:8000/docs). Each health request runs `SELECT 1` against PostgreSQL.

| Result | Meaning |
|---|---|
| HTTP 200 | The API and database both responded. |
| HTTP 503 with `DATABASE_UNAVAILABLE` | The API responded but the database check failed. Check the connection URI and PostgreSQL service. |
| Connection refused | Check that Uvicorn is listening on port 8000. |

## Run the status page

Keep the backend running. Open a second PowerShell terminal at the repository root with Node.js 22.12+ and npm installed.

```powershell
cd frontend
npm ci
npm run dev
```

Open [the local status page](http://127.0.0.1:5173/). Vite forwards requests under `/api` to FastAPI on port 8000. The page checks every 15 seconds and on demand. Each request has a 10-second timeout. If FastAPI cannot be reached, the database status remains unknown.

Run these checks from `frontend`. The browser tests simulate API responses.

```powershell
npm run build
npx playwright install chromium
npx playwright test
```

## Planned repository structure

Directories are added as each feature is implemented.

```text
warung-intelligence/
├── README.md
├── frontend/
│   └── src/
│       ├── pages/           # Catalog, goods receipts, checkout and daily reports
│       ├── components/      # Shared forms, tables and receipt views
│       └── api/             # Typed requests to FastAPI
├── backend/
│   ├── app/
│   │   ├── api/            # HTTP routes and request validation
│   │   ├── services/       # Stock movements, sales and profit calculations
│   │   └── db/             # PostgreSQL sessions and SQLAlchemy models
│   ├── migrations/         # Database changes tracked with Alembic
│   └── tests/              # Business rules and transaction tests
├── ml/
│   ├── data/               # Small synthetic samples for repeatable experiments
│   ├── notebooks/          # Explore daily sales and inspect missing dates
│   ├── src/                # Feature preparation, training and evaluation
│   └── reports/            # Forecast errors and baseline comparisons
├── docs/                   # Architecture, API contracts and demo instructions
├── infra/                  # Docker and monitoring configuration
└── .github/
    └── workflows/          # Automated checks for pull requests
```

## How the pieces fit together

1. The cashier enters a sale in **frontend**. The screen sends the cart and cash received to the API.
2. **backend** checks stock, records the receipt and updates inventory in one database transaction. The daily report reads the saved sale.
3. **ml** uses a separate copy of daily sales for forecasting experiments. Checkout can run independently of model training.

The first milestone covers the local checkout flow and its tests. Forecasting starts as a separate experiment. Container setup, automated checks and monitoring follow once the demo is reproducible.

## The first demo

A shop owner receives ten packs of instant noodles at IDR 2,500 each and sells three at IDR 3,500 each. The planned dashboard should show seven packs left, IDR 10,500 in revenue and IDR 3,000 in gross profit. An operating expense of IDR 1,000 should bring the estimated operating result to IDR 2,000.

The checkout should reject an attempt to sell eight more packs without changing the receipt history or remaining stock.

## Planned design

- React, TypeScript and Tailwind CSS for the shop interface.
- Python, FastAPI, SQLAlchemy, Alembic and PostgreSQL for transactions and reports.
- Pytest for business rules and integration checks.
- Jupyter, pandas, NumPy, Matplotlib and scikit-learn for a separate forecasting experiment.

## Forecasting question

Can a regression model predict tomorrow’s unit sales more accurately than sales on the same weekday last week? The experiment will use chronological validation and report MAE and RMSE. Simulated results will be labeled separately from any future real-world evaluation.

## Availability and limits

The checkout demo is still in development. The first version is intended for a single local operator using cash transactions. Multi-user access, formal accounting, purchasing recommendations and model monitoring are later milestones.
