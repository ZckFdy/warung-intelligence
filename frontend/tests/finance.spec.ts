import { test, expect } from '@playwright/test'

const blank = { revenue: 0, cogs: 0, gross_profit: 0, operating_expenses: 0, operating_result: 0,
  sales: [], expenses: [] }
const sale = { id: 1, number: 'PJ-000001', occurred_at: '2026-12-26T17:00:00Z', total: 10500 }
const expense = { id: 1, category: 'Ongkos', amount: 1000, occurred_at: sale.occurred_at }
const report = { revenue: 10500, cogs: 7500, gross_profit: 3000, operating_expenses: 1000,
  operating_result: 2000, sales: [sale], expenses: [expense] }

test('distinguish an unavailable report from zero, then open the receipt', async ({ page }) => {
  let offline = true
  await page.route('**/api/v1/reports/daily?*', route => {
    if (offline) return route.fulfill({ status: 503, json: {} })
    const day = new URL(route.request().url()).searchParams.get('date')
    return route.fulfill({ json: day === '2025-12-27' ? report : blank })
  })
  await page.route('**/api/v1/sales/1', route => route.fulfill({ json: {
    ...sale, paid: 15000, change_due: 4500,
    items: [{ product_id: 1, name: 'Mi Instan', quantity: 3, unit: 'pcs', unit_price: 3500, subtotal: 10500 }],
  } }))
  await page.goto('/#keuangan')
  await expect(page.getByRole('alert')).toContainText('gagal dimuat')
  await expect(page.getByText('Rp0')).toHaveCount(0)
  offline = false
  await page.getByText('Coba lagi').click()
  await expect(page.getByText('Belum ada penjualan pada tanggal ini.')).toBeVisible()
  await page.getByLabel('Tanggal laporan').fill('2025-12-27')
  await expect(page.getByText('Rp2.000', { exact: true })).toBeVisible()
  await page.getByText(sale.number).click()
  await expect(page.getByRole('dialog')).toContainText('Rp4.500')
})

test('expense retry after reload keeps the key and uses the receipt date in Jakarta', async ({ page }) => {
  const attempts: { key: string; body: unknown }[] = []
  await page.setViewportSize({ width: 360, height: 740 })
  await page.route('**/api/v1/reports/daily?*', route => route.fulfill({ json: attempts.length > 1 ? report : blank }))
  await page.route('**/api/v1/expenses', route => {
    const request = route.request()
    attempts.push({ key: request.headers()['idempotency-key'], body: request.postDataJSON() })
    if (attempts.length === 1) return route.abort()
    return route.fulfill({ json: expense })
  })
  await page.goto('/#keuangan')
  await page.getByText('Catat pengeluaran').click()
  await page.getByLabel('Kategori').fill('Ongkos')
  await page.getByLabel('Nominal').fill('0')
  await page.getByText('Simpan pengeluaran').click()
  expect(attempts.length).toBe(0)
  await page.getByLabel('Nominal').fill('1000')
  await page.getByText('Simpan pengeluaran').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.reload()
  await page.getByText('Kirim ulang', { exact: true }).click()
  await expect(page.getByLabel('Tanggal laporan')).toHaveValue('2026-12-27')
  await expect(page.getByText('Pengeluaran (1)')).toBeVisible()
  expect(attempts[0].key).toBeTruthy()
  expect(attempts[0]).toEqual(attempts[1])
  expect(attempts[0].body).toEqual({ category: 'Ongkos', amount: 1000, note: null })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('editing a price sends only catalog fields', async ({ page }) => {
  const item = { id: 1, name: 'Mi Instan', code: 'MI01', quantity: 7, unit: 'pcs',
    sale_price: 3500, minimum_stock: 7, status: 'menipis' }
  await page.route('**/api/v1/products?*', route => route.fulfill({ json: { items: [item], total: 1, limit: 20 } }))
  await page.route('**/api/v1/products/1', route => {
    expect(route.request().method()).toBe('PATCH')
    expect(route.request().postDataJSON()).toEqual({ sale_price: 4000, minimum_stock: 7 })
    item.sale_price = 4000
    return route.fulfill({ json: item })
  })
  await page.goto('/#katalog')
  await page.getByText('Ubah harga').click()
  await page.getByLabel('Harga jual').fill('4000')
  await page.getByText('Simpan barang').click()
  await expect(page.getByText('Rp4.000')).toBeVisible()
})
