import { test as base, expect } from '@playwright/test'

export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { role: 'owner' } }))
    await use(page)
  },
})
export { expect }
