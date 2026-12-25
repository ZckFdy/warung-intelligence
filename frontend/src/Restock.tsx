import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, ShoppingBasket } from 'lucide-react'
import { money, read } from './shop'
import { Prices, SupplierLists, type Offer, type Supplier } from './SupplierLists'
import './restock.css'

const methods = { rate: 'Rata-rata penjualan', moving: 'Moving Average', linear: 'Linear Regression',
  forest: 'Random Forest', auto: 'Otomatis per produk' }
type Method = keyof typeof methods
type Score = { model: string; units: number; mae: number; wape: number | null }
const groups = {
  all: 'Semua produk', urgent: 'Risiko awal', exposed: 'Masih berisiko', needed: 'Perlu dibeli', buy: 'Daftar belanja', forecast: 'Ada prediksi ML',
  fast: 'Cepat laku', slow: 'Lambat laku', dead: 'Stok mati', unknown: 'Data terbatas',
}
type Group = keyof typeof groups
type Item = {
  after?: number | null; exposed?: boolean
  offers?: Offer[]; supplier_id?: number; supplier_name?: string; saving?: number
  forecast?: { model: string; units: number; scores: Score[] } | null; applied?: string | null
  id: number; code: string; name: string; unit: string; speed: Group
  active: number; sold: number; days: number; usable: number; shelf: number
  expired: number; at_risk: number; minimum: number; coverage: number | null
  target: number; need: number; packs: number; factor: number; pack_unit: string
  price: number | null; issue: string | null; cost: number | null; buy: number; spend: number
}
type Plan = {
  strategy: 'daily' | 'priority'
  suppliers?: Supplier[]; saving: number
  today: string; horizon: number; method: Method; budget: number | null; counts: Record<Group | 'forecast' | 'applied', number>
  estimated: number; spent: number; unresolved: number; remaining: number | null
  total: number; page: number; limit: number; items: Item[]
}
const format = (n: number) => n.toLocaleString('id-ID', { maximumFractionDigits: 2 })
function supply(days: number | null) {
  if (days == null) return 'Belum ada estimasi'
  if (!days) return 'Habis'
  if (days < 1) return 'Kurang dari sehari'
  return 'Sekitar ' + format(days) + ' hari'
}

function Line({ item: p, today, horizon }: { item: Item; today: string; horizon: number }) {
  const end = new Date(today + 'T12:00:00Z')
  if (p.coverage != null && p.coverage <= 365) end.setUTCDate(end.getUTCDate() + Math.floor(p.coverage))
  return <details className="supply-item">
    <summary>
      <span><strong>{p.name}</strong><small>{p.code} / {groups[p.speed]}</small>{p.exposed && <small className="risk-label">Masih berisiko</small>}</span>
      <span><strong>{format(p.usable)} {p.unit}</strong><small>{supply(p.coverage)}</small></span>
      <span><strong>{p.issue ? 'Perlu dicek' : p.buy ? 'Beli ' + p.buy + ' ' + p.pack_unit : p.need ? 'Tertunda' : '—'}</strong>
        <small>{p.need ? 'Butuh ' + p.packs + ' ' + p.pack_unit : 'Tanpa usulan'}</small></span>
      <span><strong>{p.buy ? money(p.spend) : '—'}</strong><ChevronDown size={16}/></span>
    </summary>
    <div className="supply-detail">
      <div><strong>Penjualan</strong>
        <p>{format(p.sold)} {p.unit} terjual dalam {p.days} hari pengamatan. Ada penjualan pada {p.active} hari.</p>
        <p>Rata-rata {format(p.sold / p.days)} {p.unit} per hari.</p>
      </div>
      <div><strong>Stok layak jual</strong>
        <p>Rak {p.shelf}, gudang {p.usable - p.shelf}. Kedaluwarsa {p.expired}. Berisiko tersisa saat kedaluwarsa {p.at_risk}.</p>
        {p.coverage != null && p.coverage > 0 && p.coverage <= 365 &&
          <p>Perkiraan habis {end.toLocaleDateString('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' })}.</p>}
        {p.after != null && <p>Setelah usulan diterima · {supply(p.after)}</p>}
        {p.usable > 0 && !p.shelf && <p>Isi rak dari gudang sebelum membeli lagi.</p>}
      </div>
      <div><strong>Dasar usulan</strong>
        {p.sold > 0 && <p>Metode yang dipakai <strong>{p.applied || methods.rate}</strong></p>}
        {p.sold ? <p>Target {p.target} {p.unit}, termasuk batas minimum {p.minimum}. Kekurangan {p.need} {p.unit}.</p>
          : <p>Belum ada penjualan dalam periode ini. Periksa stok sebelum memutuskan pembelian.</p>}
        {p.issue ? <p>{p.issue === 'missing_cost' ? 'Harga beli belum tersedia atau nol.' : 'Kebutuhan melebihi batas sistem.'}</p>
          : !!p.price && <p>Harga acuan {money(p.price)} per {p.pack_unit} ({p.factor} {p.unit}).</p>}
        {p.packs > p.buy && p.cost != null && <p>Biaya penuh {money(p.cost)}. Anggaran belum cukup.</p>}
      </div>
      {p.forecast && <div className="forecast-results">
        <strong>Perbandingan prediksi {horizon} hari</strong>
        <p>Prediksi dan MAE dalam {p.unit}.</p>
        <table><thead><tr><th>Metode</th><th>Prediksi</th><th>MAE</th><th>WAPE</th></tr></thead>
          <tbody>{p.forecast.scores.map(s => <tr key={s.model} className={s.model === p.applied ? 'font-bold' : ''}>
            <td>{s.model}</td><td>{format(s.units)}</td><td>{format(s.mae)}</td>
            <td>{s.wape == null ? '—' : format(s.wape) + '%'}</td>
          </tr>)}</tbody>
        </table>
        <p>Pilihan otomatis {p.forecast.model}. MAE menunjukkan rata-rata selisih dalam {p.unit} pada tiga periode uji.
          WAPE membandingkan total selisih dengan jumlah terjual. Makin kecil makin baik. Tanda — berarti tidak ada penjualan pada periode uji.</p>
      </div>}
      {!p.forecast && [7, 30].includes(horizon) && <p className="forecast-results">Riwayat produk belum cukup untuk membandingkan model.</p>}
      {!!p.offers?.length && <Prices offers={p.offers} selected={p.supplier_id} unit={p.unit} saving={p.saving}/>}
    </div>
  </details>
}

