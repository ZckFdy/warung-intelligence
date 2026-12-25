import { useEffect, useState } from 'react'
import { ArrowLeft, RefreshCw } from 'lucide-react'
import { money, read } from './shop'
import './intelligence.css'

type Product = { code: string, name: string }
type Report = {
  today: string
  urgent_count: number
  urgent: (Product & { coverage: number, issue: string | null, buy: number, pack_unit: string, spend: number })[]
  idle_count: number
  idle_capital: number
  idle: (Product & { idle: number, unit: string, capital: number })[]
  receipts: number
  pairs: { left: Product, right: Product, count: number, lift: number }[]
  turnover: {
    start: string, end: string, previous_start: string, history_days: number,
    gross: number | null, previous: number | null, capital: number | null,
    turns: number | null, cogs: number | null
  }
}

const fmt = (n: number) => n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
const day = (s: string) => new Date(s).toLocaleDateString('id-ID', { dateStyle: 'medium', timeZone: 'UTC' })

function Insights({ data: d }: { data: Report }) {
  const t = d.turnover
  const first = d.urgent[0]
  const diff = t.gross === null || t.previous === null ? null : t.gross - t.previous
  return <>
    <section className="brief">
      <p>{day(d.today)} · WIB</p>
      <h2>{first ? 'Cek ' + first.name + ' lebih dulu' : 'Belum ada stok mendesak dari laju penjualan'}</h2>
      <p>{first && <>{fmt(d.urgent_count)} produk sudah habis atau diperkirakan habis dalam kurang dari 3 hari. </>}
        {d.idle_count > 0 ? <>Tunda dulu pembelian {fmt(d.idle_count)} produk tanpa penjualan bersih selama 30 hari.</>
          : 'Belum ada produk yang disarankan untuk ditunda.'}</p>
      {diff !== null && diff < 0 && <a href="#laba">Laba kotor turun {money(-diff)}. Periksa margin produk →</a>}
    </section>
    <div className="db-grid">
      <div className="db-stack">
        <section>
          <div className="db-line"><h2>Segera isi stok</h2><a href="#restock">Rencana belanja →</a></div>
          <p>Prioritas untuk 7 hari berdasarkan laju penjualan maksimal 30 hari dan kemasan pembelian terakhir.</p>
          {!first && <p className="db-row">Periksa stok minimum di rencana belanja, terutama untuk produk baru.</p>}
          {d.urgent.map(i => <div className="db-line db-row" key={i.code}>
            <div><strong>{i.name}</strong><span>{i.code} · {i.coverage === 0 ? 'Stok habis' : i.coverage < 1 ? 'Kurang dari sehari' : 'Cukup sekitar ' + fmt(i.coverage) + ' hari'}</span></div>
            {i.issue ? <b>Periksa {i.issue === 'limit' ? 'batas pembelian' : 'harga beli'}</b>
              : <div><b>{fmt(i.buy)} {i.pack_unit}</b><span>± {money(i.spend)}</span></div>}
          </div>)}
        </section>
        <section>
          <div className="db-line"><h2>Uji penempatan rak</h2><a href="#keranjang">Pola belanja →</a></div>
          <p>{fmt(d.receipts)} struk dalam 90 hari. Coba dekatkan produk yang sering dibeli bersama sebelum memberi diskon.</p>
          {!d.pairs.length && <p className="db-row">Belum ada pasangan yang memenuhi syarat. Buka Pola belanja untuk memeriksa pasangan populer dan cek stok sebelum promosi.</p>}
          {d.pairs.map(i => <div className="db-row" key={JSON.stringify([i.left.code,i.right.code])}>
            <strong>{i.left.name} + {i.right.name}</strong>
            <span>{fmt(i.count)} struk bersama · Lift {fmt(i.lift)}×</span>
          </div>)}
          <details className="db-row"><summary>Cara memilih pasangan</summary>
            <p>Apriori mencari minimal 10 struk bersama dengan lift di atas 1, artinya lebih sering bersama daripada perkiraan acak. Keduanya harus ada di rak, laba kotor positif dalam 30 hari, stok cukup untuk 7 hari dan tanpa risiko sisa kedaluwarsa yang terdeteksi.</p>
          </details>
        </section>
      </div>
      <div className="db-stack">
        <section>
          <h2>Tunda pembelian</h2>
          <p>{money(d.idle_capital)} modal tertahan di {fmt(d.idle_count)} produk. Periksa rak dan tanggal kedaluwarsa.</p>
          {d.idle.map(i => <div className="db-row" key={i.code}>
            <strong>{i.name}</strong><span>{i.code} · {fmt(i.idle)} {i.unit} · {money(i.capital)}</span>
          </div>)}
          <a href="#laba">Lihat laba produk →</a>
        </section>
      </div>
    </div>
    <div className="db-line db-row"><h2>Laba dan perputaran stok</h2><p>{day(t.start)} – {day(t.end)} WIB</p></div>
    {t.gross === null ? <p>Perlu 30 hari penuh sejak mutasi pertama. Saat ini tersedia {t.history_days} hari.</p> : <>
      <div className="db-summary">
        <div>Laba kotor<strong>{money(t.gross)}</strong>
          <span>{diff === null ? 'Perlu 60 hari untuk membandingkan' : diff === 0 ? 'Tetap' :
            (diff < 0 ? 'Turun ' : 'Naik ') + money(Math.abs(diff)) +
            (t.previous && t.previous > 0 ? ' (' + fmt(100*Math.abs(diff)/t.previous) + '%)' : '')}</span></div>
        <div>Rata-rata modal stok<strong>{money(t.capital!)}</strong><span>Estimasi nilai stok akhir hari</span></div>
        <div>Perputaran stok<strong>{t.turns === null ? '—' : fmt(t.turns) + '×'}</strong><span>HPP bersih {money(t.cogs!)}</span></div>
      </div>
      {t.previous !== null && <p>Laba kotor 30 hari sebelumnya sejak {day(t.previous_start)} sebesar {money(t.previous)}.</p>}
      <p>Perputaran membagi HPP bersih dengan rata-rata nilai stok fisik selama 30 hari penuh, memakai biaya rata-rata saat ini. Angka disembunyikan jika modal nol atau HPP negatif.</p>
    </>}
  </>
}

export function Intelligence() {
  const [data, setData] = useState<Report>()
  const [failed, setFailed] = useState(false)
  const [revision, reload] = useState(0)
  useEffect(() => {
    let active = true
    setData(undefined)
    setFailed(false)
    read('intelligence').then(result => { if (active) setData(result) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [revision])
  return <main className="overview intel">
    <a href="#dashboard"><ArrowLeft size={16}/> Dashboard</a>
    <header className="db-line db-tools"><h1>Lismatrix Intelligence</h1>
      <button aria-label="Muat ulang ringkasan" onClick={() => reload(r => r+1)}><RefreshCw size={18}/></button>
    </header>
    {failed ? <section role="alert">Ringkasan gagal dimuat. <button onClick={() => reload(r => r+1)}>Coba lagi</button></section>
      : data ? <Insights data={data}/> : <p role="status">Memeriksa penjualan dan stok…</p>}
  </main>
}
