import { expect, test } from './owner'

const products = [
  { id: 1, code: 'MI', unit: 'bungkus', name: 'Mi instan', case_size: 40, pack_size: 5, quantity: 50, sale_price: 3500 },
  { id: 2, code: 'BR', unit: 'gram', name: 'Beras', quantity: 2000, sale_price: 15 },
]

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.route('**/api/v1/products?*', route => route.fulfill({ json: { items: products, total: 2 } }))
})

test('cart converts packs and kilograms to base quantities', async ({ page }) => {
  await page.goto('/#kasir')
  await page.getByRole('button', { name: /Mi instan/ }).click()
  await page.getByText('1 dus = 40 bungkus').click()
  await page.getByLabel('Tambah 1 pak MI').click()
  await expect(page.getByLabel('Jumlah MI')).toHaveValue('45')
  await expect(page.getByLabel('Tambah 1 dus MI')).toBeDisabled()
  await page.getByRole('button', { name: /Beras/ }).click()
  await page.getByText('1 kg = 1000 gram').click()
  await expect(page.getByLabel('Jumlah BR')).toHaveValue('1000')
  await page.getByLabel('Jumlah BR').fill('250')
  await expect(page.getByRole('group').getByText('Rp161.250')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('owner can configure case and pack sizes on a new product', async ({ page }) => {
  await page.route('**/api/v1/products', route => {
    const data = route.request().postDataJSON()
    expect(data).toMatchObject({ unit: 'bungkus', pack_size: 5, case_size: 40 })
    return route.fulfill({ status: 201, json: { ...data, id: 3 } })
  })
  await page.goto('/#katalog')
  await page.getByText('Tambah barang', { exact: true }).click()
  await page.getByLabel('Kode barang', { exact: true }).fill('MI02')
  await page.getByLabel('Nama barang', { exact: true }).fill('Mi kuah')
  await page.getByLabel('Satuan').fill('bungkus')
  await page.getByLabel('Harga jual').fill('3500')
  await page.getByLabel('Isi 1 pak').fill('5')
  await page.getByLabel('Isi 1 dus').fill('40')
  await page.getByText('Simpan barang').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('receiving confirms package cost and conversion before saving', async ({ page }) => {
  await page.route('**/api/v1/suppliers?*', route => route.fulfill({ json: { items: [{ id: 1, name: 'Demo' }], total: 1 } }))
  await page.route('**/api/v1/purchases', route => {
    const line = route.request().postDataJSON().items[0]
    expect(line).toEqual({ product_id: 1, quantity: 2, unit_cost: 100000, package: { unit: 'dus', factor: 40 } })
    return route.fulfill({ json: { number: 'BM-1', total: 200000, supplier_name: 'Demo',
      occurred_at: '2026-12-25T00:00:00Z', items: [{ ...line, unit: 'dus', name: 'Mi instan',
        base_unit: 'bungkus', factor: 40, stock_quantity: 80 }] } })
  })
  await page.goto('/#barang-masuk')
  await page.getByLabel('Pemasok').selectOption('1')
  await page.getByLabel('Barang 1').selectOption('1')
  await page.getByLabel('Kemasan 1').selectOption('dus')
  await page.getByLabel('Jumlah').fill('2')
  await page.getByLabel('Harga beli per dus').fill('100000')
  await expect(page.getByText('+80 bungkus')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.getByText('Simpan pembelian').click()
  await expect(page.getByText('Masuk 80 bungkus')).toBeVisible()
})

test('barcode dus selects its purchase unit and adds a full case at checkout', async ({page}) => {
  const item = {...products[0],case_barcode:'00040',pack_barcode:'00005'}
  await page.route('**/api/v1/products?*', route => route.fulfill({json:{items:[item],total:1}}))
  await page.route('**/api/v1/suppliers?*', route => route.fulfill({json:{items:[{id:1,name:'Demo'}],total:1}}))
  await page.goto('/#kasir')
  await page.getByLabel('Cari barang').fill('00040')
  const choice=page.getByRole('button',{name:/Mi instan.*40 bungkus/})
  await choice.click()
  await expect(page.getByLabel('Jumlah MI')).toHaveValue('40')
  await expect(choice).toBeDisabled()
  await page.getByLabel('Cari barang').fill('00005')
  await page.getByRole('button',{name:/Mi instan.*5 bungkus/}).click()
  await expect(page.getByLabel('Jumlah MI')).toHaveValue('45')
  await page.goto('/#barang-masuk')
  await page.getByLabel('Cari barang').fill('00040')
  await page.getByLabel('Barang 1').selectOption('1')
  await expect(page.getByLabel('Kemasan 1')).toHaveValue('dus')
  await expect(page.getByLabel('Harga beli per dus')).toHaveValue('')
})
