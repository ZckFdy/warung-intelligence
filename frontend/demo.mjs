// Called by backend/tests/demo_check.py against a disposable database.
import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'

const [, , port, phase] = process.argv
if (!/^\d+$/.test(port) || !['checkout', 'reopen'].includes(phase)) throw Error('Invalid demo arguments')
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 0, proxy: { '/api': 'http://127.0.0.1:' + port } },
})
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  const text = value => page.getByText(value, { exact: true })
  const fill = (label, value, exact = false) => page.getByLabel(label, { exact }).fill(value)
  await page.goto(server.resolvedUrls.local[0] + '#katalog')
  await fill('Kata sandi', process.env.DEMO_PASSWORD)
  await text('Masuk').click()
  if (phase === 'checkout') {
    await text('Tambah barang').click()
    await fill('Kode barang', 'MI01', true)
    await fill('Nama barang', 'Mi Instan', true)
    await fill('Satuan', 'bungkus')
    await fill('Harga jual', '3500')
    await fill('Stok minimum', '7')
    await text('Simpan barang').click()
    await expect(text('Mi Instan')).toBeVisible()
    await page.getByRole('button', { name: 'Pemasok', exact: true }).click()
    await text('Tambah pemasok').click()
    await fill('Nama pemasok', 'Demo', true)
    await text('Simpan pemasok').click()
    await expect(text('Demo')).toBeVisible()
    await text('Barang masuk').click()
    await page.getByLabel('Pemasok').selectOption('1')
    await page.getByLabel('Barang 1').selectOption('1')
    await fill('Jumlah', '10')
    await fill('Harga beli', '2500')
    await text('Simpan pembelian').click()
    await expect(text('Pembelian tersimpan.')).toBeVisible()
    await text('Kasir').click()
    await page.getByRole('button', { name: /Mi Instan/ }).click()
    await fill('Jumlah MI01', '3')
    await fill('Uang tunai', '15000')
    await text('Bayar').click()
    // Change is also visible before payment. Wait for the committed receipt.
    await expect(text('Pembayaran berhasil')).toBeVisible()
    await expect(text('Rp4.500')).toBeVisible()
    const rejected = await page.request.post(new URL('/api/v1/sales', page.url()).href, {
      headers: { 'X-Lismatrix': '1', 'Idempotency-Key': 'oversell' },
      data: { paid: 30000, items: [{ product_id: 1, quantity: 8, expected_price: 3500 }] },
    })
    expect(rejected.status()).toBe(409)
    expect((await rejected.json()).code).toBe('INSUFFICIENT_STOCK')
    await text('Keuangan').click()
    await text('Catat pengeluaran').click()
    await fill('Kategori', 'Transportasi')
    await fill('Nominal', '1000')
    await text('Simpan pengeluaran').click()
    await expect(text('Pengeluaran (1)')).toBeVisible()
    await text('Katalog').click()
    await text('Ubah harga').click()
    await fill('Harga jual', '4000')
    await text('Simpan barang').click()
  }
  await expect(page.getByRole('cell', { name: /Rp4\.000/ })).toBeVisible()
  await expect(text('7 bungkus')).toBeVisible()
  await expect(page.getByRole('cell', { name: 'menipis' })).toBeVisible()
  await text('Keuangan').click()
  for (const value of ['Penjualan (1)', 'Pengeluaran (1)', 'Rp7.500', 'Rp3.000', 'Rp2.000']) {
    await expect(text(value)).toBeVisible()
  }
  await text('PJ-000002').click()
  const receipt = page.getByRole('dialog')
  for (const value of ['3 bungkus × Rp3.500', 'Rp10.500', 'Rp15.000', 'Rp4.500']) {
    await expect(receipt).toContainText(value)
  }
} finally {
  await browser?.close()
  await server.close()
}
