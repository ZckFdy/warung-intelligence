import { useEffect, useState } from 'react'
import { read } from './shop'
import './baskets.css'

type Product = { name: string, code: string, receipts: number }
type Pair = { left: Product, right: Product, count: number, support: number, lift: number, forward: number, reverse: number }
type Report = { start: string, today: string, receipts: number, multi: number, total: number, limit: number, items: Pair[] }
const fmt = (n: number) => n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
const pct = (n: number) => fmt(n*100) + '%'
const day = (s: string) => new Date(s).toLocaleDateString('id-ID', { dateStyle: 'medium', timeZone: 'UTC' })

function PairRow({ pair: p }: { pair: Pair }) {
  const { left: a, right: b } = p
  return <details className="db-row">
    <summary>
      <div><strong>{a.name} + {b.name}</strong>
        <span>{a.code} + {b.code} · {fmt(p.count)} struk bersama</span>
      </div>
      <div>Lift {fmt(p.lift)}×<span>Support {pct(p.support)}</span></div>
    </summary>
    <div className="basket-info">
      <b>Confidence dua arah</b>
      <p>Dari {fmt(a.receipts)} struk berisi {a.name}, <b>{pct(p.forward)}</b> juga memuat {b.name}.</p>
      <progress aria-label={a.code + ' ke ' + b.code} value={p.forward} max={1}/>
      <p>Dari {fmt(b.receipts)} struk berisi {b.name}, <b>{pct(p.reverse)}</b> juga memuat {a.name}.</p>
      <progress aria-label={b.code + ' ke ' + a.code} value={p.reverse} max={1}/>
      <p>{p.lift > 1 ? 'Pasangan ini muncul lebih sering dari perkiraan jika pembelian terpisah. Coba uji penempatan rak berdekatan dan pantau laba.'
        : 'Pasangan ini belum menunjukkan hubungan positif. Periksa pasangan lain sebelum memilih paket promo.'}</p>
      {p.count < 10 && <p><b>Kurang dari 10 struk bersama.</b> Periksa periode yang lebih panjang sebelum mengambil keputusan.</p>}
    </div>
  </details>
}

export function Baskets() {
  const [params, setParams] = useState({days:'90', minimum:'5', q:'', order:'count', page:1})
  const [data, setData] = useState<Report | null>()
  useEffect(() => {
    let active = true
    setData(undefined)
    const search = new URLSearchParams({...params, page:String(params.page)})
    read('baskets?' + search).then(d => { if (active) setData(d) })
      .catch(() => { if (active) setData(null) })
    return () => { active = false }
  }, [params])

  return <main className="overview baskets">
    <header className="db-line"><h1>Pola belanja</h1><div className="db-line">
      <a href="#dashboard">Dashboard</a><a href="#laba">Laba produk</a>
    </div></header>
    <p>Temukan dua produk yang sering muncul di struk yang sama.</p>
    <form className="db-tools" onSubmit={e => {
      e.preventDefault()
      const form = new FormData(e.currentTarget)
      setParams({days:String(form.get('days')), minimum:String(Number(form.get('minimum'))),
        q:String(form.get('q')).trim(), order:String(form.get('order')), page:1})
    }}>
      <label>Periode<select name="days" defaultValue="90">{[7,30,90,180].map(n => <option key={n} value={n}>{n} hari</option>)}</select></label>
      <label>Min. struk bersama<input type="number" name="minimum" required min="1" max="1000000" defaultValue="5"/></label>
      <label>Produk<input name="q" placeholder="Nama atau kode" maxLength={100}/></label>
      <label>Urutkan<select name="order">
        <option value="count">Paling sering</option><option value="lift">Lift tertinggi</option><option value="forward">Confidence tertinggi</option>
      </select></label>
      <button className="restock-link">Analisis</button>
    </form>
    {data === null ? <section role="alert">Analisis gagal dimuat. <button onClick={() => setParams({...params})}>Coba lagi</button></section>
      : !data ? <p role="status">Menghitung pasangan…</p> : <>
        <p>{day(data.start)} – {day(data.today)} WIB · Minimal {params.minimum} struk bersama {params.q && '· ' + params.q}</p>
        <div className="db-summary">
          <div>Pasangan ditemukan<strong>{fmt(data.total)}</strong><span>Sesuai filter</span></div>
          <div>Seluruh struk<strong>{fmt(data.receipts)}</strong><span>Setelah koreksi</span></div>
          <div>Struk multiproduk<strong>{fmt(data.multi)}</strong><span>Minimal dua produk berbeda</span></div>
        </div>
        <div className="db-grid">
          <section>
            <h2>Sering dibeli bersama</h2>
            {!data.total ? <p>{!data.multi ? 'Belum ada struk dengan dua produk berbeda dalam periode ini.' : 'Tidak ada pasangan yang sesuai. Coba turunkan minimal struk atau ubah pencarian.'}</p>
              : <p>Ketuk pasangan untuk melihat peluang pembelian dari dua arah.</p>}
            {data.items.map(p => <PairRow key={JSON.stringify([p.left.code,p.right.code])} pair={p}/>)}
            {data.total > data.limit && <div className="db-row db-line">
              <button disabled={params.page === 1} onClick={() => setParams({...params,page:params.page-1})}>Sebelumnya</button>
              <span>{params.page} / {Math.ceil(data.total/data.limit)}</span>
              <button disabled={params.page*data.limit >= data.total} onClick={() => setParams({...params,page:params.page+1})}>Berikutnya</button>
            </div>}
          </section>
          <section>
            <h2>Membaca hasil Apriori</h2>
            <p><b>Support</b> adalah persentase seluruh struk yang memuat kedua produk.</p>
            <p><b>Confidence</b> menunjukkan seberapa sering produk kedua ikut dibeli saat produk pertama dibeli. Produk yang dicari tampil pertama. Jika keduanya cocok, arah dengan confidence lebih tinggi tampil pertama.</p>
            <p><b>Lift</b> di atas 1 berarti pasangan muncul lebih sering daripada perkiraan jika kedua pembelian independen. Nilai tinggi dari sedikit struk mudah berubah.</p>
            <p>Satu produk dihitung sekali per struk. Pembatalan, produk yang diretur penuh, dan struk kosong dikeluarkan. Pencarian tidak mengubah dasar perhitungan.</p>
          </section>
        </div>
      </>}
  </main>
}
