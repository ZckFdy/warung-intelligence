import { useEffect, useState } from 'react'
import { ArrowRight, RefreshCw, ArrowUpRight, ArrowDownRight } from 'lucide-react'
import { money, read } from './shop'
import './overview.css'

type Period = 'day' | 'week' | 'month'
type Point = { start: string; end: string; receipts: number; revenue: number; profit: number; cogs: number; expenses: number; loss: number }
type Product = { id: number; name: string; code: string; unit: string }
type Ranked = Product & { receipts: number; qty: number; revenue: number }
type Alert = Product & { usable: number; minimum_stock: number; expired: number; soon: number; expiry: string }
type Overview = {
  series: Point[]; period: Period; today: string; best: Ranked[]; slow: Ranked[]
  balances: { receivable: number; payable: number }
  total: number; low_count: number; expiry_count: number; low: Alert[]; expiry: Alert[]
}
const periods = { day: 'Harian', week: 'Mingguan', month: 'Bulanan' }
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format()
const short = (iso: string, year = false) => new Date(iso + 'T12:00:00').toLocaleDateString('id-ID',
  { day: 'numeric', month: 'short', year: year ? 'numeric' : undefined })
const range = (p: Point) => (p.start === p.end ? '' : short(p.start) + ' – ') + short(p.end, true)
const compact = (v: number) => v.toLocaleString('id-ID', { notation: 'compact', maximumFractionDigits: 1 })

function Trend({ data }: { data: Overview }) {
  const [index, select] = useState(6)
  const values = data.series.flatMap(p => [p.revenue, p.profit])
  const high = Math.max(0, ...values)
  const low = Math.min(0, ...values)
  const span = high - low || 1
  const zero = -low / span * 100
  const point = data.series[index]
  return <section className="trend">
    <div className="db-line"><h2>Tren penjualan</h2><div className="legend"><span>Omzet</span><span>Hasil operasional</span></div></div>
    {high === low ? <p className="empty">Belum ada omzet atau hasil operasional dalam tujuh periode ini.</p> :
      <div className="plot">
        <div className="ticks">{[1, .5, 0].map(n => <span key={n}>{compact(low + span * n)}</span>)}</div>
        <div className="columns">
          <div className="baseline" style={{ bottom: zero + '%' }}/>
          {data.series.map((p, i) => <button key={p.start} aria-pressed={index === i} onClick={() => select(i)}
            aria-label={range(p) + ', omzet ' + money(p.revenue) + ', hasil ' + money(p.profit)}>
            {[p.revenue, p.profit].map((v, j) => <i key={j} style={{
              bottom: (zero + Math.min(0, v) / span * 100) + '%', height: Math.abs(v) / span * 100 + '%',
            }}/>)}
            <span>{data.period === 'month' ? short(p.start).split(' ')[1] : short(p.start)}</span>
          </button>)}
        </div>
      </div>}
    <div className="chart-detail" aria-live="polite"><strong>{range(point)}</strong>
      <span>Omzet {money(point.revenue)}</span><span>Hasil {money(point.profit)}</span></div>
  </section>
}

