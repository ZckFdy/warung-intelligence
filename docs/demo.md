# v0.1.0 · Local cash checkout demo

Run this on a private computer with fictional records. The original v0.1.0 tag predates authentication. On current main, [configure accounts](../README.md#local-accounts) and sign in as Pemilik. Keep both servers on loopback. Returns and disaster recovery remain untested.

## Three-minute walkthrough

Start with an empty practice database after [setup and grants](../README.md#run-the-backend-locally). Finish within one Jakarta calendar day.

1. **0:00–0:45** · In **Katalog**, create MI01, Mi Instan, unit bungkus, selling price 3500, minimum 7. Under **Pemasok**, add Demo. New stock is zero.
2. **0:45–1:15** · In **Barang masuk**, choose Demo and MI01. Receive 10 at 2500 each. Check the incoming movement in **Riwayat stok**.
3. **1:15–2:00** · In **Kasir**, select three units. Enter 10000 to see the 500 shortfall, then 15000 and press **Bayar** once. Save the receipt number. The total is 10500 and change is 4500.
4. **2:00–2:30** · In **Keuangan**, record 1000 for Transportasi. Revenue of 10500 less 7500 cost of goods sold and 1000 expenses leaves 2000. The remaining seven units are still inventory.
5. **2:30–3:00** · Change the catalog price to 4000. Reload **Keuangan** and open the original sale. The receipt still shows 3500 per unit. The catalog shows 7 and **menipis**.

## Reproduce the checks

Install the backend and frontend dependencies as in the [README](../README.md). In a test shell set `TEST_POSTGRES_URL` to a dedicated local test login with database creation rights. Keep it out of the application configuration. The tests create and remove random databases. A skipped database test does not count as a pass.

From the repository root in PowerShell, with Edge installed, run

```powershell
if (!$env:TEST_POSTGRES_URL) { throw "Set TEST_POSTGRES_URL in this shell first" }
Push-Location backend
.\.venv\Scripts\python.exe -m pytest -q
Pop-Location
Push-Location frontend
$env:BROWSER_CHANNEL = "msedge"
npm run build
npx playwright test
Pop-Location
Push-Location backend
.\.venv\Scripts\python.exe -m pytest -q tests/demo_check.py
Pop-Location
```

For bundled Chromium, leave `BROWSER_CHANNEL` unset and run `npx playwright install chromium` in frontend. The regular browser suite mocks the API. The [restart test](../backend/tests/demo_check.py) starts FastAPI twice against one disposable database. Each phase launches a fresh [browser and preview server](../frontend/demo.mjs) using the built frontend. Rebuild after UI changes. Avoid running across midnight in Jakarta because the dashboard opens on the current day.

## Verification record

Tested 2026-12-24 on Windows with Python 3.12.13, PostgreSQL 16.16, Node.js 22.16.0, npm 10.9.2 and Edge. A clean install and production frontend build succeeded. All 30 backend tests, 10 browser tests, one full-stack restart test and five [forecast tests](../ml/tests/test_forecast.py) passed. A separate local run also passed with a migration owner and an application login using the four SQL grant scripts.

| Case | Observed result | Evidence |
|---|---|---|
| U01 · Duplicate | Mixed case and spaces normalized to MI01. The duplicate returned 409 and only one row remained. | [Products](../backend/tests/test_products.py) |
| U02 · Purchase retry | Two submissions with the same key returned 201 and 200. One movement added 10. | [Purchases](../backend/tests/test_purchases.py) |
| U03 · Cash sale | Three units cost 10500. Payment of 15000 returned 4500 and left 7. A request for 8 more returned 409. | [Demo](../frontend/demo.mjs) |
| U04 · Partial cart | One insufficient line rejected the entire sale. The cart remained editable. | [API](../backend/tests/test_sales.py) and [UI](../frontend/tests/cashier.spec.ts) |
| U05 · Threshold | With minimum 7, balances of 8, 7 and 0 matched aman, menipis and habis. | [Catalog](../backend/tests/test_catalog.py) |
| U06 · Historical prices | Changing the price to 4000 preserved the prior report and receipt. | [Finance](../backend/tests/test_finance.py) |
| U07 · Expenses | An expense of 1000 reduced gross profit of 3000 to 2000. Zero was rejected. | [Finance](../backend/tests/test_finance.py) |
| U08 · Synthetic forecast | Weekly sales beat the selected model for MI01. Linear regression improved test MAE for SU01 and TE01. | [Experiment](../ml/README.md) |
| U09 · Restart | One sale, one expense, the same receipt number and seven units remained after restarting the API and browser. | [Restart](../backend/tests/demo_check.py) |
| U10 · Competing sales | Two simultaneous requests for 4 of 7 returned 201 and 409. Three remained. | [Sales](../backend/tests/test_sales.py) |
| U11 · Underpayment | Paying 10000 against 10500 returned 422 with a 500 shortfall and no sale. | [Sales](../backend/tests/test_sales.py) |

**Decision** — Release for local demonstration only. Forecasts use simulated sales and cannot establish real demand. Before a store pilot, define employee permissions, return approvals and backup recovery tests.
