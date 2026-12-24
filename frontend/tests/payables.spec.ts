import { test, expect } from './owner'

test('tempo receipt, due reminder and supplier payment retry on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const product = { id: 1, name: 'Mi', code: 'MI01', unit: 'pcs', quantity: 0 }
  const due = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date())
  const bill = { id: 9, number: 'BM-000009', supplier_name: 'Demo', total: 25000, advance: 5000,
    due_on: due, days_left: 0, credit: 20000, occurred_at: new Date().toISOString() }
  const keys: string[] = []
  const payment = { purchase_id: 9, amount: 20000, method: 'transfer' }
  await page.route('**/api/v1/products?*', r => r.fulfill({ json: { items: [product], total: 1, limit: 20 } }))
  await page.route('**/api/v1/suppliers?*', r => r.fulfill({ json: { items: [{ id: 1, name: 'Demo' }], total: 1 } }))
  await page.route('**/api/v1/purchases', r => {
    expect(r.request().postDataJSON()).toMatchObject({ supplier_id: 1, advance: 5000, due_on: due })
    return r.fulfill({ json: { ...bill, items: [{ ...product, product_id: 1, quantity: 10, unit_cost: 2500 }] } })
  })
  await page.route('**/api/v1/reports/daily?*', r => r.fulfill({ json: {
    revenue: 0, cogs: 0, gross_profit: 0, operating_expenses: 0, operating_result: 0, sales: [], expenses: [],
    current_supplier_reminders: { overdue: 0, today: keys.length ? 0 : 1, upcoming: 0 },
    purchase_cash: 5000, new_payables: 20000, supplier_cash: 0, supplier_transfer: keys.length ? 20000 : 0,
  } }))
  await page.route('**/api/v1/payables', r => r.fulfill({ json: { items: [{
    ...bill, remaining: keys.length ? 0 : 20000,
    payments: keys.length ? [{ ...payment, request_id: 7, occurred_at: bill.occurred_at }] : [],
  }] } }))
  await page.route('**/api/v1/supplier-payments', r => {
    keys.push(r.request().headers()['idempotency-key'])
    expect(r.request().postDataJSON()).toEqual(payment)
    return keys.length === 1 ? r.abort() : r.fulfill({ json: payment })
  })
  await page.goto('/#barang-masuk')
  await page.getByLabel('Pemasok').selectOption('1')
  await page.getByLabel('Barang 1').selectOption('1')
  await page.getByLabel('Jumlah').fill('10')
  await page.getByLabel('Harga beli').fill('2500')
  await page.getByLabel('Pembayaran pembelian').selectOption('tempo')
  await page.getByLabel('Uang muka').fill('5000')
  await page.getByLabel('Jatuh tempo').fill(due)
  await expect(page.getByText('Sisa utang Rp20.000')).toBeVisible()
  await page.getByText('Simpan pembelian').click()
  await page.getByText('Lihat utang di Keuangan').click()
  await page.getByText(/Pengingat pemasok/).click()
  await page.getByText('Jatuh tempo hari ini', { exact: false }).click()
  await page.getByText('Isi sisa penuh').click()
  await page.getByLabel('Metode pembayaran').selectOption('transfer')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.getByText('Catat pembayaran pemasok').click()
  await expect(page.getByText(/Hasil belum diketahui/)).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: /Kirim ulang/ }).click()
  await expect(page.getByText(/tercatat\./)).toBeVisible()
  await expect(page.getByText(/Lunas/)).toBeVisible()
  await expect(page.getByText(/Pengingat pemasok/)).toHaveCount(0)
  expect(keys[0]).toBeTruthy()
  expect(keys).toEqual([keys[0], keys[0]])
})
