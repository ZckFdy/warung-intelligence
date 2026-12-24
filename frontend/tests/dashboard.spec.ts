import { test, expect } from './owner'
import data from '../src/simulation.json' with { type: 'json' }

for (const width of [360, 1280]) {
  test('simulation is isolated and responsive at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 840 })
    const calls: string[] = []
    page.on('request', request => {
      if (request.url().includes('/api/') && !request.url().endsWith('/auth/session')) calls.push(request.url())
    })
    await page.goto('/#simulasi')
    await expect(page.getByText('Mode latihan')).toBeVisible()
    await page.getByLabel('Bulan laporan').selectOption('0')
    await expect(page.getByText('Rp35.023.300')).toBeVisible()
    await page.getByLabel('Skenario').selectOption('1')
    await page.getByRole('button', { name: 'Mar' }).click()
    await expect(page.getByLabel('Bulan laporan')).toHaveValue('2')
    await expect(page.getByText('Rp' + data.volume.months[2].revenue.toLocaleString('id-ID'))).toBeVisible()
    await page.getByText('Lihat 10').click()
    await expect(page.locator('tbody tr')).toHaveCount(10)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect(calls).toEqual([])
    await page.getByRole('link', { name: 'Status sistem' }).click()
    await expect(page.getByRole('heading', { name: 'Status sistem' })).toBeVisible()
  })
}
