import { useState } from 'react'
import { Bell, Boxes, ChartColumn, CircleDollarSign, ReceiptText, Store, Wallet, Activity, Truck, ShoppingBasket } from 'lucide-react'
import data from './simulation.json'
import { money } from './shop'
import './dashboard.css'

const names = 'Jan Feb Mar Apr Mei Jun Jul Agu Sep Okt Nov Des'.split(' ')
const links = [
  ['dashboard', 'Dashboard', ChartColumn], ['kasir', 'Kasir', ShoppingBasket],
  ['katalog', 'Katalog', Boxes], ['barang-masuk', 'Barang masuk', Truck],
  ['keuangan', 'Keuangan', Wallet], ['status', 'Status sistem', Activity],
] as const
const number = (value: number) => value.toLocaleString('id-ID')

export function Dashboard() {
  const [volume, setVolume] = useState(false)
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
  return <div className="lx">
    <aside>
      <h1><Store size={28}/>Lismatrix</h1>
      <nav>{links.map(([hash, label, Icon]) =>
        <a key={hash} href={'#' + hash} aria-current={hash === 'dashboard' ? 'page' : undefined}>
          <Icon size={18}/>{label}</a>)}</nav>
    </aside>
    <main>
      <header>
        <div><small>SIMULASI · 2026</small><h2>Dashboard</h2></div>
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
  </div>
}
