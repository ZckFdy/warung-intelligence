import { useEffect, useState } from 'react'
import { apiFetch } from './shop'
import './evaluation.css'

type Product = { name: string, code: string, unit: string }
type Item = Product & {
  model: string, calendar: number[], rmse: number[],
  scores: { model: string, units: number, mae: number, wape: number | null }[],
  windows: { actual: number, predicted: number[] }[]
}
type Report = {
  through: string, horizon: number, monitored: number, total: number,
  periods: { start: string, end: string }[], items: Item[],
  declines: (Product & { before: number, recent: number, drop: number })[]
}
const fmt = (n: number) => n.toLocaleString('id-ID')
const day = (iso: string) => new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function Comparison({ item, report }: { item: Item, report: Report }) {
  const [model, choose] = useState(item.model)
  const index = item.scores.findIndex(s => s.model === model)
  const score = item.scores[index]
  const peak = Math.max(1, ...item.windows.flatMap(w => [w.actual, w.predicted[index]]))
  return <>
    <section>
      <div className="db-line"><h2>Aktual dan prediksi</h2>
        <select aria-label="Model" value={model} onChange={e => choose(e.target.value)}>
          {item.scores.map(s => <option key={s.model}>{s.model}</option>)}
        </select>
      </div>
      <p>Penjualan bersih dalam {item.unit} · 3 periode uji, masing-masing {report.horizon} hari</p>
      <div className="legend"><span>Aktual</span><span>Prediksi</span></div>
      {item.windows.map((w, i) => <div className="ml-period" key={report.periods[i].start}>
        <b>{day(report.periods[i].start)} – {day(report.periods[i].end)}</b>
        {[w.actual, w.predicted[index]].map((v, j) => <div key={j}>
          <i style={{ width: v / peak * 100 + '%' }}/>
          <span><span className="sr-only">{j ? 'Prediksi' : 'Aktual'} </span>{fmt(v)}</span>
        </div>)}
      </div>)}
      <div className="db-row">Perkiraan {report.horizon} hari ke depan <strong>{fmt(score.units)} {item.unit}</strong>
        <span>Pilihan otomatis · {item.model}. Mengganti model di sini hanya mengubah tampilan.</span>
      </div>
    </section>
    <section>
      <h2>Galat per model</h2>
      <table><thead><tr><th>Model</th><th>MAE</th><th>RMSE</th><th>WAPE</th></tr></thead>
        <tbody>{item.scores.map((s,i) => <tr key={s.model} className={i === index ? 'ml-selected' : ''}>
          <td>{s.model}</td><td>{fmt(s.mae)}</td><td>{fmt(item.rmse[i])}</td><td>{s.wape === null ? '—' : fmt(s.wape) + '%'}</td>
        </tr>)}</tbody>
      </table>
      <p>Lebih kecil lebih baik. MAE mengukur rata-rata selisih absolut. RMSE memberi bobot lebih besar pada kesalahan besar. WAPE membandingkan total selisih absolut dengan total aktual dan kosong jika aktual nol.</p>
      <p>Sistem memilih MAE terendah pada tiga periode di atas. Jika seluruh aktual nol, sistem memakai Moving Average. Hasil ini belum diuji pada periode terpisah.</p>
    </section>
    <section>
      <h2>Apakah pola kalender membantu?</h2>
      <p>MAE harian ({item.unit}) selama 28 hari terakhir. Tiap perkiraan memakai 56 hari sebelumnya.</p>
      {['Semua hari', 'Hari yang sama tiap pekan', 'Fase gajian yang sama'].map((label,i) =>
        <div className="db-row db-line" key={label}>{label}<strong>{fmt(item.calendar[i])}</strong></div>)}
      <p>Asumsi gajian tanggal 25–5, di luar gajian tanggal 6–24. Eksperimen ini tidak mengubah rencana belanja.</p>
    </section>
  </>
}

export function Evaluation() {
  const [horizon, setHorizon] = useState(7)
  const [code, select] = useState('')
  const [limit, show] = useState(5)
  const [retry, refresh] = useState(0)
  const [report, setReport] = useState<Report | null>()
  useEffect(() => {
    const controller = new AbortController()
    setReport(undefined)
    apiFetch('/api/v1/evaluation?horizon=' + horizon, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]), cache: 'no-store',
    }).then(res => {
      if (!res.ok) throw new Error()
      return res.json()
    }).then(data => { if (!controller.signal.aborted) setReport(data) })
      .catch(() => { if (!controller.signal.aborted) setReport(null) })
    return () => controller.abort()
  }, [horizon, retry])
  const item = report?.items.find(p => p.code === code) ?? report?.items[0]
  return <main className="overview ml">
    <header className="db-line"><h1>Evaluasi ML</h1><div className="db-line">
      <a href="#dashboard">Dashboard</a><a href="#restock">Rencana belanja</a>
    </div></header>
    <div className="db-line db-tools">
      <div className="db-tabs">{[7,30].map(n => <button key={n} aria-pressed={n === horizon} onClick={() => setHorizon(n)}>{n} hari</button>)}</div>
      {report && <p>Data sampai {day(report.through)} {report.through.slice(0,4)} WIB</p>}
    </div>
    {!report ? report === null ? <section role="alert">Evaluasi gagal dimuat. <button onClick={() => refresh(retry+1)}>Coba lagi</button></section>
      : <p role="status">Menghitung hasil uji…</p> : <>
      <div className="db-summary">
        <div>Siap diuji<strong>{fmt(report.items.length)}</strong><span>dari {fmt(report.total)} produk</span></div>
        <div>Dipantau<strong>{fmt(report.monitored)}</strong><span>riwayat minimal 56 hari</span></div>
        <div>Penjualan turun<strong>{fmt(report.declines.length)}</strong><span>dibanding 28 hari sebelumnya</span></div>
      </div>
      <div className="db-grid">
        <div className="db-stack">
          <section>
            {item ? <label>Produk
              <select value={item.code} onChange={e => select(e.target.value)}>
                {report.items.map(p => <option key={p.code} value={p.code}>{p.name} · {p.code}</option>)}
              </select>
            </label> : <h2>Belum ada produk yang siap diuji</h2>}
            <p>Model perlu riwayat stok 180 hari dengan penjualan pada minimal 7 hari berbeda dalam 90 hari pertama. Retur mengurangi penjualan pada tanggal transaksi asal.</p>
          </section>
          {item && <Comparison key={item.code + ':' + horizon} item={item} report={report}/>}
        </div>
        <section>
          <h2>Penjualan menurun</h2>
          <p>Turun minimal 20% dalam 28 hari terakhir, dengan minimal 10 unit terjual pada 28 hari sebelumnya. Periksa juga apakah stok sempat habis.</p>
          {!report.declines.length && <p>Belum ada produk yang memenuhi kriteria.</p>}
          {report.declines.slice(0,limit).map(p => <div key={p.code} className="db-row">
            <b>{p.name}</b><span>{p.code} · {fmt(p.before)} → {fmt(p.recent)} {p.unit}</span>
            <strong>Turun {fmt(p.drop)}%</strong>
          </div>)}
          {limit < report.declines.length && <button onClick={() => show(limit+10)}>Tampilkan lagi</button>}
        </section>
      </div>
    </>}
  </main>
}
