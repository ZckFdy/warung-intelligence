import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { money } from './shop'

type Line = { code: string; name: string; buy: number; pack_unit: string; factor: number; unit: string; spend: number }
export type Supplier = { id: number; name: string; total: number; lines: Line[] }
export type Offer = { id: number; name: string; price: number; factor: number; pack_unit: string
  cost: number | null; packs: number; lowest: boolean; change: number | null; history: { day: string; rate: number }[] }

const rate = (n: number) => n ? 'Rp' + n.toLocaleString('id-ID', { maximumFractionDigits: 2 }) : 'Tanpa harga'

export function Prices({ offers, selected, unit, saving }: {
  offers: Offer[]; selected?: number; unit: string; saving?: number
}) {
  return <div className="source-prices">
    <strong>Harga beli per {unit}</strong>
    {!!saving && <p>Hemat {money(saving)} untuk kebutuhan penuh dibanding pembelian terakhir.</p>}
    {offers.map(o => <div key={o.id} className="source-row">
      <div><strong>{o.name}</strong>{o.id === selected && <b> · Rekomendasi</b>}
        <p>{money(o.price)} per {o.pack_unit} isi {o.factor} {unit}</p>
        {!!o.packs && <p>{o.cost ? o.packs + ' ' + o.pack_unit + ' · ' + money(o.cost) : 'Perlu dicek'}</p>}
      </div>
      <div><strong>{rate(o.history[0].rate)}</strong>{o.lowest && ' · Termurah per ' + unit}
        {o.change != null && <p>{o.change === 0 ? 'Tetap' : (o.change > 0 ? 'Naik ' : 'Turun ') +
          Math.abs(o.change).toLocaleString('id-ID') + '%'} dari sebelumnya</p>}
        {o.history.map((h, i) => <small key={i}>{h.day.split('-').reverse().join('/')} · {rate(h.rate)}</small>)}
      </div>
    </div>)}
  </div>
}

function quantity(l: Line) {
  return l.buy + ' ' + l.pack_unit + (l.factor > 1 ? ' (isi ' + l.factor + ' ' + l.unit + ')' : '')
}

function Draft({ supplier }: { supplier: Supplier }) {
  const [feedback, setFeedback] = useState('')
  const message = ['Halo ' + supplier.name + ', boleh cek stok dan harga terbaru untuk Lisma Jaya?',
    ...supplier.lines.map(l => '- ' + l.name + ' [' + l.code + '] × ' + quantity(l)),
    'Mohon konfirmasi dulu sebelum diproses. Terima kasih.'].join('\n')
  const link = 'https://wa.me/?text=' + encodeURIComponent(message)
  async function copy() {
    try {
      await navigator.clipboard.writeText(message)
      setFeedback('Tersalin. Tempel di chat pemasok.')
    } catch {
      setFeedback('Pilih teks di atas lalu salin secara manual.')
    }
  }
  return <>
    <div className="source-lines">{supplier.lines.map(l => <div key={l.code}>
      <span>{l.name} · {quantity(l)}</span><strong>{money(l.spend)}</strong>
    </div>)}</div>
    <strong>Estimasi {money(supplier.total)}</strong>
    <textarea readOnly aria-label="Draf WhatsApp" rows={5} value={message} onFocus={e => e.target.select()}/>
    <div className="source-actions">
      <button onClick={copy}>Salin untuk WhatsApp</button>
      {link.length <= 1800 ? <a className="restock-link" target="_blank" rel="noreferrer" href={link}>Buka WhatsApp</a>
        : <p>Daftar panjang. Salin dan tempel ke WhatsApp.</p>}
    </div>
    <p role="status">{feedback}</p>
  </>
}

export function SupplierLists({ groups, saving }: { groups: Supplier[]; saving: number }) {
  const [index, setIndex] = useState(0)
  const supplier = groups[index] || groups[0]
  return <section className="source-panel">
    <div className="db-line"><h2>Belanja per pemasok</h2><strong>Potensi hemat {money(saving)}</strong></div>
    <p>Penghematan dihitung untuk kebutuhan penuh dibanding harga pembelian terakhir, sebelum batas anggaran dan ongkir.</p>
    {supplier ? <details>
      <summary>Daftar sesuai anggaran · {groups.length} pemasok <ChevronDown size={18}/></summary>
      <p>Semua halaman dan filter. Cek harga dan penerima sebelum mengirim sendiri.</p>
      <label>Pilih pemasok<select value={index} onChange={e => setIndex(Number(e.target.value))}>
        {groups.map((s, i) => <option value={i} key={s.id}>{s.name} ({s.lines.length} produk)</option>)}
      </select></label>
      <Draft key={supplier.id} supplier={supplier}/>
    </details> : <p>Belum ada produk yang masuk anggaran.</p>}
  </section>
}
