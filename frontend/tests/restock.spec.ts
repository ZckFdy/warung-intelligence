import { test, expect } from './owner'

for (const width of [360, 1280]) {
  test('shopping plan explains coverage and preserves the budget at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 840 })
    const item = { id: 1, code: 'MI01', name: 'Mi instan goreng', speed: 'fast', active: 18, sold: 90,
      days: 30, unit: 'bungkus', shelf: 2, usable: 3, expired: 0, at_risk: 0, minimum: 5, coverage: 1,
      need: 18, target: 21, packs: 2, pack_unit: 'dus', factor: 10, price: 25000, cost: 50000, issue: null }
    let failed = false
    await page.route('**/api/v1/dashboard?*', r => r.fulfill({ status: 503, json: {} }))
    await page.route('**/api/v1/restock?*', r => {
      const params = new URL(r.request().url()).searchParams
      expect(r.request().method()).toBe('GET')
      if (failed) return r.fulfill({ status: 503, json: {} })
      const budget = params.has('budget') ? Number(params.get('budget')) : null
      const buy = budget === null ? 2 : Math.min(2, Math.floor(budget / 25000))
      const spent = buy * 25000
      const items = params.get('group') === 'dead' || params.get('q') ? [] : [{ ...item, buy, spend: spent }]
      return r.fulfill({ json: { today: '2026-12-24', strategy: params.get('strategy'), horizon: Number(params.get('horizon')), budget,
        remaining: budget == null ? null : budget - spent, estimated: 50000, spent, unresolved: 0,
        counts: { urgent: 1, exposed: Number(!buy), all: 1, fast: 1, slow: 0, unknown: 0, buy: Number(buy > 0), dead: 0, needed: 1 },
        total: items.length, items, page: 1, limit: 20 } })
    })
    await page.goto('/')
    await page.getByRole('link', { name: 'Rencana belanja' }).click()
    await expect(page.getByText('Beli 2 dus')).toBeVisible()
    await expect(page.getByLabel('Pembagian modal')).toHaveValue('daily')
    await expect(page.getByLabel('Metode prediksi')).toHaveValue('rate')
    await page.getByLabel('Metode prediksi').selectOption('auto')
    await page.getByLabel('Anggaran (Rp)').fill('30000')
    await page.getByText('Hitung rencana').click()
    await expect(page.getByText('Rp5.000', { exact: true })).toBeVisible()
    await page.getByText('Beli 1 dus').click()
    await expect(page.getByText('Perkiraan habis 25 Des 2026.')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.screenshot({ path: 'test-results/restock-' + width + '.png', fullPage: true })
    await page.getByLabel('Filter produk').selectOption('dead')
    await expect(page.getByText('Tidak ada produk yang sesuai.')).toBeVisible()
    await expect(page.getByText('Rp5.000', { exact: true })).toBeVisible()
    await page.getByLabel('Filter produk').selectOption('all')
    await expect(page.getByText('Beli 1 dus')).toBeVisible()
    await page.getByLabel('Anggaran (Rp)').fill('0')
    await page.getByText('Hitung rencana').click()
    await expect(page.getByText('Tertunda')).toBeVisible()
    await page.getByText('Lihat yang masih berisiko').click()
    await expect(page.getByLabel('Filter produk')).toHaveValue('exposed')
    await page.getByLabel('Pembagian modal').selectOption('priority')
    failed = true
    await page.getByText('Hitung rencana').click()
    await expect(page.getByRole('alert')).toContainText('gagal')
    failed = false
    await page.getByText('Coba lagi').click()
    await expect(page.getByText('Tertunda')).toBeVisible()
  })
}
