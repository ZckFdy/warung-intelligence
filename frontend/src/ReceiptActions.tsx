import { useEffect, useRef, useState } from 'react'
import { printIware } from './iware'
import { Bluetooth, Copy, Printer, Share2 } from 'lucide-react'
import type { SaleReceipt } from './SaleProof'
import { date, money, read } from './shop'

export type Profile = { name: string, address: string, contact: string, footer: string, confirmed: boolean }
const widths = [24, 28, 32, 42, 48]

function receiptText(sale: SaleReceipt, width: number, profile?: Profile, roomy = false, duplicate = false) {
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
  function center(value: string) {
    const start = lines.length
    line(value)
    for (let i = start; i < lines.length; i++) {
      lines[i] = ' '.repeat(Math.floor((width-lines[i].length)/2)) + lines[i]
    }
  }
  const rule = '='.repeat(width)
  if (import.meta.env.MODE === 'practice') center('LATIHAN - DATA FIKTIF')
  center((profile?.name || 'Lismatrix').toUpperCase())
  if (profile?.address) center(profile.address)
  if (profile?.contact) center(profile.contact)
  if (!sale.id) line('|' + '1234567890'.repeat(5).slice(0, width-2) + '|')
  line(rule)
  if (duplicate) center('SALINAN')
  line(sale.id ? 'No. ' + sale.number : sale.number)
  line(date(sale.occurred_at))
  if (sale.cashier) line('Kasir: ' + (sale.cashier === 'owner' ? 'Pemilik' : 'Pendamping'))
  line(divider)
  for (const item of sale.items) {
    if (roomy && item !== sale.items[0]) lines.push('')
    line(item.name)
    amount(item.quantity + ' ' + item.unit + ' x ' + money(item.unit_price), item.subtotal)
  }
  line(rule)
  amount('TOTAL', sale.total)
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
  center(profile?.footer ?? 'Terima kasih')
  center('LISMATRIX')
  return lines.join('\n')
}

export function ReceiptActions({ sale, profile, auto, duplicate }: {
  sale: SaleReceipt, profile?: Profile, auto?: () => void, duplicate?: boolean
}) {
  const [loaded, setLoaded] = useState<Profile | null>()
  useEffect(() => {
    if (!sale.id) return
    let active = true
    read('store').then(data => { if (active) setLoaded(data) }).catch(() => { if (active) setLoaded(null) })
    return () => { active = false }
  }, [sale.id])
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem('lismatrix.paper'))
    return widths.includes(saved) ? saved : 32
  })
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState(false)
  const [feed,setFeed] = useState(() => {
    const value = Number(localStorage.getItem('lismatrix.feed'))
    return [3,5,7].includes(value) ? value : 5
  })
  const [roomy,setRoomy] = useState(() => localStorage.getItem('lismatrix.roomy') === 'true')
  const text = receiptText(sale, width, profile ?? loaded ?? undefined, roomy, duplicate)
  const attempted = useRef(false)

  const [sending, setSending] = useState(false)
  useEffect(() => {
    if (!auto || loaded === undefined || attempted.current || duplicate) return
    attempted.current = true
    if (loaded) void direct(true).finally(auto)
    else auto()
  }, [auto, loaded, duplicate])

  async function direct(automatic = false) {
    if (sending) return
    setSending(true)
    setNotice('')
    try {
      setNotice(await printIware(receiptText(sale, Math.min(width, 32), profile ?? loaded ?? undefined, roomy, duplicate), feed, automatic))
    } finally { setSending(false) }
  }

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
    {auto && loaded === undefined && <p>Menyiapkan struk otomatis…</p>}
    {loaded === null && <p>Profil gagal dimuat. Cetak manual memakai nama Lismatrix.</p>}
    <fieldset disabled={sending || (!!sale.id && loaded === undefined)} className="flex flex-wrap items-center gap-3">
      <button type="button" className="primary" onClick={() => direct()}><Bluetooth size={16}/>{sending ? 'Mengirim…' : 'Cetak iWare'}</button>
      <button type="button" className="flex items-center gap-2 text-brand" onClick={share}><Share2 size={16}/>Bagikan struk</button>
      <button type="button" className="flex items-center gap-2 text-brand" onClick={copy}><Copy size={16}/>Salin</button>
      <button type="button" className="flex items-center gap-2 text-brand" onClick={print}><Printer size={16}/>Cetak</button>
    </fieldset>
    <p className="my-3 text-xs text-slate-600">iWare ZJ-5809 · 58 mm · {Math.min(width,32)} karakter. {width > 32 && 'Cetak iWare memakai maksimal 32 karakter. '}Jika Bluetooth langsung tidak tersedia, bagikan atau salin ke aplikasi printer.</p>
    {notice && <p role="status" className="my-2 text-sm">{notice}</p>}
    <details onToggle={e => setPreview(e.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-bold">Pratinjau dan ukuran kertas</summary>
      <label className="my-3">Lebar struk
        <select disabled={sending} value={width} onChange={e => { setWidth(Number(e.target.value)); localStorage.setItem('lismatrix.paper', e.target.value) }}>
          {widths.map(n => <option key={n} value={n}>{n} karakter{n === 32 ? ' · coba untuk 58 mm' : n === 48 ? ' · coba untuk 80 mm' : ''}</option>)}
        </select>
      </label>
      <label className="my-3">Ruang sobek iWare
        <select disabled={sending} value={feed} onChange={e => {setFeed(+e.target.value); localStorage.setItem('lismatrix.feed',e.target.value)}}>
          {[3,5,7].map(n => <option key={n} value={n}>{n} baris</option>)}
        </select>
      </label>
      <label className="my-3">Jarak antarproduk
        <select disabled={sending} value={String(roomy)} onChange={e => {setRoomy(e.target.value==='true'); localStorage.setItem('lismatrix.roomy',e.target.value)}}>
          <option value="false">Rapat</option><option value="true">Satu baris kosong</option>
        </select>
      </label>
      {preview && <pre className="overflow-auto bg-neutral-50 p-2 text-xs">{text}</pre>}
    </details>
  </div>
}
