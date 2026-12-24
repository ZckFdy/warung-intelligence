import { test, expect } from './owner'

test('receiving keeps selected items across searches and prevents duplicates', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.route('**/api/v1/suppliers?*', route =>
    route.fulfill({ json: { items: [{ id: 1, name: 'Demo' }], total: 1 } }))
  await page.route('**/api/v1/products?*', route => {
    const params = new URL(route.request().url()).searchParams
    const second = params.get('q') === 'teh'
    const item = second ? { id: 1, name: 'Teh', code: 'TE01' } : { id: 5000, name: 'Mi', code: 'MI01' }
    return route.fulfill({ json: { items: [{ ...item, unit: 'pak' }], total: second ? 1 : 5000 } })
  })
  await page.goto('/#barang-masuk')
  await page.getByLabel('Barang 1').selectOption('5000')
  await page.getByText('Tambah baris').click()
  await page.getByLabel('Cari barang').fill('teh')
  await page.getByLabel('Barang 2').selectOption('1')
  await expect(page.getByLabel('Barang 1')).toHaveValue('5000')
  await expect(page.getByLabel('Barang 2').locator('option[value="5000"]')).toBeDisabled()
  await expect(page.getByLabel('Barang 1').locator('option[value="1"]')).toBeDisabled()
})
