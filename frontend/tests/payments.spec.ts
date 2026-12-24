import { test, expect } from './owner'

test('mobile wholesale, split tender, outstanding credit and safe collection retry', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const product = { id: 1, code: 'MI01', name: 'Mi Instan', unit: 'pcs', quantity: 10,
    sale_price: 3500, wholesale_min: 3, wholesale_price: 3000 }
  const bill = { id: 5, number: 'PJ-000005', customer: 'Demo', occurred_at: '2026-12-26T01:00:00Z', credit: 4000 }
  await page.route('**/api/v1/products?*', route => route.fulfill({ json: { items: [product], total: 1, limit: 20 } }))
  await page.route('**/api/v1/sales', route => {
    expect(route.request().postDataJSON()).toEqual({ paid: 5000, transfer: 3000, customer: 'Demo',
      items: [{ product_id: 1, expected_price: 3000, quantity: 3 }] })
    return route.fulfill({ json: { ...bill, paid: 5000, total: 9000, transfer: 3000, change_due: 0,
      items: [{ ...product, product_id: 1, unit_price: 3000, quantity: 3, subtotal: 9000 }] } })
  })
  await page.goto('/#kasir')
  await page.getByRole('button', { name: /Mi Instan/ }).click()
  await page.getByLabel('Jumlah MI01').fill('3')
  await expect(page.getByText(/Grosir/)).toBeVisible()
  await page.getByLabel('Uang tunai').fill('2000')
  await page.getByLabel('Transfer diterima').fill('3000')
  await expect(page.getByText('Bayar', { exact: true })).toBeDisabled()
  await page.getByText('Catat sisa sebagai bon').click()
  await page.getByLabel('Nama atau kode').fill('Demo')
  await page.getByText('Simpan bon').click()
  await expect(page.getByText('Bon tersimpan')).toBeVisible()
  const keys: string[] = []
  const payment = { sale_id: 5, amount: 4000, method: 'transfer' }
  await page.route('**/api/v1/reports/daily?*', route => route.fulfill({ json: {
    revenue: 9000, cogs: 6000, gross_profit: 3000, operating_expenses: 0, operating_result: 3000, sales: [], expenses: [],
  } }))
  await page.route('**/api/v1/receivables', route => route.fulfill({ json: { items: [{
    ...bill, remaining: keys.length ? 0 : 4000,
    payments: keys.length ? [{ ...payment, request_id: 6, occurred_at: bill.occurred_at }] : [],
  }] } }))
  await page.route('**/api/v1/repayments', route => {
    keys.push(route.request().headers()['idempotency-key'])
    expect(route.request().postDataJSON()).toEqual(payment)
    return keys.length === 1 ? route.abort() : route.fulfill({ json: payment })
  })
  await page.goto('/#keuangan')
  await page.getByText('Bon pelanggan', { exact: true }).click()
  await page.locator('summary').filter({ hasText: 'Demo' }).click()
  await page.getByText('Isi sisa penuh').click()
  await page.getByLabel('Metode pembayaran').selectOption('transfer')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.getByText('Catat pembayaran').click()
  await expect(page.getByText(/Hasil belum diketahui/)).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: /Kirim ulang/ }).click()
  await expect(page.getByText(/tercatat\./)).toBeVisible()
  await expect(page.getByText(/Lunas/)).toBeVisible()
  expect(keys[0]).toBeTruthy()
  expect(keys).toEqual([keys[0], keys[0]])
})
