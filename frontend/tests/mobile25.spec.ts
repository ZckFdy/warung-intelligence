import { test, expect } from './owner'

test('mobile cart shortcut and quick tender', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 })
  const items = Array.from({ length: 12 }, (_,i) => ({ id: i+1, name: 'Mi goreng '+i, unit: 'pak',
    sale_price: 3500, quantity: 5, code: 'MI'+i }))
  await page.route('**/api/v1/products?*', r => r.fulfill({json:{items,total:12}}))
  await page.goto('/#kasir')
  await page.getByRole('button', {name:/Mi goreng 0/}).click()
  await page.getByText(/Lihat keranjang/).click()
  await page.getByRole('button', { name:'Tunai Rp10.000' }).click()
  await expect(page.getByLabel('Uang tunai')).toHaveValue('10000')
  await expect(page.getByText('Rp6.500')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('thermal test fits 58 and 80 mm and remembers paper width', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/#status')
  await page.getByText('Uji printer thermal').click()
  await page.getByText('Pratinjau dan ukuran kertas').click()
  for (const width of [32,48]) {
    await page.getByLabel('Lebar struk').selectOption(String(width))
    const text = await page.locator('pre').innerText()
    expect(text).toContain('BUKAN TRANSAKSI')
    expect(Math.max(...text.split('\n').map(s => s.length))).toBe(width)
  }
  await page.reload()
  await page.getByText('Uji printer thermal').click()
  await page.getByText('Pratinjau dan ukuran kertas').click()
  await expect(page.getByLabel('Lebar struk')).toHaveValue('48')
})

test('one unit of a split tender receipt can be returned', async ({ page }) => {
  await page.setViewportSize({width:360,height:820})
  const sale = { id:1, number:'PJ-25', total:10500, paid:10500, transfer:8000, change_due:0,
    occurred_at:'2026-12-24T10:00:00Z', items:[{product_id:1, name:'Mi', quantity:3, unit:'pak', unit_price:3500, subtotal:10500}] }
  await page.route('**/api/v1/reports/daily?*', r => r.fulfill({json:{sales:[sale],expenses:[],
    revenue:10500,cogs:7500,gross_profit:3000,operating_expenses:0,operating_result:3000}}))
  await page.route('**/api/v1/sales/1', r => r.fulfill({json:sale}))
  await page.route('**/api/v1/reversals', r => {
    expect(r.request().postDataJSON()).toEqual({ sale_id:1,kind:'partial',product_id:1,quantity:1,previous:0,reason:'Salah' })
    return r.fulfill({json:{occurred_at:sale.occurred_at}})
  })
  await page.goto('/#keuangan')
  await page.getByText('PJ-25').click()
  await page.getByText('Retur atau batalkan struk').click()
  await page.getByLabel('Tindakan').selectOption('partial')
  await expect(page.getByText(/Tunai Rp2.500 .* Transfer Rp1.000/)).toBeVisible()
  await page.getByLabel('Alasan').fill('Salah')
  await page.getByRole('checkbox').check()
  await page.getByText('Konfirmasi retur sebagian').click()
  await expect(page.getByText(/Koreksi struk tersimpan/)).toBeVisible()
})
