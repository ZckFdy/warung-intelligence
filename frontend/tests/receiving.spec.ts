import { test, expect } from './owner'

test('retry after a lost receipt keeps the key and opens history on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const attempts: { key: string; body: string | null }[] = []
  const product = { id: 1, code: 'MI01', name: 'Mi Instan', unit: 'bungkus',
    sale_price: 3500, quantity: 10, minimum_stock: 7, status: 'aman' }
  const receipt = { id: 5, number: 'BM-000005', occurred_at: '2026-12-25T00:00:00Z',
    supplier_name: 'Toko Jaya', total: 25000, items: [{ ...product, product_id: 1, unit_cost: 2500 }] }
  await page.route('**/api/v1/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (path.endsWith('/auth/session')) return route.fallback()
    if (path.endsWith('/products')) return route.fulfill({ json: { items: [product], total: 1, limit: 20 } })
    if (path.endsWith('/suppliers')) return route.fulfill({ json: { items: [{ id: 1, name: 'Toko Jaya' }], total: 1 } })
    if (path.endsWith('/purchases')) {
      attempts.push({ key: req.headers()['idempotency-key'], body: req.postData() })
      if (attempts.length === 1) return route.abort()
      return route.fulfill({ json: receipt })
    }
    if (path.endsWith('/movements')) return route.fulfill({ json: {
      quantity: 10, average_cost: 2500, total: 1,
      items: [{ ...receipt, source_id: 5, delta: 10, unit_cost: 2500 }],
    } })
    if (path.endsWith('/purchases/5')) return route.fulfill({ json: receipt })
    return route.fulfill({ json: { service: 'ok', database: 'ok' } })
  })
  await page.goto('/#barang-masuk')
  await page.getByLabel('Pemasok').selectOption('1')
  await page.getByLabel('Barang 1').selectOption('1')
  await page.getByLabel('Jumlah').fill('10')
  await page.getByLabel('Harga beli').fill('2500')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.getByRole('button', { name: 'Simpan pembelian' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Kirim ulang' }).click()
  await expect(page.getByText('Pembelian tersimpan.')).toBeVisible()
  expect(attempts).toHaveLength(2)
  expect(attempts[0].key).toBeTruthy()
  expect(attempts[0]).toEqual(attempts[1])
  expect(JSON.parse(attempts[0].body!)).toEqual({
    supplier_id: 1, items: [{ product_id: 1, quantity: 10, unit_cost: 2500 }],
  })
  await page.getByText('Lihat stok').click()
  await page.getByText('Riwayat stok').click()
  await page.getByRole('button', { name: /BM-000005/ }).click()
  await expect(page.getByText('Bukti pembelian · BM-000005')).toBeVisible()
})
