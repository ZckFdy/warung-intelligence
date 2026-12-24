import { test, expect } from './owner'

test('owner reconciles the till and recovers a lost closing response on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date())
  const keys: string[] = []
  let opened = false
  await page.route('**/api/v1/reports/daily?*', route => route.fulfill({ json: {
    date: today, revenue: 12000, cogs: 8000, gross_profit: 4000, operating_expenses: 1000,
    operating_result: 3000, sales: [], expenses: [],
    drawer: { status: keys.length ? 'closed' : opened ? 'open' : 'unopened', opening: opened ? 50000 : null,
      incoming: 12000, outgoing: 1000, expected: opened ? 61000 : null, movements: 2,
      counted: keys.length ? 60000 : null, difference: keys.length ? -1000 : null, events: [] },
  } }))
  await page.route('**/api/v1/cash-events', route => {
    const req = route.request()
    const data = req.postDataJSON()
    if (data.kind === 'open') {
      expect(data).toEqual({ kind: 'open', business_day: today, amount: 50000, note: null })
      opened = true
    } else {
      expect(data).toEqual({ kind: 'close', business_day: today, amount: 60000, expected: 61000, movements: 2, note: 'Cek' })
      keys.push(req.headers()['idempotency-key'])
      if (keys.length === 1) return route.abort()
    }
    return route.fulfill({ json: data })
  })
  await page.goto('/#keuangan')
  await page.getByText('Buka kas').click()
  await page.getByLabel('Modal awal (Rp)').fill('50000')
  await page.getByText('Simpan catatan kas').click()
  await page.getByRole('button', { name: 'Tutup kas', exact: true }).click()
  await page.getByLabel('Uang fisik').fill('60000')
  await page.getByLabel('Keterangan').fill('Cek')
  await expect(page.getByText('Kurang Rp1.000')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.getByText('Konfirmasi tutup kas').click()
  await expect(page.getByText(/Hasil belum diketahui/)).toBeVisible()
  await page.reload()
  await page.getByText('Kirim ulang').click()
  await expect(page.getByText(/tersimpan untuk/)).toBeVisible()
  await expect(page.getByText('Hitungan terakhir Rp60.000 · Kurang Rp1.000')).toBeVisible()
  expect(keys[0]).toBeTruthy()
  expect(keys).toEqual([keys[0], keys[0]])
})
