import { test, expect } from './owner'

test('Excel requires explicit confirmation on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const calls: string[] = []
  await page.route('**/api/v1/products**', r => r.fulfill({ json: { items: [], total: 0, limit: 20 } }))
  await page.route('**/api/v1/catalog/import?*', r => {
    calls.push(new URL(r.request().url()).searchParams.get('save')!)
    return r.fulfill({ json: { count: 1, sample: [{ code: 'MI01', name: 'Mi', unit: 'pak', sale_price: 3500 }] } })
  })
  await page.goto('/#katalog')
  await page.getByText('Impor Excel', { exact: true }).click()
  const input = page.getByLabel('Pilih Excel produk')
  await input.setInputFiles('public/Produk-Lismatrix.xlsx')
  await expect(page.getByText('Simpan 1 produk')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.getByText('Batal', { exact: true }).click()
  expect(calls).toEqual(['false'])
  await input.setInputFiles('public/Produk-Lismatrix.xlsx')
  await page.getByText('Simpan 1 produk').click()
  await expect(page.getByText(/1 produk berhasil diimpor/)).toBeVisible()
  expect(calls).toEqual(['false', 'false', 'true'])
})

test('owner reviews opening stock, cost warnings and totals on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.route('**/api/v1/products**', r => r.fulfill({ json: { items: [], total: 0, limit: 20 } }))
  await page.route('**/api/v1/catalog/import?*', r => {
    expect(new URL(r.request().url()).searchParams.get('opening')).toBe('true')
    return r.fulfill({ json: { count: 1, amount: 25000, warnings: 1, sample: [
      { code: 'MI01', name: 'Mi', unit: 'pak', shelf: 4, warehouse: 6, sale_price: 2500, cost: 2500, amount: 25000 }
    ] } })
  })
  await page.goto('/#katalog')
  await page.getByText('Impor Excel', { exact: true }).click()
  await page.getByLabel('Jenis impor').selectOption('opening')
  await page.getByLabel('Pilih Excel produk').setInputFiles('public/Produk-Lismatrix.xlsx')
  await expect(page.getByText(/Nilai persediaan Rp25.000/)).toBeVisible()
  await expect(page.getByText(/Rak 4 .* gudang 6 = 10 pak/)).toBeVisible()
  await expect(page.getByText(/memiliki modal setara/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.getByText('Simpan stok awal').click()
  await expect(page.getByText('Stok awal 1 produk tersimpan.')).toBeVisible()
})
