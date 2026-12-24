import { test, expect } from './owner'

for (const width of [360, 1280]) {
  test('supplier drafts keep prices and other suppliers private at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 840 })
    const line = { code: 'MI01', name: 'Mi goreng', unit: 'pcs', factor: 10, pack_unit: 'dus', buy: 2, spend: 50000 }
    const suppliers = [{ id: 1, name: 'Grosir A', total: 50000, lines: [line] },
      { id: 2, name: 'Grosir B', total: 50000, lines: [{ ...line, code: 'TEH', name: 'Teh manis' }] }]
    const item = { ...line, id: 1, speed: 'fast', active: 10, sold: 80, days: 30, usable: 0, shelf: 0,
      expired: 0, at_risk: 0, minimum: 0, coverage: 0, target: 19, need: 19, packs: 2, price: 25000,
      supplier_id: 1, saving: 3200, offers: [{ ...line, id: 1, name: 'Grosir A', price: 25000, packs: 2,
        cost: 50000, lowest: true, change: 25, history: [{ day: '2026-12-24', rate: 2500 }, { day: '2026-12-01', rate: 2000 }] }] }
    await page.route('**/api/v1/restock?*', r => r.fulfill({ json: { today: '2026-12-24', horizon: 7,
      estimated: 100000, spent: 100000, counts: { all: 2, needed: 2, buy: 2 }, suppliers, saving: 3200,
      items: [item], page: 1, total: 2, limit: 20 } }))
    await page.goto('/#restock')
    await page.getByText('Daftar sesuai anggaran', { exact: false }).click()
    const draft = page.getByLabel('Draf WhatsApp')
    const url = await page.getByRole('link', { name: 'Buka WhatsApp' }).getAttribute('href')
    expect(new URL(url!).searchParams.get('text')).toEqual(await draft.inputValue())
    expect(await draft.inputValue()).toContain('2 dus (isi 10 pcs)')
    expect(await draft.inputValue()).not.toMatch(/Grosir B|50000|50\.000/)
    await page.locator('.supply-item summary').click()
    await expect(page.getByText('Naik 25% dari sebelumnya')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: 'test-results/sourcing-' + width + '.png', fullPage: true })
    await page.getByLabel('Pilih pemasok').selectOption('1')
    await expect(draft).toHaveValue(/Teh manis/)
    expect(await draft.inputValue()).not.toMatch(/Grosir A|MI01/)
  })
}
