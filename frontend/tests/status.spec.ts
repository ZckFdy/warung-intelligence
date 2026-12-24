import { test, expect } from '@playwright/test'

test('distinguishes database failure from an unreachable API and recovers', async ({ page }) => {
  const endpoint = '**/api/v1/health'
  await page.route(endpoint, route => route.fulfill({
    status: 503, json: { service: 'ok', database: 'unavailable' },
  }))
  await page.goto('/#status')
  const api = page.getByRole('article').filter({ hasText: 'Backend' })
  const db = page.getByRole('article').filter({ hasText: 'Database' })
  await expect(api).toContainText('Terhubung')
  await expect(db).toContainText('Terputus')

  await page.route(endpoint, route => route.fulfill({ status: 500, body: '' }))
  await page.getByRole('button', { name: 'Periksa koneksi' }).click()
  await expect(api).toContainText('Terputus')
  await expect(db).toContainText('Belum diketahui')

  await page.route(endpoint, route => route.fulfill({ json: { service: 'ok', database: 'ok' } }))
  await page.getByRole('button', { name: 'Periksa koneksi' }).click()
  await expect(page.getByRole('status')).toContainText('Semua layanan terhubung')
})

test('mobile layout fits and refreshes automatically', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.clock.install()
  let calls = 0
  await page.route('**/api/v1/health', route => {
    calls++
    return route.fulfill({ json: { service: 'ok', database: 'ok' } })
  })
  await page.goto('/#status')
  await expect(page.getByRole('status')).toContainText('Semua layanan terhubung')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await expect(page.getByText('Otomatis setiap 15 detik')).toBeVisible()
  await page.clock.fastForward(15_000)
  await expect.poll(() => calls).toBe(2)
})
