import { test, expect } from './owner'

test('store settings flow into the calibration print on mobile', async ({ page }) => {
  await page.setViewportSize({width:360,height:800})
  await page.route('**/api/v1/health', r=>r.fulfill({json:{service:'ok',database:'ok'}}))
  await page.route('**/api/v1/store', r=>r.request().method()==='PUT'
    ? r.fulfill({json:{...r.request().postDataJSON(),confirmed:true}}) : r.fallback())
  await page.goto('/#status')
  await expect(page.getByText('Belum dibuka')).toBeVisible()
  await page.getByText('Identitas toko dan struk').click()
  await page.getByLabel('Nama toko').fill('Kios Contoh')
  await page.getByLabel('Kontak toko').fill('0800')
  await page.getByText('Simpan identitas').click()
  await expect(page.getByText('Kios Contoh',{exact:true})).toBeVisible()
  await page.getByText('Uji printer thermal',{exact:true}).click()
  await page.getByText('Pratinjau dan ukuran kertas').click()
  for (const width of [24,28,32,42,48]) {
    await page.getByLabel('Lebar struk').selectOption(String(width))
    const text = await page.locator('pre').innerText()
    expect(text).toContain('Kios Contoh')
    expect(text.split('\n').find(l=>l.startsWith('|'))?.length).toBe(width)
    expect(text.split('\n').every(line=>line.length<=width)).toBeTruthy()
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360)
})

test('password confirmation and sign-out', async ({page})=>{
  let calls = 0
  await page.route('**/api/v1/auth/password', r=>{
    calls++
    return r.fulfill({json:{ok:true}})
  })
  await page.goto('/#status')
  await page.getByText('Ganti kata sandi',{exact:true}).click()
  await page.getByLabel('Kata sandi saat ini').fill('old-demo-only')
  await page.getByLabel('Kata sandi baru (12').fill('new-demo-only')
  await page.getByLabel('Ulangi kata sandi baru').fill('invalid-demo')
  await page.getByText('Simpan dan keluar').click()
  await expect(page.getByText('Konfirmasi tidak cocok.')).toBeVisible()
  expect(calls).toBe(0)
  await page.getByLabel('Ulangi kata sandi baru').fill('new-demo-only')
  await page.getByText('Simpan dan keluar').click()
  await expect(page.getByText(/Kata sandi diperbarui/)).toBeVisible()
  expect(calls).toBe(1)
})
