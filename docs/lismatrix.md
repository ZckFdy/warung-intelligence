# Lismatrix · Roadmap after the local demo

The first interface targets phone screens and keeps laptop navigation available. Red and white identify the store dashboard. Practice data stays separate from operational records.

1. **Simulation and overview** — Generate a 365-day practice year with an average of 30 receipts per day. Keep a separate 100,000-receipt stress dataset. Show monthly totals, comparisons and low stock.
2. **Access and performance** — Separate owner and helper logins. Confirm permissions for prices, discounts, returns and expenses before granting access. Search products on the server, cap result pages and measure performance with 5,000 SKUs. Start online with clear retry states. Do not queue unsynced payments silently.
3. **Inventory** — Track shelf and warehouse separately. Record transfers as paired movements. Convert cases to individual units, sell loose goods in grams, and support optional expiry by batch. Confirm case sizes and wholesale thresholds per product.
4. **Checkout** — Cash and transfer first. Add wholesale pricing, occasional customer credit with repayments and supplier invoices with due dates. Test phone camera scanning over HTTPS with manual entry fallback. Verify printer model and connection before implementing printing. QRIS and airtime are deferred.
5. **Finance and readiness** — Separate owner withdrawals from operating expenses. Reconcile daily cash and transfers separately from outstanding balances. Test backup restoration, returns, permissions and physical stock counts before live use.

Keep the repository slug for existing links. Historical v0.1.0 documentation describes the earlier demo.
