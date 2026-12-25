import { test, expect } from './owner'

for (const width of [360,1280]) {
  test('compare both directions and filter baskets at ' + width, async ({page}) => {
    await page.setViewportSize({width,height:820})
    await page.route('**/api/v1/baskets?*', route => {
      const params = new URL(route.request().url()).searchParams
      const items = Number(params.get('minimum')) > 5 ? [] : [{
        left:{name:'Mi goreng', code:'MI', receipts:10}, right:{name:'Telur', code:'TL', receipts:20},
        count:5, forward:0.5, reverse:0.25, lift:2.5, support:0.05,
      }]
      return route.fulfill({json:{items, total:items.length, receipts:100, multi:40, limit:20,
        start:'2026-10-01',today:'2026-12-29'}})
    })
    await page.goto('/#keranjang')
    await page.getByText('Mi goreng + Telur').click()
    await expect(page.getByText('50%', {exact:true})).toBeVisible()
    await expect(page.getByText('25%', {exact:true})).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.getByLabel('Min. struk bersama').fill('10')
    await page.getByRole('button',{name:'Analisis'}).click()
    await expect(page.getByText(/Tidak ada pasangan/)).toBeVisible()
  })
}
