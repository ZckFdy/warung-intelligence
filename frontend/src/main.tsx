import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CircleAlert, CircleCheck, Clock3, Database, RefreshCw, Server, Store } from 'lucide-react'
import { Catalog } from './Catalog'
import { Dashboard } from './Dashboard'
import { Cashier } from './Cashier'
import { Finance } from './Finance'
import { Receiving } from './Receiving'
import { checkHealth, type Health } from './health'
import '@fontsource-variable/plus-jakarta-sans'
import './style.css'

const REFRESH_SECONDS = 15

const messages = {
  loading: ['Memeriksa koneksi…', 'Menunggu respons dari server lokal.'],
  healthy: ['Semua layanan terhubung', 'FastAPI dan PostgreSQL merespons dengan baik.'],
  databaseDown: ['Database tidak tersedia', 'Backend aktif. Periksa koneksi PostgreSQL, lalu coba lagi.'],
  offline: ['Backend tidak terjangkau', 'Periksa apakah FastAPI berjalan di port 8000.'],
  unexpected: ['Respons tidak sesuai', 'Periksa respons dari endpoint /api/v1/health.'],
}

function App() {
  const [route, setRoute] = useState(location.hash)
  const cashier = route === '#kasir'
  const dashboard = !route || route === '#dashboard'
  const catalog = route === '#katalog'
  const finance = route === '#keuangan'
  const receiving = route === '#barang-masuk'
  useEffect(() => {
    const navigate = () => setRoute(location.hash)
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    document.title = (dashboard ? 'Dashboard' : finance ? 'Keuangan' : cashier ? 'Kasir' : catalog ? 'Katalog' : receiving ? 'Barang masuk' : 'Status sistem') + ' · Lismatrix'
  }, [dashboard, cashier, catalog, receiving, finance])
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

  if (dashboard) return <Dashboard/>

  const healthy = status === 'healthy'
  const warning = !healthy && status !== 'loading'
  const SummaryIcon = warning ? CircleAlert : healthy ? CircleCheck : RefreshCw
  const services = [
    { name: 'Backend', tech: 'FastAPI', Icon: Server,
      state: healthy || status === 'databaseDown' ? 'ok' : status === 'offline' ? 'down' : 'unknown' },
    { name: 'Database', tech: 'PostgreSQL', Icon: Database,
      state: healthy ? 'ok' : status === 'databaseDown' ? 'down' : 'unknown' },
  ]

  return <>
    <header className="border-b border-[#e2e8e4] bg-white">
      <div className="wrap flex min-h-19 flex-wrap items-center justify-between gap-3 py-3">
        <div className="flex items-center gap-3 text-lg font-extrabold tracking-tight">
          <span className="rounded-xl bg-[#c91830] p-2 text-white"><Store size={23}/></span>
          Lismatrix
        </div>
        <nav className="flex gap-2 text-sm font-bold">
          <a href="#dashboard">Dashboard</a>
          <a href="#kasir" aria-current={cashier ? 'page' : undefined}>Kasir</a>
          <a href="#katalog" aria-current={catalog ? 'page' : undefined}>Katalog</a>
          <a href="#barang-masuk" aria-current={receiving ? 'page' : undefined}>Barang masuk</a>
          <a href="#keuangan" aria-current={finance ? 'page' : undefined}>Keuangan</a>
          <a href="#status" aria-current={!finance && !cashier && !catalog && !receiving ? 'page' : undefined}>Status sistem</a>
        </nav>
      </div>
    </header>
    {finance ? <Finance/> : cashier ? <Cashier/> : catalog ? <Catalog/> : receiving ? <Receiving/> : <main className="wrap py-9 sm:py-16">
      <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Status sistem</h1>
        <button onClick={refresh} disabled={busy} className="flex cursor-pointer items-center gap-2 rounded-xl bg-[#10644e] px-5 py-3 text-sm font-bold text-white hover:bg-[#084c3a] disabled:opacity-70">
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
          <article key={name} className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#dfe6e1] bg-white p-6">
            <span className="rounded-xl bg-[#f0f5f2] p-3 text-[#315c51]"><Icon size={25}/></span>
            <div><h2 className="text-lg font-bold">{name}</h2><p className="text-sm text-slate-600">{tech}</p></div>
            <span className={'badge ' + state}>
              {status === 'loading' ? 'Memeriksa' : state === 'ok' ? 'Terhubung' : state === 'down' ? 'Terputus' : 'Belum diketahui'}
            </span>
          </article>)}
      </div>
      <footer className="flex flex-wrap justify-between gap-3 text-sm text-slate-600">
        <span className="flex items-center gap-2"><Clock3 size={16}/>Terakhir diperiksa {checked || '—'}</span>
        <span>Otomatis setiap {REFRESH_SECONDS} detik</span>
      </footer>
    </main>}
  </>
}

createRoot(document.getElementById('root')!).render(<App/>)
