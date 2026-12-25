import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CircleAlert, CircleCheck, Clock3, Database, RefreshCw, Server, Store, Boxes, ChartColumn, Wallet, Activity, Truck, ShoppingBasket } from 'lucide-react'
import { ReceiptActions } from './ReceiptActions'
import { Catalog } from './Catalog'
import { Session, Account, type Role } from './Session'
import { Evaluation } from './Evaluation'
import { Restock } from './Restock'
import { Dashboard } from './Overview'
import { Dashboard as Simulation } from './Dashboard'
import { Cashier } from './Cashier'
import { Baskets } from './Baskets'
import { Profit } from './Profit'
import { Finance } from './Finance'
import { Receiving } from './Receiving'
import { checkHealth, type Health } from './health'
import '@fontsource-variable/plus-jakarta-sans'
import './style.css'

const links = [
  ['dashboard', 'Dashboard', ChartColumn], ['kasir', 'Kasir', ShoppingBasket],
  ['katalog', 'Katalog', Boxes], ['barang-masuk', 'Barang masuk', Truck],
  ['keuangan', 'Keuangan', Wallet], ['status', 'Status sistem', Activity],
] as const

function permitted(role: Role, hash: string) {
  return role === 'owner' || hash === 'kasir' || hash === 'status'
}

function Navigation({ route, role }: { route: string; role: Role }) {
  return <aside className="sidebar">
    <div className="brand"><Store size={27} aria-hidden="true"/>{import.meta.env.MODE === 'practice' ? 'LATIHAN' : 'Lismatrix'}</div>
    <nav aria-label="Menu utama">{links.filter(([hash]) => permitted(role, hash)).map(([hash, label, Icon]) =>
      <a key={hash} href={'#' + hash} aria-current={route === hash ? 'page' : undefined}>
        <Icon size={19} aria-hidden="true"/>{label}
      </a>)}</nav>
    <Account role={role}/>
  </aside>
}

const REFRESH_SECONDS = 15

const messages = {
  loading: ['Memeriksa koneksi…', 'Menunggu respons dari server lokal.'],
  healthy: ['Semua layanan terhubung', 'FastAPI dan PostgreSQL merespons dengan baik.'],
  databaseDown: ['Database tidak tersedia', 'Backend aktif. Periksa koneksi PostgreSQL, lalu coba lagi.'],
  offline: ['Backend tidak terjangkau', 'Periksa apakah FastAPI berjalan di port 8000.'],
  unexpected: ['Respons tidak sesuai', 'Periksa respons dari endpoint /api/v1/health.'],
}

