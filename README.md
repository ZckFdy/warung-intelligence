# Warung Intelligence

A learning project for small neighborhood shops in Indonesia. It explores how a cash sale changes inventory, daily profit estimates and the sales history used for forecasting.

**Planning stage.** The application has not been implemented. The first milestone is a local demo with simulated data.

## Planned repository structure

This README is the first file in the repository. Each directory will be added with its first working example, test or document.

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

There is no runnable release yet. Setup instructions and screenshots will be added after the first reproducible demo. The first version is intended for a single local operator using cash transactions. Multi-user access, formal accounting, purchasing recommendations and model monitoring are later milestones.
