import { test as base, expect } from '@playwright/test'

export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('**/api/v1/auth/session', route => route.fulfill({ json: { role: 'owner' } }))
    await page.route('**/api/v1/store', route => route.fulfill({ json: {
      name:'Lisma Jaya SRC', address:'', contact:'', footer:'Terima kasih', confirmed:false,
    } }))
    await page.route('**/api/v1/readiness', route => route.fulfill({ json: {
      day:'2026-12-25', accounts:2, products:3, on_shelf:0, drawer:null, practice:false,
    } }))
    await use(page)
  },
})
export { expect }
