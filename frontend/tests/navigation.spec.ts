import { expect, test } from './owner'

for (const width of [360, 1280]) {
  test('shared menu retains its position and current route at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.route('**/api/**', route => route.request().url().endsWith('/auth/session') ? route.fallback() : route.fulfill({ status: 503, json: {} }))
    await page.goto('/')
    const menu = page.getByRole('navigation', { name: 'Menu utama' })
    const links = menu.getByRole('link')
    await expect(links).toHaveCount(6)
    const original = await menu.boundingBox()
    for (const name of ['Kasir', 'Katalog', 'Barang masuk', 'Keuangan', 'Status sistem', 'Dashboard']) {
      const link = menu.getByRole('link', { name })
      await link.click()
      await expect(link).toHaveAttribute('aria-current', 'page')
      await expect(menu.locator('[aria-current]')).toHaveCount(1)
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
      expect(await menu.boundingBox()).toEqual(original)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
  })
}
