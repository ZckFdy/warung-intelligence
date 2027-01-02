import { test, expect } from './owner'

async function barcodeCamera(page: import('@playwright/test').Page) {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 480
      canvas.height = 240
      const ctx = canvas.getContext('2d')!
      // EAN-13 4006381333931, left parity LGLLGG.
      const bars = '101 0001101 0100111 0101111 0111101 0001001 0110011 01010 1000010 1000010 1000010 1110100 1000010 1100110 101'.replaceAll(' ', '')
      const stream = canvas.captureStream(10)
      function draw() {
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, 480, 240)
        ctx.fillStyle = 'black'
        for (let i = 0; i < bars.length; i++) if (bars[i] === '1') ctx.fillRect(50 + 4 * i, 20, 4, 200)
        if (stream.active) requestAnimationFrame(draw)
        else document.body.dataset.camera = 'stopped'
      }
      draw()
      return stream
    } })
  })
}

test('camera decodes EAN-13 locally, stops and searches an exact barcode', async ({ page }) => {
  await barcodeCamera(page)
  await page.route('**/api/v1/products?*', route => {
    const barcode = new URL(route.request().url()).searchParams.get('barcode')
    const items = barcode === '4006381333931' ? [{ id: 1, code: 'MI', name: 'Mi Demo', quantity: 5, sale_price: 3500, unit: 'pcs' }] : []
    return route.fulfill({ json: { items, total: items.length } })
  })
  await page.goto('/#kasir')
  await page.getByText('Pindai').click()
  await expect(page.getByLabel('Cari barang')).toHaveValue('4006381333931', { timeout: 12000 })
  await expect(page.locator('body')).toHaveAttribute('data-camera', 'stopped')
  await expect(page.getByRole('button', { name: /Mi Demo/ })).toBeVisible()
  await expect(page.getByText('Pilih barang untuk memulai transaksi.')).toBeVisible()
})

test('camera denial leaves manual entry available', async ({ page }) => {
  await page.route('**/api/v1/products?*', route => route.fulfill({ json: { items: [], total: 0 } }))
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => { throw new Error() } })
  })
  await page.goto('/#katalog')
  await page.getByText('Tambah barang', { exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Tambah barang' })
  await dialog.getByText('Pindai').click()
  await expect(page.getByText(/Kamera tidak dapat dibuka/)).toBeVisible()
  await page.getByLabel('Tutup kamera').click()
  await dialog.getByLabel('Barcode (opsional)').fill('00123')
  await expect(dialog.getByLabel('Barcode (opsional)')).toHaveValue('00123')
})

test('share, copy and print only the saved sale without posting again', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: async ({ text }: ShareData) => { document.body.dataset.shared = text } })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => { document.body.dataset.copied = s } } })
    window.open = () => ({ document: document.implementation.createHTMLDocument(),
      addEventListener() {}, print() { document.body.dataset.printed = this.document.body.textContent! } } as Window)
  })
  let writes = 0
  await page.route('**/api/v1/products?*', route => route.fulfill({ json: { items: [
    { id: 1, code: 'MI', name: 'Mi Demo', quantity: 5, sale_price: 3500, unit: 'pcs' },
  ], total: 1 } }))
  await page.route('**/api/v1/sales', route => {
    writes++
    return route.fulfill({ json: { number: 'PJ-1', occurred_at: '2026-12-25T12:00:00Z', total: 3500, paid: 5000,
      change_due: 1500, items: [{ product_id: 1, name: 'Mi Demo', unit: 'pcs', quantity: 1, unit_price: 3500, subtotal: 3500 }] } })
  })
  await page.goto('/#kasir')
  await page.getByRole('button', { name: /Mi Demo/ }).click()
  await page.getByLabel('Uang tunai').fill('5000')
  await page.getByText('Bayar', { exact: true }).click()
  for (const name of ['Bagikan struk', 'Salin', 'Cetak']) await page.getByRole('button', { name, exact: true }).click()
  const result = await page.evaluate(() => ({ ...document.body.dataset }))
  expect(result.shared).toContain('PJ-1')
  expect(result.shared).toContain('Rp1.500')
  expect(result.shared).toEqual(result.copied)
  expect(result.shared).toEqual(result.printed)
  expect(result.shared!.split('\n').every(line => line.length <= 32)).toBeTruthy()
  expect(writes).toBe(1)
})

