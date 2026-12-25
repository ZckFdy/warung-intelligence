import { test, expect } from './owner'

for (const width of [360, 1280]) {
  test('owner explores margin and idle stock at ' + width, async ({ page }) => {
    await page.setViewportSize({width, height:800})
    await page.route('**/api/v1/profit?*', route => {
      const params = new URL(route.request().url()).searchParams
      const totals = { profit: 1000, revenue: 10000, cogs: 9000, capital: 120000 }
      const low = Number(params.get('threshold')) > 10
      return route.fulfill({json: {
        totals, today: '2026-12-25', start: '2026-11-26', positive: 1000,
        counts: { activity:1, low:Number(low), loss:0, idle:1, A:1, B:0, C:0, all:2 },
        items: [{ ...totals, name:'Mi instan', code:'MI', qty:2, unit:'pcs', abc:'A', margin:10, low, idle:12 }],
        total:1, page:1, limit:20,
      }})
    })
    await page.goto('/#laba')
    await page.getByText('Mi instan').click()
    await expect(page.getByText('Kontribusi laba positif')).toContainText('100%')
    await page.getByLabel('Margin di bawah (%)').fill('15')
    await page.getByText('Terapkan').click()
    await expect(page.getByText('Margin rendah 10%')).toBeVisible()
    await page.getByLabel('Kelompok produk').selectOption('idle')
    await expect(page.getByText('12 pcs', {exact:true})).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  })
}