function App({ role }: { role: Role }) {
  const [hash, setRoute] = useState(location.hash)
  const route = permitted(role, hash.slice(1)) ? hash : '#kasir'
  useEffect(() => {
    if (hash !== route) location.replace(route)
  }, [hash, route])
  const cashier = route === '#kasir'
  const ml = route === '#ml'
  const restock = route === '#restock'
  const simulation = route === '#simulasi'
  const baskets = route === '#keranjang'
  const dashboard = !route || route === '#dashboard' || simulation || restock || ml || baskets
  const catalog = route === '#katalog'
  const profit = route === '#laba'
  const finance = route === '#keuangan'
  const receiving = route === '#barang-masuk'
  useEffect(() => {
    const navigate = () => { setRoute(location.hash); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    document.title = (baskets ? 'Pola belanja' : profit ? 'Laba produk' : ml ? 'Evaluasi ML' : restock ? 'Rencana belanja' : dashboard ? 'Dashboard' : finance ? 'Keuangan' : cashier ? 'Kasir' : catalog ? 'Katalog' : receiving ? 'Barang masuk' : 'Status sistem') + ' · Lismatrix'
  }, [dashboard, cashier, catalog, receiving, finance, restock, ml, profit, baskets])
  const [status, setStatus] = useState<Health | 'loading'>('loading')
  const [checked, setChecked] = useState('')
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)

  async function refresh() {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setStatus(await checkHealth())
    setChecked(new Date().toLocaleTimeString('id-ID'))
    setBusy(false)
    inFlight.current = false
  }

  useEffect(() => {
    if (dashboard) return
    refresh()
    const timer = setInterval(refresh, REFRESH_SECONDS * 1000)
    return () => clearInterval(timer)
  }, [dashboard])



  const healthy = status === 'healthy'
  const warning = !healthy && status !== 'loading'
  const SummaryIcon = warning ? CircleAlert : healthy ? CircleCheck : RefreshCw
  const services = [
    { name: 'Backend', tech: 'FastAPI', Icon: Server,
      state: healthy || status === 'databaseDown' ? 'ok' : status === 'offline' ? 'down' : 'unknown' },
    { name: 'Database', tech: 'PostgreSQL', Icon: Database,
      state: healthy ? 'ok' : status === 'databaseDown' ? 'down' : 'unknown' },
  ]

  return <div className="store-app">
    <Navigation role={role} route={dashboard ? 'dashboard' : profit ? 'keuangan' : route.slice(1)}/>
    {baskets ? <Baskets/> : profit ? <Profit/> : ml ? <Evaluation/> : restock ? <Restock/> : simulation ? <Simulation/> : dashboard ? <Dashboard/> : finance ? <Finance/> : cashier ? <Cashier role={role}/> : catalog ? <Catalog/> : receiving ? <Receiving/> : <main className="wrap py-9 sm:py-16">
      <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Status sistem</h1>
        <button onClick={refresh} disabled={busy} className="primary text-sm font-bold disabled:opacity-70">
          <RefreshCw size={17} className={busy ? 'motion-safe:animate-spin' : ''}/>
          {busy ? 'Memeriksa…' : 'Periksa koneksi'}
        </button>
      </div>
      <section role="status" className={'banner ' + (warning ? 'warning' : '')}>
        <div className="relative z-10 p-6 sm:p-9">
          <SummaryIcon size={35} strokeWidth={2.3}/>
          <h2 className="mt-4 text-2xl font-extrabold tracking-tight">{messages[status][0]}</h2>
          <p className="mt-2 text-sm leading-6">{messages[status][1]}</p>
        </div>
        <img src="/warung.svg" alt="" className="hidden w-[38%] self-end md:block"/>
      </section>
      <div className="my-5 grid gap-5 sm:grid-cols-2">
        {services.map(({ name, tech, Icon, state }) =>
          <article key={name} className="flex flex-wrap items-center gap-4 rounded-2xl border border-neutral-200 bg-white p-6">
            <span className="rounded-xl bg-blush p-3 text-brand"><Icon size={25}/></span>
            <div><h2 className="text-lg font-bold">{name}</h2><p className="text-sm text-slate-600">{tech}</p></div>
            <span className={'badge ' + state}>
              {status === 'loading' ? 'Memeriksa' : state === 'ok' ? 'Terhubung' : state === 'down' ? 'Terputus' : 'Belum diketahui'}
            </span>
          </article>)}
      </div>
      <details className="catalog paper mb-5 min-w-0 text-sm">
        <summary className="cursor-pointer font-bold text-brand">Uji printer thermal</summary>
        <p className="mt-3">Pilih lebar kertas di pratinjau. Bagikan contoh ke aplikasi printer Android dan cek kedua tepi garis. Uji ini tidak mencatat penjualan.</p>
        <ReceiptActions sale={{ id: 0, number: 'UJI CETAK - BUKAN TRANSAKSI', occurred_at: new Date().toISOString(),
          total: 7000, paid: 10000, change_due: 3000, items: [{ product_id: 0, code: 'TES', name: 'Contoh mi goreng', unit: 'pak', quantity: 2, unit_price: 3500, subtotal: 7000 }] }}/>
      </details>
      <footer className="flex flex-wrap justify-between gap-3 text-sm text-slate-600">
        <span className="flex items-center gap-2"><Clock3 size={16}/>Terakhir diperiksa {checked || '—'}</span>
        <span>Otomatis setiap {REFRESH_SECONDS} detik</span>
      </footer>
    </main>}
  </div>
}

createRoot(document.getElementById('root')!).render(<>
  {import.meta.env.MODE === 'practice' && <div className="bg-amber-100 p-2 text-center text-sm font-bold text-amber-950">LATIHAN · Data fiktif Lisma Jaya</div>}
  <Session>{role => <App key={role} role={role}/>}</Session></>)