test('counting pauses between reads, combines packages, reviews before saving', async ({page}) => {
  await barcodeCamera(page)
  await page.route('**/api/v1/products?*', route => route.fulfill({json:{items:[],total:0}}))
  await page.route('**/api/v1/scan/lookup/4006381333931', route => route.fulfill({json:{name:'Mi goreng',brand:'Demo'}}))
  let writes = 0
  await page.route('**/api/v1/scan', route => {
    writes++
    expect(route.request().postDataJSON()).toMatchObject({barcode:'4006381333931',pack_barcode:'001',case_barcode:'002',
      shelf:8,warehouse:40,cost:2500,sale_price:3500})
    return route.fulfill({status:201,json:{quantity:48}})
  })
  await page.goto('/#katalog')
  await page.getByText('Daftar lewat scan').click()
  const form = page.getByRole('dialog',{name:'Registrasi lewat scan'})
  await form.getByRole('checkbox').check()
  await form.getByText('Buka kamera').click()
  await expect(form.getByLabel('Nama barang')).toHaveValue('Mi goreng',{timeout:12000})
  await form.getByLabel('Harga jual').fill('3500')
  await form.getByText('Kemasan renteng dan dus').click()
  await form.getByLabel('Isi 1 renteng').fill('5')
  await form.getByLabel('Barcode renteng').fill('001')
  await form.getByLabel('Isi 1 dus').fill('40')
  await form.getByLabel('Barcode dus').fill('002')
  await form.getByText('Hitung lagi').click()
  await expect(page.getByText(/Total 2 pcs/)).toBeVisible()
  await page.getByText('Pindai berikutnya').click()
  await expect(page.getByText(/Total 3 pcs/)).toBeVisible()
  await page.getByText('Selesai',{exact:true}).click()
  await form.getByLabel('Rak · Renteng').fill('1')
  await form.getByLabel('Gudang · Dus').fill('1')
  await form.getByLabel('Harga pada nota per').selectOption('2')
  await form.getByLabel('Harga beli').fill('100000')
  await form.getByText('Tinjau hitungan').click()
  expect(writes).toBe(0)
  expect(await form.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
  await form.getByText('Simpan stok awal').click()
  await expect(form.getByText(/tersimpan · 48 pcs/)).toBeVisible()
  expect(writes).toBe(1)
})

test('local OCR reads a sample price only after the owner selects it', async ({page}) => {
  await page.route('**/api/v1/products?*', route=>route.fulfill({json:{items:[],total:0}}))
  await page.goto('/#katalog')
  await page.getByText('Daftar lewat scan').click()
  await page.getByLabel('Barcode satuan').fill('00123')
  await page.getByText('Periksa barcode').click()
  await page.getByText('Baca harga dari nota').click()
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width=900; c.height=240
    const ctx=c.getContext('2d')!
    ctx.fillStyle='white'; ctx.fillRect(0,0,900,240)
    ctx.fillStyle='black'; ctx.font='bold 58px Arial'
    ctx.fillText('MI GORENG    2500',50,140)
    return c.toDataURL().split(',')[1]
  })
  await page.locator('.nota input').setInputFiles({name:'nota.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  const pick = page.getByText('Pakai Rp2.500')
  await expect(pick).toBeVisible({timeout:18000})
  await expect(page.getByLabel('Harga beli')).toHaveValue('')
  await pick.click()
  await expect(page.getByLabel('Harga beli')).toHaveValue('2500')
})
