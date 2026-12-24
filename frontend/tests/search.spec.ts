import { test, expect } from './owner'

const first = { id: 5000, name: 'Susu', code: 'SU01', quantity: 5, unit: 'pak', sale_price: 4000 }
const last = { ...first, id: 1, name: 'Mi instan', code: 'MI01' }

test('cashier requests one page, searches remotely and checks hidden cart items', async ({ page }) => {
  const requests: URLSearchParams[] = []
  await page.route('**/api/v1/products?*', route => {
    const params = new URL(route.request().url()).searchParams
    requests.push(params)
    const subset = params.has('ids')
    const query = params.get('q')
    const items = subset ? [{ ...first, sale_price: 4500 }] : query === 'mi' ? [last] : [first]
    return route.fulfill({ json: { items, total: query || subset ? 1 : 5000 } })
  })
  await page.goto('/#kasir')
  await page.getByRole('button', { name: /Susu/ }).click()
  expect(requests).toHaveLength(1)
  expect(requests[0].get('limit')).toBe('20')
  await page.getByLabel('Cari barang').fill('mi')
  await expect(page.getByRole('button', { name: /Mi instan/ })).toBeVisible()
  await page.getByText('Perbarui stok').click()
  await expect(page.getByText('Setujui harga baru Rp4.500')).toBeVisible()
  expect(requests.some(p => p.get('ids') === '5000')).toBeTruthy()
})