export function Restock() {
  const [horizon, setHorizon] = useState('7')
  const supportsModel = [7, 30].includes(Number(horizon))
  const [params, setParams] = useState({ strategy: 'daily', method: 'rate', horizon: '7', budget: '', group: 'all' as Group, q: '', page: 1 })
  const [plan, setPlan] = useState<Plan>()
  const [failed, setFailed] = useState(false)
  const jump = useRef(false)
  useEffect(() => {
    if (plan && jump.current) {
      document.getElementById('prioritas')?.scrollIntoView({block: 'center'})
      jump.current = false
    }
  }, [plan])
  const [query, setQuery] = useState('')
  useEffect(() => {
    let active = true
    setPlan(undefined)
    setFailed(false)
    const search = new URLSearchParams({ ...params, page: String(params.page) })
    if (!params.budget) search.delete('budget')
    read('restock?' + search).then(data => { if (active) setPlan(data) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [params])

  function calculate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setParams({ ...params, strategy: String(form.get('strategy')), method: String(form.get('method') || 'rate'), horizon: String(Number(form.get('horizon'))),
      budget: form.get('budget') ? String(Number(form.get('budget'))) : '', page: 1 })
  }

  return <main className="overview catalog supply">
    <header className="db-line"><h1>Rencana belanja</h1><a href="#ml">Evaluasi ML</a><a href="#dashboard">Kembali ke dashboard</a></header>
    <p>Bandingkan prediksi untuk 7 atau 30 hari. Perhitungan ini tidak membuat pesanan.</p>
    <form className="supply-controls" onSubmit={calculate}>
      <label>Target stok (hari)<input name="horizon" type="number" required min="1" max="90" value={horizon} onChange={e => setHorizon(e.target.value)}/></label>
      <label>Anggaran (Rp)<input name="budget" type="number" min="0" max="9007199254740991" placeholder="Tanpa batas"/></label>
      <label>Metode prediksi
        <select name="method" defaultValue="rate" disabled={!supportsModel} key={String(supportsModel)}>
          {Object.entries(methods).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <label>Pembagian modal
        <select name="strategy">
          <option value="daily">Bertahap per hari</option>
          <option value="priority">Penuhi satu per satu</option>
        </select>
      </label>
      <button className="restock-link"><ShoppingBasket size={18}/>Hitung rencana</button>
    </form>
    {failed ? <section role="alert">Rencana gagal dimuat. <button onClick={() => setParams({ ...params })}>Coba lagi</button></section>
      : !plan ? <p role="status">Menghitung kebutuhan…</p> : <>
        <div className="db-line"><h2>Target {plan.horizon} hari</h2>
          <span>Per {plan.today.split('-').reverse().join('/')} WIB</span></div>
        <div className="db-summary">
          <div>Usulan belanja<strong>{money(plan.spent)}</strong><span>{plan.counts.buy} produk sesuai anggaran</span></div>
          <div>Kebutuhan penuh<strong>{money(plan.estimated)}</strong><span>{plan.counts.needed} produk perlu dibeli</span></div>
          <div>Sisa anggaran<strong>{plan.remaining == null ? 'Tanpa batas' : money(plan.remaining)}</strong>
            <span>{plan.budget == null ? 'Anggaran belum diisi' : 'Dari ' + money(plan.budget)}</span></div>
        </div>
        {plan.strategy && <section className="risk-panel">
          <h2>Risiko stok habis dalam {Math.min(3,plan.horizon)} hari</h2>
          <div className="db-line">
            <strong>{plan.counts.urgent} produk sebelum belanja → {plan.counts.exposed} setelahnya</strong>
            <button onClick={() => {
              setQuery('')
              setParams({ ...params, group: 'exposed', q: '', page: 1 })
              jump.current = true
            }} disabled={!plan.counts.exposed}>Lihat yang masih berisiko</button>
          </div>
          <p>{plan.strategy === 'daily'
            ? 'Modal dibagi untuk kebutuhan hari pertama semua produk, lalu hari berikutnya. Tambahan untuk stok minimum dihitung terakhir.'
            : 'Modal memenuhi target satu produk sebelum beralih ke produk berikutnya.'} Stok yang paling cepat habis didahulukan. Jika sama, produk dengan lebih banyak hari penjualan didahulukan.</p>
          <p>Perkiraan menganggap barang langsung tiba. Produk tanpa penjualan terkini tidak dihitung dalam risiko.</p>
        </section>}
        {plan.suppliers && <SupplierLists key={JSON.stringify(params)} groups={plan.suppliers} saving={plan.saving}/>}
        <div className="forecast-note">
          <strong>{methods[plan.method || 'rate']}</strong>
          {[7, 30].includes(plan.horizon) ? <>
            <p>Model tersedia untuk {plan.counts.forecast || 0} produk dan digunakan pada {plan.counts.applied || 0} produk. Buka produk untuk melihat hasil uji.</p>
            <a href="#simulasi">Lihat hasil uji simulasi</a>
            <p>Model memerlukan 180 hari penuh sejak stok awal atau pembelian pertama dan penjualan minimal 7 hari berbeda pada 90 hari pertama dari periode itu. Jika datanya kurang atau prediksi nol, rencana memakai rata-rata penjualan.</p>
          </> : <p>Perbandingan model tersedia untuk target 7 atau 30 hari.</p>}
        </div>
        {!!plan.unresolved && <p role="status">{plan.unresolved} produk perlu dicek dan belum masuk estimasi biaya.</p>}
        <section>
          <h2 id="prioritas">Prioritas pengisian stok</h2>
          <p>Barang yang diperkirakan paling cepat habis didahulukan. Filter hanya mengubah tampilan daftar.</p>
          <form className="supply-search" onSubmit={e => { e.preventDefault(); setParams({ ...params, q: query.trim(), page: 1 }) }}>
            <select aria-label="Filter produk" value={params.group} onChange={e => setParams({ ...params, group: e.target.value as Group, page: 1 })}>
              {(Object.keys(groups) as Group[]).map(k => <option key={k} value={k}>{groups[k]} ({plan.counts[k] ?? 0})</option>)}
            </select>
            <input aria-label="Cari nama atau kode" placeholder="Nama atau kode" maxLength={100} value={query} onChange={e => setQuery(e.target.value)}/>
            <button>Cari</button>
          </form>
          {params.q && <button onClick={() => { setQuery(''); setParams({ ...params, q: '', page: 1 }) }}>Hapus pencarian “{params.q}”</button>}
          {plan.items.length ? <>
            <div className="supply-head"><span>Produk</span><span>Stok dan daya tahan</span><span>Usulan beli</span><span>Biaya</span></div>
            {plan.items.map(p => <Line key={p.id} item={p} today={plan.today} horizon={plan.horizon}/>)}
          </> : <p className="empty">{plan.counts.all ? 'Tidak ada produk yang sesuai.' : 'Tambahkan barang di Katalog untuk mulai.'}</p>}
          {(plan.total > plan.limit || plan.page > 1) && <div className="db-line">
            <button disabled={plan.page === 1} onClick={() => setParams({ ...params, page: plan.page-1 })}>Sebelumnya</button>
            <span>Halaman {plan.page}</span>
            <button disabled={plan.page * plan.limit >= plan.total} onClick={() => setParams({ ...params, page: plan.page+1 })}>Berikutnya</button>
          </div>}
        </section>
        <details className="supply-method">
          <summary>Cara membaca rekomendasi</summary>
          <p>Cepat laku berarti terjual pada minimal 7 hari berbeda, lambat laku pada 1–6 hari. Stok mati berarti pembelian pertama tercatat setidaknya 30 hari kalender lalu, stok layak jual masih ada, dan tidak ada penjualan selama 30 hari terakhir. Selebihnya tanpa penjualan masuk data terbatas.</p>
          <p>Rata-rata memakai hari kalender sejak stok awal atau pembelian pertama, maksimal 30 hari termasuk hari ini. Hari dengan stok kosong tetap dihitung. Perkiraan bisa meleset bila catatan baru sedikit.</p>
          <p>Target mengikuti nilai tertinggi antara perkiraan penjualan dan batas minimum. Sistem mengutamakan batch yang lebih cepat kedaluwarsa dan membulatkan jumlah beli ke kemasan utuh. Dari harga terakhir tiap pemasok, sistem memilih biaya total terendah untuk memenuhi kebutuhan. Anggaran membatasi jumlah kemasan dari pemasok terpilih tanpa mengganti pemasok. Periksa harga, isi kemasan dan waktu kirim pemasok sebelum membeli.</p>
        </details>
      </>}
  </main>
}
