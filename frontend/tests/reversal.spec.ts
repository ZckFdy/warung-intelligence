import { test, expect } from './owner'

test('mobile reversal survives a lost response without issuing a new key', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 820 })
  const attempts: string[] = []
  const sale = { id: 1, number: 'PJ-1', occurred_at: '2026-12-24T10:00:00Z', total: 3500, paid: 3500,
    change_due: 0, items: [{ product_id: 1, name: 'Mi', unit: 'pak', quantity: 1, unit_price: 3500, subtotal: 3500 }] }
  await page.route('**/api/v1/reports/daily?*', r => r.fulfill({ json: {
    revenue: 3500, cogs: 2500, gross_profit: 1000, operating_expenses: 0, operating_result: 1000,
    sales: [sale], expenses: [], activity: [{ action: 'sale', staff_role: 'helper', occurred_at: sale.occurred_at }],
  } }))
  await page.route('**/api/v1/sales/1', r => r.fulfill({ json: sale }))
  await page.route('**/api/v1/reversals', r => {
    attempts.push(r.request().headers()['idempotency-key'])
    expect(r.request().postDataJSON()).toEqual({ sale_id: 1, kind: 'return', reason: 'Salah ukuran' })
    if (attempts.length === 1) return r.abort()
    return r.fulfill({ json: { occurred_at: sale.occurred_at } })
  })
  await page.goto('/#keuangan')
  await page.getByText(/Aktivitas akun/).click()
  await expect(page.getByText(/Pendamping/)).toBeVisible()
  await page.getByText('PJ-1').click()
  await page.getByText('Retur atau batalkan struk').click()
  await page.getByLabel('Alasan').fill('Salah ukuran')
  await page.getByRole('checkbox').check()
  await page.getByText('Konfirmasi retur').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.reload()
  await page.getByText('PJ-1').click()
  await page.getByRole('checkbox').check()
  await page.getByText('Kirim ulang').click()
  await expect(page.getByText(/Koreksi struk tersimpan/)).toBeVisible()
  expect(attempts).toHaveLength(2)
  expect(attempts[0]).toBeTruthy()
  expect(attempts[0]).toEqual(attempts[1])
})
