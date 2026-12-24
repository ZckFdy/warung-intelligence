import { test, expect } from '@playwright/test'

const product = { id: 1, code: 'MI01', name: 'Mi Instan', unit: 'bungkus', quantity: 10, sale_price: 3500 }
const proof = {
  id: 2, number: 'PJ-000002', occurred_at: '2026-12-26T00:00:00Z',
  total: 10500, paid: 15000, change_due: 4500,
  items: [{ ...product, product_id: 1, quantity: 3, unit_price: 3500, subtotal: 10500 }],
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/products?*', route =>
    route.fulfill({ json: { items: [product], total: 1, limit: 20 } }))
})

test('mobile checkout keeps the request after losing a receipt', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const attempts: { key: string; body: unknown }[] = []
  await page.route('**/api/v1/sales', route => {
    const request = route.request()
    attempts.push({ key: request.headers()['idempotency-key'], body: request.postDataJSON() })
    if (attempts.length === 1) return route.abort()
    return route.fulfill({ json: proof })
  })
  await page.goto('/#kasir')
  await page.getByRole('button', { name: /Mi Instan/ }).click()
  await page.getByLabel('Jumlah MI01').fill('3')
  await page.getByLabel('Uang tunai').fill('10000')
  await expect(page.getByText('Rp500', { exact: true })).toBeVisible()
  await expect(page.getByText('Bayar', { exact: true })).toBeDisabled()
  await page.getByLabel('Uang tunai').fill('15000')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.getByText('Bayar', { exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.reload()
  await page.getByText('Kirim ulang', { exact: true }).click()
  await expect(page.getByText('Struk penjualan · PJ-000002')).toBeVisible()
  await expect(page.getByText('Rp4.500')).toBeVisible()
  expect(attempts).toHaveLength(2)
  expect(attempts[0].key).toBeTruthy()
  expect(attempts[1]).toEqual(attempts[0])
  expect(attempts[0].body).toEqual({ paid: 15000, items: [{ product_id: 1, quantity: 3, expected_price: 3500 }] })
  await page.getByText('Transaksi baru').click()
  await expect(page.getByText('Pilih barang untuk memulai transaksi.')).toBeVisible()
})

test('price changes need confirmation and stock conflicts preserve the cart', async ({ page }) => {
  let price = 3500
  let stock = 10
  await page.route('**/api/v1/products?*', route => route.fulfill({
    json: { items: [{ ...product, sale_price: price, quantity: stock }], total: 1 },
  }))
  await page.route('**/api/v1/sales', route => {
    if (price === 3500) {
      price = 4000
      return route.fulfill({ status: 409, json: { message: 'Harga berubah.' } })
    }
    stock = 1
    return route.fulfill({ status: 409, json: { message: 'Stok kurang.' } })
  })
  await page.goto('/#kasir')
  await page.getByRole('button', { name: /Mi Instan/ }).click()
  await page.getByLabel('Jumlah MI01').fill('3')
  await page.getByLabel('Uang tunai').fill('15000')
  const pay = page.getByText('Bayar', { exact: true })
  await pay.click()
  const confirm = page.getByText('Setujui harga baru Rp4.000')
  await expect(confirm).toBeVisible()
  await expect(pay).toBeDisabled()
  await confirm.click()
  await pay.click()
  await expect(page.getByText('Stok tersisa 1.')).toBeVisible()
  await expect(page.getByLabel('Jumlah MI01')).toHaveValue('3')
  await expect(pay).toBeDisabled()
  await page.getByLabel('Jumlah MI01').fill('1')
  await expect(pay).toBeEnabled()
})

test('outgoing movement opens the original sale receipt', async ({ page }) => {
  await page.route('**/api/v1/products/1/movements?*', route => route.fulfill({ json: {
    items: [{ id: 3, source_id: 2, type: 'sale', number: proof.number, occurred_at: proof.occurred_at,
      delta: -3, unit_price: 3500 }], quantity: 7, average_cost: 2500, total: 1,
  } }))
  await page.route('**/api/v1/sales/2', route => route.fulfill({ json: proof }))
  await page.goto('/#katalog')
  await page.getByText('Riwayat stok').click()
  await page.getByText('PJ-000002').click()
  await expect(page.getByText('Struk penjualan · PJ-000002')).toBeVisible()
})