function Results({ data }: { data: Overview }) {
  const [slow, setSlow] = useState(false)
  const [expiry, setExpiry] = useState(false)
  const list = slow ? data.slow : data.best
  const alerts = expiry ? data.expiry : data.low
  const current = data.series[6], last = data.series[5]
  const safe = data.total - data.low_count
  const ratio = data.total ? Math.round(safe * 100 / data.total) : 0
  return <>
    <div className="db-line period-title">
      <h2>{range(current)}</h2><span>Dibandingkan dengan {range(last)}</span>
    </div>
    <div className="db-summary">
      {([['Omzet', 'revenue'], ['Hasil operasional', 'profit'], ['Transaksi', 'receipts']] as const).map(([label, key]) => {
        const delta = current[key] - last[key]
        const format = (n: number) => key === 'receipts' ? n.toLocaleString('id-ID') : money(n)
        return <div key={key}>{label}<strong>{format(current[key])}</strong>
          <span className={delta < 0 ? 'down' : delta > 0 ? 'up' : ''}>
            {delta !== 0 && (delta > 0 ? <ArrowUpRight size={16}/> : <ArrowDownRight size={16}/>)}
            {delta ? (delta > 0 ? 'Naik ' : 'Turun ') + format(Math.abs(delta)) : 'Tetap'}
          </span></div>
      })}
    </div>
    <div className="db-grid">
      <div className="db-stack">
        <Trend data={data}/>
        <section>
          <div className="db-line"><h2>Produk terjual</h2>
            <select aria-label="Urutan produk" value={slow ? 'slow' : 'best'} onChange={e => setSlow(e.target.value === 'slow')}>
              <option value="best">Terlaris</option><option value="slow">Jarang dibeli</option>
            </select></div>
          <p>Diurutkan berdasarkan jumlah struk pada periode pilihan.</p>
          {list.length ? <table><thead><tr><th>Produk</th><th>Struk</th><th>Omzet</th></tr></thead>
            <tbody>{list.map(p => <tr key={p.id}><td><strong>{p.name}</strong><span>{p.code} / {p.qty.toLocaleString('id-ID')} {p.unit}</span></td>
              <td>{p.receipts}</td><td>{money(p.revenue)}</td></tr>)}</tbody></table>
            : <p className="empty">Belum ada {slow ? 'produk dengan stok atau penjualan' : 'penjualan'} pada periode ini.</p>}
        </section>
        <section><div className="db-line"><h2>Perhitungan hasil</h2><a href="#keuangan">Keuangan</a></div>
          {([['Laba kotor', current.revenue - current.cogs], ['Biaya operasional', current.expenses],
            ['Kerugian stok', current.loss], ['Hasil operasional', current.profit]] as const).map(([label, value]) =>
              <div className="db-line db-row" key={label}>{label}<strong>{money(value)}</strong></div>)}
        </section>
      </div>
      <div className="db-stack">
        <section><div className="db-line"><h2>Stok saat ini</h2><a href="#katalog">Katalog</a></div>
          {data.total ? <>
            <div className="db-ring" style={{ background: 'conic-gradient(var(--color-brand) ' + ratio + '%, var(--color-blush) 0)' }}>
              <strong>{ratio}%</strong>
            </div>
            <p>{safe} dari {data.total} produk di atas batas minimum, setelah stok kedaluwarsa dikeluarkan.</p>
          </> : <p>Tambahkan produk di Katalog untuk memantau stok.</p>}
          <div className="db-tabs">{['Menipis', 'Masa simpan'].map((name, i) =>
            <button key={name} aria-pressed={expiry === !!i} onClick={() => setExpiry(!!i)}>
              {name} {i ? data.expiry_count : data.low_count}</button>)}</div>
          {expiry && <p>Sudah kedaluwarsa atau tersisa hingga 30 hari.</p>}
          {!alerts.length && <p>Tidak ada peringatan.</p>}
          {alerts.map(p => <div className="db-row" key={p.id}><strong>{p.name}</strong>
            <span>{expiry ? short(p.expiry, true) + ' / ' + p.expired + ' kedaluwarsa, ' + p.soon + ' mendekati'
              : 'Sisa ' + p.usable + ' ' + p.unit + ', minimum ' + p.minimum_stock}</span></div>)}
        </section>
        <section><h2>Saldo saat ini</h2>
          <div className="db-line db-row">Piutang pelanggan<strong>{money(data.balances.receivable)}</strong></div>
          <div className="db-line db-row">Utang pemasok<strong>{money(data.balances.payable)}</strong></div>
          <a href="#keuangan">Buka keuangan</a>
        </section>
      </div>
    </div>
  </>
}

export function Dashboard() {
  const [period, setPeriod] = useState<Period>('day')
  const [anchor, setAnchor] = useState('')
  const [data, setData] = useState<Overview>()
  const [failed, setFailed] = useState(false)
  const [revision, reload] = useState(0)
  useEffect(() => {
    let active = true
    setData(undefined)
    setFailed(false)
    read('dashboard?period=' + period + (anchor ? '&anchor=' + anchor : ''))
      .then(result => { if (active) setData(result) }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [period, anchor, revision])
  return <main className="overview">
    <header className="db-line"><h1>Dashboard</h1><div className="db-line"><a href="#keranjang">Pola belanja</a><a href="#laba">Laba produk</a><a href="#ml">Evaluasi ML</a><a href="#simulasi">Buka simulasi</a>
      <a className="restock-link" href="#restock">Rencana belanja</a></div></header>
    <a className="intel-link" href="#intelligence"><div><strong>Lismatrix Intelligence</strong>
      <span>Prioritas stok hari ini, ide promo, dan perputaran modal</span></div><ArrowRight size={19}/></a>
    <div className="db-line db-tools">
      <div className="db-tabs">{(Object.keys(periods) as Period[]).map(k =>
        <button key={k} aria-pressed={period === k} onClick={() => setPeriod(k)}>{periods[k]}</button>)}</div>
      <div className="db-line"><input aria-label="Tanggal acuan WIB" type="date" min="0002-01-01"
        max={data?.today || today()} value={anchor || data?.today || today()} onChange={e => setAnchor(e.target.value)}/>
        <button aria-label="Muat ulang dashboard" onClick={() => reload(r => r + 1)}><RefreshCw size={18}/></button>
      </div>
    </div>
    {failed ? <section role="alert">Data toko gagal dimuat. <button onClick={() => reload(r => r + 1)}>Coba lagi</button></section>
      : data ? <Results data={data}/> : <p role="status">Memuat data toko…</p>}
  </main>
}
