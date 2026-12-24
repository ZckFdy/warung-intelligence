# H6 · Synthetic daily sales experiment

This standalone experiment estimates units sold on the next open day with a one-calendar-day horizon. All input and output records are synthetic. The scripts generate their own inputs and never connect to the store database. The results cannot establish actual demand, changes in purchasing power or recommended order quantities.

![Simulated sales with stockouts, closures and missing days](reports/synthetic_sales.svg)

## Reproduce the run

From the repository root, use Python 3.12 and uv in PowerShell.

```powershell
cd ml
uv venv --python 3.12 .venv
uv pip install -r requirements.txt
.\.venv\Scripts\python.exe src/forecast.py
.\.venv\Scripts\python.exe -m pytest -q
```

The run uses Python 3.12.13, NumPy 2.5.5 and scikit-learn 1.10.0. The generator overwrites only the named synthetic outputs. Keep operational exports outside this public repository.

## Data and coverage

[Daily snapshots](data/synthetic_daily.csv) use version `synthetic-v1`. The seed is 42 plus the zero-based product index. Each day's demand uses a base, a weekend increment and uniform integer noise. These assumptions are invented for testing.

| Product | Base units | Weekend increment | Noise range | Eligible training days |
|---|---:|---:|---:|---:|
| MI01 | 10 | 4 | −3 to 3 | 28 |
| SU01 | 6 | 2 | −2 to 2 | 27 |
| TE01 | 4 | 3 | −2 to 2 | 24 |

The 90-day calendar from 1 September through 29 November 2026 has 270 product-days. Each complete row reconciles opening stock plus receipts minus sales to closing stock. A zero on an open, fully stocked day is a valid observation. Dashed lines mark missing records in the chart.

| Exclusion reason | Product-days |
|---|---:|
| Incomplete records with unknown sales | 3 |
| Store closed | 3 |
| Stock exhausted, so unconstrained demand is unknown | 12 |
| Missing at least one usable observation in the prior seven calendar days | 89 |
| **Total excluded** | **107** |

The [feature audit](reports/synthetic_features.csv) records a single reason per excluded row. No test-period stockouts occurred, so the run cannot measure forecast errors during shortages. The strict seven-day requirement leaves only 79 eligible training rows. Results are sensitive to these small samples.

## Evaluation

The training calendar covers 1 September through 1 November. Validation uses 2–15 November and testing uses 16–29 November. Each evaluation window contains 14 comparable dates per product, or 42 product-days. Training and model selection are independent per product.

The weekly baseline repeats sales from seven days earlier. Linear regression and a decision tree use sales one and seven days earlier, the prior seven-day mean and the target day's weekend flag. The tree has maximum depth 3, minimum leaf size 4 and seed 42. Predictions are clipped at zero and evaluated before rounding.

The lowest validation MAE selects a candidate, with ties favoring the simpler method. Refit on eligible training and validation dates, freeze parameters and update features each night using observations available at that time. This evaluates successive one-day forecasts. No test-period tuning is performed.

### Synthetic validation MAE in units per day

| Product | Weekly | Linear | Tree | Selected |
|---|---:|---:|---:|---|
| MI01 | 2.50 | 1.97 | 1.82 | Tree |
| SU01 | 1.50 | 1.12 | 1.47 | Linear |
| TE01 | 2.00 | 1.57 | 2.33 | Linear |

### Synthetic holdout results in units per day

| Product | Weekly MAE | Selected MAE | Weekly RMSE | Selected RMSE | Demo choice |
|---|---:|---:|---:|---:|---|
| MI01 | 2.43 | 2.57 | 3.05 | 3.04 | Weekly |
| SU01 | 1.43 | 1.36 | 1.77 | 1.58 | Linear |
| TE01 | 2.29 | 1.59 | 2.51 | 1.82 | Linear |

MAE measures average absolute error. RMSE weighs larger errors more heavily. For MI01 the tree's validation advantage did not persist. Weekly sales had a smaller test MAE despite a slightly larger RMSE, so the demo falls back to the weekly baseline. SU01's improvement is small. TE01 showed the largest reduction in MAE. The fallback uses the observed test results and would require a new evaluation period for an independent performance estimate.

See [unrounded predictions and errors](reports/synthetic_predictions.csv), [metrics](reports/synthetic_metrics.csv) and [decisions](reports/synthetic_decisions.csv). Before operational use, collect dated sales, stock availability, closures and data completeness, then evaluate on a new chronological holdout.
