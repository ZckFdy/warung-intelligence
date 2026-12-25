import { test, expect } from './owner'

const data = {
  today:'2026-12-25', urgent_count:1,
  urgent:[{ name:'Mi goreng', code:'MI', coverage:0, buy:2, pack_unit:'dus', spend:50000 }],
  idle_count:0, idle_capital:0, idle:[], receipts:100,
  pairs:[{left:{ name:'Kopi',code:'K' },right:{ name:'Gula',code:'G' }, count:15, lift:2}],
  turnover:{start:'2026-11-25',end:'2026-12-24',previous_start:'2026-10-26',
    gross:75000,previous:100000,turns:1.25,cogs:125000,capital:100000}
}

for (const width of [360, 1280]) {
  test('owner priorities and comparison at ' + width, async ({ page }) => {
    await page.setViewportSize({width,height:800})
    await page.route('**/api/v1/intelligence', route => route.fulfill({json:data}))
    await page.route('**/api/v1/dashboard**', route => route.fulfill({status:503}))
    await page.goto('/#dashboard')
    await page.getByRole('link',{name:/Lismatrix Intelligence/}).click()
    await expect(page.getByText('Cek Mi goreng lebih dulu')).toBeVisible()
    await expect(page.getByText('Turun Rp25.000 (25%)')).toBeVisible()
    await expect(page.getByText('Kopi + Gula')).toBeVisible()
    await expect(page.getByText('1,25×')).toBeVisible()
    await expect(page.getByRole('link',{name:/Rencana belanja/})).toHaveAttribute('href','#restock')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  })
}

test('retry and incomplete history suppress misleading warnings', async ({ page }) => {
  let attempt = 0
  await page.route('**/api/v1/intelligence', route => ++attempt === 1 ? route.fulfill({status:503}) :
    route.fulfill({json:{...data, urgent:[], urgent_count:0, pairs:[],
      turnover:{...data.turnover,gross:null,previous:null,history_days:4}}}))
  await page.goto('/#intelligence')
  await page.getByRole('button',{name:'Coba lagi'}).click()
  await expect(page.getByText(/tersedia 4 hari/)).toBeVisible()
  await expect(page.getByText(/Laba kotor turun/)).toHaveCount(0)
})
