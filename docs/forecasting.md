# Forecasting recorded sales for a shopping plan

**What the model estimates.** The target is base units sold over the next 7 or 30 calendar days, beginning today in Jakarta. Sales do not reveal unmet demand. An empty shelf, a closure and a missing sales record can all appear as zero. Promotions, delivery times and changes in purchasing power are outside this model. Use these estimates to review a plan with the supplier.

## Reading the comparison

The application groups sales by product and WIB date, fills days without records with zero and excludes today's partial sales from model training. It requires the first recorded purchase to be at least 180 days ago and sales on at least seven distinct days in the first half of that 180-day window. That rule is fixed before validation begins.

* **Moving Average** multiplies the mean of the last 28 completed days by the horizon.
* **Linear Regression** and **Random Forest** pool products after normalizing by their own 28-day sales rate. Features use the previous day's quantity, 7- and 14-day rates, 28-day variation and the proportion of active days over 7 and 28 days. The response is future mean sales relative to the past rate. Training uses origins three days apart and a seeded sample of at most 12,000 usable examples. Predictions are bounded between zero and three times the baseline. The forest has 32 trees and a fixed seed of 42.
* Each evaluation trains only on labels ending by the forecast origin. Three successive non-overlapping periods ending yesterday measure each product's errors. **Automatic** chooses the lowest total absolute error, preferring the baseline on ties or when validation sales are all zero. The final fit uses all available history within the 180 days. Fits are cached in memory for the two most recent input matrices and horizons.
* **MAE** is the mean absolute difference in total units per forecast window. **WAPE** is 100 times total absolute error divided by total observed units. The app shows a dash when the denominator is zero. Lower is better. The three windows are used for selection, so their scores do not measure the selected model on new data.

Positive projections are rounded up to whole base units for coverage and expiry calculations, then the plan applies minimum stock, pack rounding and the global budget. Products with no recent sales do not trigger automatic purchases. The planning rate remains the default. A plan can combine modeled and fallback products. The simulation never feeds a store order.

## Separate synthetic evaluation

Run in PowerShell from the repository root after creating the backend virtual environment. The generator rebuilds the fictional catalog and scenarios under `simulation/output`. Use only its generated CSV files. The benchmark writes aggregate scores and five fictional examples per scenario to `frontend/src/forecast-demo.json`.

```powershell
uv pip install --python backend/.venv/Scripts/python.exe -r backend/requirements-dev.txt
backend/.venv/Scripts/python.exe simulation/generate.py
backend/.venv/Scripts/python.exe backend/benchmark_forecast.py
```

Both scenarios start with 5,000 fictional products measured in packs. The five product examples shown in the simulation are selected by sales during the last 28 days before the test window. Only 99 in the regular scenario and 465 in the high-volume scenario qualify. The 180-day history ends December 1, 2026. The test windows start December 2 and end December 8 or December 31. They are held out from training and model selection. Each cell below gives MAE in packs per eligible product followed by WAPE. Forecasts are rounded to two decimals before scoring. The evaluation compares forecasts before minimum stock, fallback and packaging rules.

| Scenario | Days | Moving Average | Linear Regression | Random Forest | Automatic |
| --- | ---: | ---: | ---: | ---: | ---: |
| Regular | 7 | 4.26 / 70.80% | 4.34 / 72.15% | 4.25 / 70.69% | 4.26 / 70.96% |
| Regular | 30 | 9.75 / 38.80% | 10.31 / 41.02% | 9.29 / 36.97% | 9.81 / 39.05% |
| High volume | 7 | 3.48 / 28.19% | 3.77 / 30.51% | 3.54 / 28.66% | 3.53 / 28.58% |
| High volume | 30 | 8.55 / 16.82% | 9.54 / 18.77% | 8.22 / 16.17% | 8.98 / 17.66% |

Random Forest had the lowest 30-day WAPE in both simulations. Moving Average led the 7-day high-volume comparison. One test origin in fictional data cannot establish which method will perform best in a real shop.
