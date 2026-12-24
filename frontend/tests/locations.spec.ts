import { expect, test } from './owner'

const product = { id: 1, code: 'MI', name: 'Mi', quantity: 10, warehouse: 10,
  available: 0, expired: 0, soon: 10, sale_price: 3500, unit: 'pcs', status: 'aman' }

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.route('**/api/v1/products?*', route =>
    route.fulfill({ json: { items: [product], total: 1, page: 1, limit: 20 } }))
})

test('warehouse stock cannot enter the cart', async ({ page }) => {
  await page.goto('/#kasir')
  await expect(page.getByRole('button', { name: /MI · Rak 0/ })).toBeDisabled()
})

test('owner can recover a transfer after a lost response', async ({ page }) => {
  const keys: string[] = []
  await page.route('**/api/v1/products/1/locations', route => {
    const shelf = keys.length ? 4 : 0
    return route.fulfill({ json: { transfers: [], lots: [
      { id: 1, shelf, warehouse: 10 - shelf, number: 'BM-1', expires_on: '2027-01-10', days_left: 7 },
    ] } })
  })
  await page.route('**/api/v1/transfers', route => {
    const req = route.request()
    expect(req.postDataJSON()).toEqual({ lot_id: 1, destination: 'shelf', quantity: 4 })
    keys.push(req.headers()['idempotency-key'])
    return keys.length === 1 ? route.abort() : route.fulfill({ json: { request_id: 12 } })
  })
  await page.goto('/#katalog')
  await page.getByText('Rak dan gudang').click()
  await page.getByLabel('Jumlah (pcs)').fill('4')
  await page.getByText('Pindahkan').click()
  await expect(page.getByRole('button', { name: 'Kirim ulang' })).toBeVisible()
  await page.reload()
  await page.getByText('Rak dan gudang').click()
  await page.getByText('Kirim ulang').click()
  await expect(page.getByText('Pemindahan tersimpan.')).toBeVisible()
  await expect(page.getByText('Rak 4 · Gudang 6')).toBeVisible()
  expect(keys[0]).toBeTruthy()
  expect(keys[0]).toEqual(keys[1])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('receiving submits placement and expiry', async ({ page }) => {
  await page.route('**/api/v1/suppliers?*', route => route.fulfill({ json: { items: [{ id: 1, name: 'Demo' }], total: 1 } }))
  await page.route('**/api/v1/purchases', route => {
    const item = route.request().postDataJSON().items[0]
    expect(item).toMatchObject({ location: 'warehouse', expires_on: '2030-01-01' })
    return route.fulfill({ json: { number: 'BM-3', total: 2500, supplier_name: 'Demo',
      occurred_at: '2026-12-25T00:00:00Z', items: [{ ...item, unit: 'pcs', name: 'Mi' }] } })
  })
  await page.goto('/#barang-masuk')
  await page.getByLabel('Pemasok').selectOption('1')
  await page.getByLabel('Barang 1').selectOption('1')
  await page.getByLabel('Lokasi 1').selectOption('warehouse')
  await page.getByLabel('Kedaluwarsa').fill('2030-01-01')
  await page.getByLabel('Harga beli').fill('2500')
  await page.getByText('Simpan pembelian').click()
  await expect(page.getByText('Gudang · 2030-01-01')).toBeVisible()
})
