import { test, expect } from './owner'

for (const width of [360, 1280]) {
  test('owner compares trading periods and current stock at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 880 })
    let offline = false
    const product = { id: 1, name: 'Mi instan goreng', unit: 'bungkus', code: 'MI01',
      revenue: 60000, qty: 20, receipts: 14, usable: 3, minimum_stock: 5,
      expiry: '2026-12-30', expired: 0, soon: 3 }
    await page.route('**/api/v1/dashboard?*', route => {
      if (offline) return route.fulfill({ status: 503, json: {} })
      const period = new URL(route.request().url()).searchParams.get('period')
      const series = [620000, 940000, 760000, 830000, 524000, 945000, 1230000].map((revenue, i) => ({
        start: period === 'month' ? new Date(Date.UTC(2026, i+5, 1)).toISOString().slice(0,10) : '2026-12-' + (12 + i),
        end: period === 'month' && i < 6 ? new Date(Date.UTC(2026, i+6, 0)).toISOString().slice(0,10) : '2026-12-' + (12 + i),
        revenue, receipts: 42 + i, profit: i === 4 ? -120000 : revenue / 4,
        cogs: revenue / 2, expenses: revenue / 4, loss: 0,
      }))
      return route.fulfill({ json: { period, today: '2026-12-18', series, best: [product],
        slow: [{ ...product, name: 'Teh melati', receipts: 0, qty: 0, revenue: 0 }],
        balances: { receivable: 15000, payable: 200000 }, low: [product], expiry: [product],
        total: 100, low_count: 20, expiry_count: 1 } })
    })
    await page.goto('/')
    await expect(page.getByText('Naik Rp285.000')).toBeVisible()
    await page.getByRole('button', { name: /16 Des 2026, omzet/ }).click()
    await expect(page.getByText(/Hasil Rp-120.000/)).toBeVisible()
    await page.getByLabel('Urutan produk').selectOption('slow')
    await expect(page.getByText('Teh melati')).toBeVisible()
    await page.getByText('Masa simpan 1').click()
    await expect(page.getByText(/3 mendekati/)).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    const req = page.waitForRequest('**/api/v1/dashboard?period=week')
    await page.getByText('Mingguan').click()
    await req
    await expect(page.getByText('Naik Rp285.000')).toBeVisible()
    offline = true
    await page.getByText('Bulanan').click()
    await expect(page.getByRole('alert')).toContainText('gagal')
    offline = false
    await page.getByText('Coba lagi').click()
    await expect(page.getByText('Naik Rp285.000')).toBeVisible()
    await expect(page.locator('.columns button span')).toHaveText(['Jun','Jul','Agu','Sep','Okt','Nov','Des'])
    await page.screenshot({ path: 'test-results/overview-' + width + '.png', fullPage: true })
  })
}
