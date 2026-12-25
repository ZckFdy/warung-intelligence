import { useEffect, useState } from 'react'
import { money, read } from './shop'
import './profit.css'

const groups = {
  activity: 'Penjualan dan retur', low: 'Margin rendah', loss: 'Laba negatif',
  idle: 'Stok mati', A: 'Kelas A', B: 'Kelas B', C: 'Kelas C', all: 'Semua produk',
}
type Group = keyof typeof groups
type Amounts = { revenue: number, cogs: number, profit: number, capital: number }
type Product = Amounts & {
  name: string, code: string, qty: number, unit: string, idle: number,
  abc: string | null, margin: number | null, low: boolean
}
type Report = {
  start: string, today: string, counts: Record<Group, number>, totals: Amounts,
  items: Product[], total: number, page: number, limit: number, positive: number
}
const percent = (n: number) => n.toLocaleString('id-ID', { maximumFractionDigits: 2 }) + '%'
const date = (s: string) => new Date(s).toLocaleDateString('id-ID', {dateStyle:'medium', timeZone:'UTC'})

function Entry({ item, idle, positive }: { item: Product, idle: boolean, positive: number }) {
  return <details className="db-row">
    <summary>
      <div><strong>{item.name}</strong><span>{item.code} · {item.abc ? 'Kelas ' + item.abc : 'Tanpa kelas'}</span></div>
      <div className={idle || item.profit >= 0 ? '' : 'negative'}>
        <strong>{money(idle ? item.capital : item.profit)}</strong>
        <span>{idle ? item.idle + ' ' + item.unit : item.margin == null ? 'Margin —' :
          (item.low ? 'Margin rendah ' : 'Margin ') + percent(item.margin)}</span>
      </div>
    </summary>
    <div className="profit-detail">
      <p>Terjual bersih <b>{item.qty} {item.unit}</b></p>
      <p>Omzet <b>{money(item.revenue)}</b></p>
      <p>HPP <b>{money(item.cogs)}</b></p>
      <p>Laba kotor <b>{money(item.profit)}</b></p>
      {item.abc && <p>Kontribusi laba positif <b>{percent(item.profit * 100 / positive)}</b></p>}
      {!!item.idle && <p>Modal stok mati · {item.idle} {item.unit} <b>{money(item.capital)}</b></p>}
    </div>
  </details>
}

export function Profit() {
  const [params, setParams] = useState({ days: '30', threshold: '10', group: 'activity' as Group, q: '', page: 1 })
  const [data, setData] = useState<Report | null>()
  const [query, setQuery] = useState('')
  useEffect(() => {
    let active = true
    setData(undefined)
    const search = new URLSearchParams({ ...params, page: String(params.page) })
    read('profit?' + search).then(result => { if (active) setData(result) })
      .catch(() => { if (active) setData(null) })
    return () => { active = false }
  }, [params])
  function filter(group: Group) {
    setQuery('')
    setParams({ ...params, group, q: '', page: 1 })
  }
  const idle = params.group === 'idle'
  return <main className="overview profit">
    <header className="db-line"><h1>Laba produk</h1><div className="db-line">
      <a href="#keranjang">Pola belanja</a><a href="#dashboard">Dashboard</a><a href="#keuangan">Keuangan</a>
    </div></header>
    <div className="db-tools db-line">
      <div className="db-tabs">{[1,7,30,90].map(n => <button key={n} aria-pressed={+params.days === n}
        onClick={() => setParams({ ...params, days: String(n), page: 1 })}>{n === 1 ? 'Hari ini' : n + ' hari'}</button>)}</div>
      {data && <p>{date(data.start)} – {date(data.today)} WIB</p>}
    </div>
    {data === null ? <section role="alert">Laporan gagal dimuat. <button onClick={() => setParams({ ...params })}>Coba lagi</button></section>
      : !data ? <p role="status">Menghitung laba…</p> : <>
        <div className="db-summary">
          <div>Laba kotor<strong>{money(data.totals.profit)}</strong><span>Sebelum biaya operasional</span></div>
          <div>Omzet bersih<strong>{money(data.totals.revenue)}</strong><span>HPP {money(data.totals.cogs)}</span></div>
          <div>Modal stok mati<strong>{money(data.totals.capital)}</strong><span>{data.counts.idle} produk · 30 hari terakhir</span></div>
        </div>
        <div className="db-grid">
          <section>
            <h2>{idle ? 'Modal tertahan' : 'Laba kotor per produk'}</h2>
            <form className="db-tools db-line" onSubmit={e => {
              e.preventDefault()
              setParams({ ...params, q: query.trim(), page: 1 })
            }}>
              <select aria-label="Kelompok produk" value={params.group} onChange={e => filter(e.target.value as Group)}>
                {(Object.keys(groups) as Group[]).map(k => <option key={k} value={k}>{groups[k]} ({data.counts[k]})</option>)}
              </select>
              <input aria-label="Cari produk" placeholder="Nama atau kode" maxLength={100} value={query} onChange={e => setQuery(e.target.value)}/>
              <button aria-label="Cari">Cari</button>
            </form>
            {params.q && <button onClick={() => filter(params.group)}>Hapus pencarian “{params.q}”</button>}
            <p>{data.total} produk · Ketuk produk untuk melihat rincian. Ringkasan mencakup seluruh katalog.</p>
            {data.items.map(item => <Entry key={item.code} item={item} idle={idle} positive={data.positive}/>)}
            {!data.total && <p>Tidak ada produk yang sesuai.</p>}
            {data.total > data.limit && <div className="db-line db-row">
              <button disabled={data.page === 1} onClick={() => setParams({ ...params, page: data.page-1 })}>Sebelumnya</button>
              <span>{data.page} / {Math.ceil(data.total/data.limit)}</span>
              <button disabled={data.page*data.limit >= data.total} onClick={() => setParams({ ...params, page: data.page+1 })}>Berikutnya</button>
            </div>}
          </section>
          <div className="db-stack">
            <section>
              <h2>Perlu ditinjau</h2>
              <form className="db-tools db-line" onSubmit={e => {
                e.preventDefault()
                const value = new FormData(e.currentTarget).get('threshold')
                setQuery('')
                setParams({ ...params, threshold: String(Number(value)), group: 'low', page: 1, q: '' })
              }}>
                <label>Margin di bawah (%) <input name="threshold" required type="number" min="0" max="100" defaultValue={params.threshold}/></label>
                <button>Terapkan</button>
              </form>
              {(['low','loss','idle'] as const).map(k => <button className="db-line" key={k} onClick={() => filter(k)}>
                {groups[k]} <b>{data.counts[k]}</b>
              </button>)}
              <p>Margin dihitung hanya untuk omzet positif. Retur mengurangi omzet dan HPP pada tanggal pengembalian.</p>
              <p>Stok mati dihitung dari stok layak jual dengan riwayat minimal 30 hari tanpa penjualan bersih selama 30 hari terakhir, dinilai memakai biaya rata-rata saat ini.</p>
            </section>
            <section>
              <h2>Kontribusi laba</h2>
              <p>Produk diurutkan dari laba kotor tertinggi. Kelas A hingga 80% laba positif, B hingga 95%, C sisanya. Produk yang melewati batas tetap di kelas sebelumnya.</p>
              {(['A','B','C'] as const).map(k => <button className="db-line" key={k} onClick={() => filter(k)}>
                Kelas {k} <b>{data.counts[k]} produk</b>
              </button>)}
            </section>
          </div>
        </div>
      </>}
  </main>
}
