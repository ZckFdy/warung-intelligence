import { test, expect } from './owner'

for (const width of [360,1280]) {
  test('owner explores rolling predictions at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.route('**/api/v1/evaluation?*', route => {
      const horizon = Number(new URL(route.request().url()).searchParams.get('horizon'))
      return route.fulfill({ json: {
        horizon, total: 1, monitored: 1, through: '2026-12-24', declines: [],
        periods: [{ start: '2026-12-18', end: '2026-12-24' }],
        items: horizon === 30 ? [] : [{
          code: 'A1', name: 'Produk panjang '.repeat(8), unit: 'pcs', model: 'Moving Average',
          windows: [{ actual: 0, predicted: [1, 3] }], calendar: [1,2,3], rmse: [1,3],
          scores: [{ model: 'Moving Average', units: 2, mae: 1, wape: null },
                   { model: 'Random Forest', units: 4, mae: 3, wape: null }],
        }],
      } })
    })
    await page.goto('/#ml')
    await expect(page.getByText('2 pcs', { exact: true })).toBeVisible()
    await page.getByLabel('Model', { exact: true }).selectOption('Random Forest')
    await expect(page.getByText('4 pcs', { exact: true })).toBeVisible()
    await expect(page.locator('.ml-period')).toContainText('Prediksi 3')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.getByRole('button', { name: '30 hari' }).click()
    await expect(page.getByText('Belum ada produk yang siap diuji')).toBeVisible()
  })
}
