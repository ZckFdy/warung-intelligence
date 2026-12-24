import { useState } from 'react'
import { Copy, Printer, Share2 } from 'lucide-react'
import type { SaleReceipt } from './SaleProof'
import { date, money } from './shop'

function receiptText(sale: SaleReceipt, width: number) {
  const lines: string[] = []
  const divider = '-'.repeat(width)
  function line(value: string) {
    const clean = value.replace(/[\x00-\x1f\x7f]/g, ' ').trim()
    for (let i = 0; i < clean.length; i += width) lines.push(clean.slice(i, i + width))
  }
  function amount(label: string, value: number) {
    const price = money(value)
    if (label.length + price.length >= width) {
      line(label)
      line(price)
    } else line(label.padEnd(width - price.length) + price)
  }
  line('Lismatrix')
  line(sale.number)
  line(date(sale.occurred_at))
  line(divider)
  for (const item of sale.items) {
    line(item.name)
    amount(item.quantity + ' ' + item.unit + ' x ' + money(item.unit_price), item.subtotal)
  }
  line(divider)
  amount('Total', sale.total)
  amount('Tunai', sale.paid - (sale.transfer || 0))
  if (sale.transfer) amount('Transfer', sale.transfer)
  if (sale.credit) {
    line('Pelanggan ' + sale.customer)
    amount('Bon awal', sale.credit)
  }
  amount('Kembalian', sale.change_due)
  line(divider)
  if (sale.partials?.length) {
    for (const r of sale.partials) {
      line('Retur ' + r.quantity + ' x ' + sale.items.find(i => i.product_id === r.product_id)?.name)
      amount('Dikembalikan', r.amount)
    }
    amount('Sisa penjualan', sale.total - sale.partials.reduce((n,r) => n+r.amount,0))
    line(divider)
  }
  line('Terima kasih')
  return lines.join('\n')
}

export function ReceiptActions({ sale }: { sale: SaleReceipt }) {
  const [width, setWidth] = useState(() => localStorage.getItem('lismatrix.paper') === '48' ? 48 : 32)
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState(false)
  const text = receiptText(sale, width)

  async function share() {
    setNotice('')
    try {
      if (!navigator.share) return setNotice('Gunakan Salin dan tempel teks di aplikasi printer.')
      await navigator.share({ text })
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setNotice('Gagal berbagi. Gunakan Salin.')
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setNotice('Struk disalin. Tempel di aplikasi printer.')
    } catch { setNotice('Buka pratinjau dan salin teks secara manual.') }
  }

  function print() {
    const popup = window.open('', '_blank')
    if (!popup) return setNotice('Izinkan jendela cetak atau gunakan Salin.')
    popup.document.title = sale.number
    const content = popup.document.createElement('pre')
    content.style.cssText = 'font: 9pt/1.4 monospace; margin: 0; white-space: pre-wrap'
    content.textContent = text
    popup.document.body.style.margin = '0'
    popup.document.body.appendChild(content)
    popup.addEventListener('afterprint', () => popup.close(), { once: true })
    popup.print()
  }

  return <div className="mt-4 border-t border-neutral-200 pt-4">
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="primary" onClick={share}><Share2 size={16}/>Bagikan struk</button>
      <button type="button" className="flex items-center gap-2 text-brand" onClick={copy}><Copy size={16}/>Salin</button>
      <button type="button" className="flex items-center gap-2 text-brand" onClick={print}><Printer size={16}/>Cetak</button>
    </div>
    <p className="my-3 text-xs text-slate-600">Untuk printer Bluetooth Android, bagikan ke Thermer jika tersedia atau tempel teks struk di aplikasi printer.</p>
    {notice && <p role="status" className="my-2 text-sm">{notice}</p>}
    <details onToggle={e => setPreview(e.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-bold">Pratinjau dan ukuran kertas</summary>
      <label className="my-3">Lebar struk
        <select value={width} onChange={e => { setWidth(Number(e.target.value)); localStorage.setItem('lismatrix.paper', e.target.value) }}>
          <option value="32">58 mm · 32 karakter</option>
          <option value="48">80 mm · 48 karakter</option>
        </select>
      </label>
      {preview && <pre className="overflow-auto bg-neutral-50 p-2 text-xs">{text}</pre>}
    </details>
  </div>
}
