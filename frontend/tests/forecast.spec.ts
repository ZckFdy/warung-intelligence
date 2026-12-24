import { test, expect } from './owner'

for (const width of [360, 1280]) {
  test('compare forecast methods and switch back to the daily rate at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 840 })
    const scores = [
      { model: 'Moving Average', units: 30, mae: 4.5, wape: 15 },
      { model: 'Linear Regression', units: 35, mae: 4, wape: 13.33 },
      { model: 'Random Forest', units: 40, mae: 3, wape: 10 },
    ]
    await page.route('**/api/v1/restock?*', r => {
      const params = new URL(r.request().url()).searchParams
      const method = params.get('method')
      const horizon = Number(params.get('horizon'))
      const applied = method === 'forest' ? 'Random Forest' : null
      const forecast = [7, 30].includes(horizon) ? { model: 'Random Forest', units: 40, scores } : null
      const buy = applied ? 4 : Math.ceil(horizon/10)
      const item = { id: 1, code: 'MI01', name: 'Mi instan goreng', speed: 'fast', active: 18, sold: 30,
        days: 30, unit: 'bungkus', shelf: 0, usable: 0, expired: 0, at_risk: 0, minimum: 5, coverage: 0,
        need: applied ? 40 : horizon, target: applied ? 40 : horizon, packs: buy, pack_unit: 'dus', factor: 10,
        price: 25000, cost: buy*25000, issue: null, buy, spend: buy*25000, applied, forecast }
      return r.fulfill({ json: { today: '2026-12-24', method, horizon, budget: null,
        remaining: null, estimated: item.cost, spent: item.spend, unresolved: 0,
        counts: { all: 1, fast: 1, slow: 0, unknown: 0, buy: 1, dead: 0, needed: 1,
          forecast: Number(!!forecast), applied: Number(!!applied) }, total: 1, items: [item], page: 1, limit: 20 } })
    })
    await page.goto('/#restock')
    await page.getByLabel('Target stok (hari)').fill('30')
    await page.getByLabel('Metode prediksi').selectOption('forest')
    await page.getByText('Hitung rencana').click()
    await page.getByText('Beli 4 dus').click()
    await expect(page.getByText('Perbandingan prediksi 30 hari')).toBeVisible()
    await expect(page.getByRole('row', { name: /Random Forest/ })).toContainText('10%')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.screenshot({ path: 'test-results/forecast-' + width + '.png', fullPage: true })
    await page.getByLabel('Target stok (hari)').fill('14')
    await expect(page.getByLabel('Metode prediksi')).toBeDisabled()
    await page.getByText('Hitung rencana').click()
    await expect(page.getByText('Beli 2 dus')).toBeVisible()
    await expect(page.getByText('Perbandingan model tersedia untuk target 7 atau 30 hari.')).toBeVisible()
  })
}
