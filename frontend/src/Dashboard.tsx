import { useState } from 'react'
import { Bell, CircleDollarSign, ReceiptText, Wallet } from 'lucide-react'
import benchmark from './forecast-demo.json'
import data from './simulation.json'
import { money } from './shop'
import './dashboard.css'

const names = 'Jan Feb Mar Apr Mei Jun Jul Agu Sep Okt Nov Des'.split(' ')
const number = (value: number) => value.toLocaleString('id-ID')

export function Dashboard() {
  const [volume, setVolume] = useState(false)
  const [example, setExample] = useState(0)
  const [days, setDays] = useState<7 | 30>(7)
  const evaluation = benchmark[volume ? 'volume' : 'regular'][days]
  const product = evaluation.examples[example]
  const [index, setIndex] = useState(11)
  const [more, setMore] = useState(false)
  const { months, low, reminders } = volume ? data.volume : data.regular
  const current = months[index]
  const result = current.revenue - current.cogs - current.expenses
  const cards = [
    ['Omzet', current.revenue, CircleDollarSign],
    ['Biaya operasional', current.expenses, ReceiptText],
    ['Hasil operasional', result, Wallet],
  ] as const
  const start = index < 6 ? 0 : 6
  const period = months.slice(start, start + 6)
  const ceiling = Math.ceil(Math.max(...period.map(m => m.revenue)) / 10_000_000) * 10
  const available = (5000 - low) / 50
  return <main className="dashboard">
      <header>
        <div><a className="text-brand font-bold underline" href="#dashboard">Kembali ke data toko</a><br/><small>SIMULASI · 2026</small><h1>Dashboard</h1></div>
        <select aria-label="Skenario" value={Number(volume)} onChange={e => setVolume(e.target.value === '1')}>
          <option value="0">Reguler · 30 struk/hari</option><option value="1">Uji beban · 100.000 struk</option>
        </select>
      </header>
      <div className="lx-layout">
        <div className="lx-stack">
          <section>
            <div className="lx-line"><h3>{number(current.receipts)} transaksi</h3>
              <select aria-label="Bulan laporan" value={index} onChange={e => setIndex(Number(e.target.value))}>
                {names.map((name, i) => <option key={name} value={i}>{name} 2026</option>)}
              </select>
            </div>
            <div className="lx-cards">{cards.map(([title, amount, Icon]) =>
              <div key={title}><Icon size={19}/>{title}<strong>{money(amount)}</strong></div>)}</div>
            <p>HPP {money(current.cogs)} · Laba kotor {money(current.revenue - current.cogs)}</p>
          </section>
          <section>
            <h3>Perbandingan bulanan</h3>
            <p><b>● Omzet</b>　<span>● HPP</span>　·　juta rupiah</p>
            <div className="lx-bars">
              <div className="lx-scale">{[1, .75, .5, .25, 0].map(n => <span key={n}>{number(n * ceiling)}</span>)}</div>
              {period.map((m,i) => <button key={i} aria-pressed={index === start+i}
                onClick={() => setIndex(start+i)} title={money(m.revenue) + ' / ' + money(m.cogs)}>
                {[m.revenue,m.cogs].map((value,j) => <i key={j} style={{height: value / (ceiling * 10000) + '%'}}/>)}
                <span>{names[start+i]}</span>
              </button>)}
            </div>
          </section>
          <section aria-label="Uji prediksi simulasi">
            <div className="lx-line"><h3>Uji prediksi penjualan</h3>
              <select aria-label="Periode prediksi simulasi" value={days} onChange={e => setDays(Number(e.target.value) as 7 | 30)}>
                <option value="7">7 hari</option><option value="30">30 hari</option>
              </select></div>
            <p>{evaluation.eligible} dari 5.000 produk lolos syarat riwayat. Pengujian dimulai 2 Desember 2026 dengan data simulasi.</p>
            <table><thead><tr><th>Metode</th><th>MAE (pak)</th><th>WAPE</th></tr></thead>
              <tbody>{evaluation.scores.map(s => <tr key={s.model}>
                <td>{s.model === 'Selected' ? 'Otomatis per produk' : s.model}</td>
                <td>{number(s.mae)}</td><td>{number(s.wape)}%</td>
              </tr>)}</tbody>
            </table>
            <p>MAE adalah rata-rata selisih per produk. WAPE adalah total selisih dibagi total penjualan. Makin kecil makin baik.</p>
            <div className="mt-5 border-t pt-4">
              <label className="grid gap-2 font-bold">Contoh produk simulasi
                <select className="w-full min-w-0" value={example} onChange={e => setExample(Number(e.target.value))}>
                  {evaluation.examples.map((p,i) => <option value={i} key={i}>{p.name}</option>)}
                </select>
              </label>
              <p>Terjual dalam {days} hari <b>{number(product.actual)} pak</b></p>
              <table><thead><tr><th>Metode</th><th>Prediksi (pak)</th><th>Selisih absolut</th></tr></thead>
                <tbody>{evaluation.scores.map((s,i) => {
                  const units = product.units[i] ?? product.selected
                  return <tr key={s.model}><td>{s.model === 'Selected' ? 'Otomatis per produk' : s.model}</td>
                    <td>{number(units)}</td><td>{number(Math.abs(product.actual - units))}</td></tr>
                })}</tbody>
              </table>
            </div>
          </section>
          <section>
            <div className="lx-line"><h3>Stok akhir tahun</h3>
              <button onClick={() => setMore(!more)}>{more ? 'Ringkas' : 'Lihat 10'}</button></div>
            <p>Contoh pengisian hingga 6 pak per produk</p>
            <table><thead><tr><th>Produk</th><th>Sisa</th><th>Tambah</th><th>Biaya</th></tr></thead>
              <tbody>{reminders.slice(0, more ? 10 : 4).map(p =>
                <tr key={p.name}><td>{p.name}</td><td>{p.left}</td><td>{6-p.left}</td><td>{money((6-p.left)*p.cost)}</td></tr>)}</tbody>
            </table>
          </section>
        </div>
        <div className="lx-stack">
          <section>
            <h3>Stok aman</h3>
            <div className="lx-ring" style={{background: 'conic-gradient(#d51b32 ' + available + '%, #ffe4e8 0)'}}>
              <strong>{number(available)}%</strong>
            </div>
            <p>{number(5000-low)} dari 5.000 produk memiliki lebih dari 5 pak per 31 Desember.</p>
          </section>
          <section>
            <div className="lx-line"><h3>Pengingat</h3><Bell size={19}/></div>
            <p>{number(low)} produk menipis atau habis pada akhir tahun.</p>
            {reminders.slice(0,3).map(p => <div className="lx-alert" key={p.name}>{p.name}<b>{p.left ? p.left + ' pak' : 'Habis'}</b></div>)}
          </section>
          <section><h3>Mode latihan</h3><p>Angka simulasi terpisah dari kasir. Transaksi di menu lain tidak mengubah dashboard ini.</p></section>
        </div>
      </div>
  </main>
}
