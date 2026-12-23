import { expect, test } from '@playwright/test'

test('register, search and correct duplicate input on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const products: { name: string; code: string }[] = []
  const suppliers: { name: string }[] = []
  await page.route('**/api/v1/products**', route => {
    const request = route.request()
    if (request.method() === 'POST') {
      if (products.length) return route.fulfill({ status: 409, json: { message: 'Kode produk sudah digunakan.' } })
      products.push({ ...request.postDataJSON(), id: 1, status: 'habis', quantity: 0 })
      return route.fulfill({ status: 201, json: products[0] })
    }
    const q = new URL(request.url()).searchParams.get('q') || ''
    const items = products.filter(p => p.name.includes(q) || p.code.includes(q))
    return route.fulfill({ json: { items, total: items.length, limit: 20 } })
  })
  await page.route('**/api/v1/suppliers**', route => {
    if (route.request().method() === 'POST') {
      suppliers.push({ ...route.request().postDataJSON(), id: 1 })
      return route.fulfill({ status: 201, json: suppliers[0] })
    }
    return route.fulfill({ json: { items: suppliers, total: suppliers.length, limit: 20 } })
  })
  await page.goto('/#katalog')
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.getByText('Tambah barang', { exact: true }).click()
    await page.getByLabel('Kode barang', { exact: true }).fill('MI01')
    await page.getByLabel('Nama barang', { exact: true }).fill('Mi Instan')
    await page.getByLabel('Satuan').fill('bungkus')
    await page.getByLabel('Harga jual').fill('3500')
    await page.getByText('Simpan barang').click()
    if (!attempt) {
      await expect(page.getByRole('cell').filter({ hasText: 'MI01' })).toBeVisible()
      await page.getByRole('searchbox').fill('SU01')
      await expect(page.getByText('Tidak ada hasil yang cocok.')).toBeVisible()
      await page.getByRole('searchbox').fill('Instan')
      await expect(page.getByText('Mi Instan', { exact: true })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
    }
  }
  await expect(page.getByRole('alert')).toContainText('sudah digunakan')
  await expect(page.getByLabel('Satuan')).toHaveValue('bungkus')
  await page.getByText('Batal').click()
  await page.getByRole('button', { name: 'Pemasok', exact: true }).click()
  await page.getByText('Tambah pemasok').click()
  await page.getByLabel('Nama pemasok', { exact: true }).fill('Toko Jaya')
  await page.getByText('Simpan pemasok').click()
  await expect(page.getByRole('cell', { name: 'Toko Jaya' })).toBeVisible()
})
