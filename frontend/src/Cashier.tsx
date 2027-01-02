import { packages, scannedPackage } from './units'
import { enableIware, isAutomatic, isPrinting, releaseIware } from './iware'
import { apiFetch, read } from './shop'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Banknote, CheckCircle2, Minus, Plus, RefreshCw, ShoppingBasket, Trash2 } from 'lucide-react'
import { money } from './shop'
import { SaleProof, type SaleReceipt } from './SaleProof'

import { byId, ProductSearch, useProductSearch, type Product } from './ProductSearch'
const saleable = (product: Product) => product.available ?? product.quantity
type Row = { product: Product; count: number }
const price = (p: Product, qty: number) =>
  p.wholesale_min && p.wholesale_price && qty >= p.wholesale_min ? p.wholesale_price : p.sale_price
type Pending = { transfer?: string; customer?: string; key: string; cart: Row[]; cash: string }

export function Cashier({ role }: { role: string }) {
  const storageKey = role === 'owner' ? 'warung.pendingSale' : 'warung.pendingSale.helper'
  const [pending, setPending] = useState<Pending | null>(() => JSON.parse(sessionStorage.getItem(storageKey) || 'null'))
  const [cart, setCart] = useState<Row[]>(pending?.cart || [])
  const [cash, setCash] = useState(pending?.cash || '')
  const [transfer, setTransfer] = useState(pending?.transfer || '')
  const [bon, setBon] = useState(!!pending?.customer)
  const [customer, setCustomer] = useState(pending?.customer || '')
  const [reload, setReload] = useState(0)
  const search = useProductSearch(reload)
  const matches = search.result?.items
  const [checked, setChecked] = useState<Product[]>([])
  const [checking, setChecking] = useState(false)
  const [checkFailed, setCheckFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState<SaleReceipt>()
  const [auto, setAuto] = useState(false)
  const [connected, setConnected] = useState(isAutomatic)
  const [printing, setPrinting] = useState(isPrinting)
  const [connecting, setConnecting] = useState(false)
  const [printerNote, setPrinterNote] = useState('')
  const [copy, setCopy] = useState<SaleReceipt>()
  const [looking, setLooking] = useState(false)
  useEffect(() => {
    const refresh = () => { setConnected(isAutomatic()); setPrinting(isPrinting()) }
    window.addEventListener('iware-change', refresh)
    return () => window.removeEventListener('iware-change', refresh)
  }, [])
  async function togglePrinter() {
    setPrinterNote('')
    if (connected) return releaseIware()
    setConnecting(true)
    try { await enableIware() }
    catch { setPrinterNote('Cetak otomatis belum aktif. Pilih iWare yang menyala dan cek Bluetooth.') }
    finally { setConnecting(false) }
  }
  async function latest() {
    setLooking(true)
    setPrinterNote('')
    try {
      const last = await read('sales/latest')
      if (last) setCopy(last)
      else setPrinterNote('Belum ada transaksi untuk akun ini.')
    } catch { setPrinterNote('Struk terakhir gagal dimuat. Periksa koneksi.') }
    finally { setLooking(false) }
  }
  const basket = useRef<HTMLFormElement>(null)
  const [shortcut, setShortcut] = useState(false)
  useEffect(() => {
    if (!basket.current || !cart.length || receipt || copy) return
    const observer = new IntersectionObserver(([entry]) => {
      setShortcut(entry.boundingClientRect.top > 0 && !entry.isIntersecting)
    }, { rootMargin: '0px 0px -125px' })
    observer.observe(basket.current)
    return () => observer.disconnect()
  }, [cart.length, receipt, copy])
  const locked = busy || !!pending || looking || connecting

  useEffect(() => {
    const controller = new AbortController()
    const ids = cart.map(row => row.product.id)
    setCheckFailed(false)
    setChecking(!!ids.length)
    byId(ids, controller.signal).then(data => {
      if (controller.signal.aborted) return
      setChecked(data)
      setCheckFailed(ids.some(id => !data.some(p => p.id === id)))
    }).catch(() => {
      if (!controller.signal.aborted) setCheckFailed(true)
    }).finally(() => {
      if (!controller.signal.aborted) setChecking(false)
    })
    return () => controller.abort()
    // Only recheck the cart on explicit refresh or a checkout conflict.
  }, [reload])

  const available = (product: Product) => matches?.find(p => p.id === product.id)
    ?? checked.find(p => p.id === product.id) ?? product
  useEffect(() => {
    if (!matches) return
    setChecked(previous => cart.map(({ product }) => matches.find(p => p.id === product.id)
      ?? previous.find(p => p.id === product.id) ?? product))
  }, [matches])
  const total = cart.reduce((sum, row) => sum + price(row.product, row.count) * row.count, 0)
  const tendered = Number(cash) + Number(transfer)
  const change = tendered - total
  const invalid = cart.some(({ product, count }) => count < 1 || count > saleable(available(product))
    || price(product, count) !== price(available(product), count))
  const canPay = !checking && !checkFailed && cart.length && !invalid && Number.isSafeInteger(tendered)
    && Number.isSafeInteger(total) && Number(transfer) <= total
    && (bon ? role === 'owner' && customer.trim() && change < 0 : change >= 0)

  function update(product: Product, count: number) {
    setError('')
    setCart(rows => {
      if (!rows.some(row => row.product.id === product.id)) return [...rows, { product, count }]
      return rows.map(row => row.product.id === product.id ? { product, count } : row)
    })
  }

  async function pay(event: FormEvent) {
    event.preventDefault()
    if (busy || looking || connecting || printing || (!pending && !canPay)) return
    const attempt = pending ?? { key: crypto.randomUUID(), cart, cash, transfer, customer: bon ? customer.trim() : undefined }
    const items = attempt.cart.map(({ product, count }) => ({
      product_id: product.id, expected_price: price(product, count), quantity: count,
    }))
    setError('')
    setBusy(true)
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(attempt))
      setPending(attempt)
      const response = await apiFetch('/api/v1/sales', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body: JSON.stringify({ items, paid: Number(attempt.cash) + Number(attempt.transfer || 0),
          ...(Number(attempt.transfer) ? { transfer: Number(attempt.transfer) } : {}),
          customer: attempt.customer }),
        signal: AbortSignal.timeout(12000),
      })
      if (!response.ok && ![404, 409, 422].includes(response.status)) throw new Error()
      const data = await response.json()
      if (JSON.parse(sessionStorage.getItem(storageKey) || 'null')?.key === attempt.key) {
        sessionStorage.removeItem(storageKey)
      }
      setPending(null)
      if (response.ok) {
        setAuto(response.status === 201 && !pending && isAutomatic() && !data.reversal && !data.partials?.length)
        setReceipt(data)
        setCart([])
        setCash(''); setTransfer(''); setBon(false); setCustomer('')
      } else {
        setError(data.message || 'Periksa kembali keranjang.')
        setReload(r => r + 1)
      }
    } catch {
      setError('Hasil pembayaran belum diketahui. Kirim ulang transaksi yang sama.')
    } finally {
      setBusy(false)
    }
  }

  if (copy) return <main className="wrap catalog max-w-xl py-10">
    <h1 className="mb-3 text-xl font-bold">Cetak ulang · Struk terakhir akun ini</h1>
    <SaleProof receipt={copy} copy/>
    <button className="primary mt-5" disabled={printing} onClick={() => setCopy(undefined)}>Kembali ke kasir</button>
  </main>

  if (receipt) return <main className="wrap catalog max-w-xl py-10">
    <p role="status" className="mb-4 flex gap-2 font-bold text-emerald-800"><CheckCircle2/>{receipt.reversal ? 'Struk telah dikoreksi' : receipt.credit ? 'Bon tersimpan' : 'Pembayaran berhasil'}</p>
    <SaleProof receipt={receipt} auto={auto ? () => setAuto(false) : undefined}/>
    <button disabled={printing || auto} className="primary mt-5" onClick={() => {
      setReceipt(undefined); search.setQuery(''); setReload(r => r + 1)
    }}>Transaksi baru</button>
  </main>

  return <main className="wrap catalog py-8 sm:py-12">
    <div className="mb-6 flex items-center justify-between">
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Kasir</h1>
      <button className="flex items-center gap-2 text-brand" disabled={locked}
        onClick={() => setReload(r => r + 1)}><RefreshCw size={16}/>Perbarui stok</button>
    </div>
    <div className="paper mb-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><strong>iWare ZJ-5809</strong>
          <p className={connected ? 'text-emerald-800' : 'text-slate-600'}>{printing ? 'Mengirim…' : connecting ? 'Menghubungkan…' : connected ? 'Terhubung · Cetak otomatis aktif' : 'Tidak terhubung · Cetak manual'}</p>
        </div>
        <button className="font-bold text-brand" aria-pressed={connected} disabled={locked || printing} onClick={togglePrinter}>
          {connected ? 'Matikan cetak otomatis' : 'Aktifkan cetak otomatis'}
        </button>
        <button className="font-bold text-brand" disabled={locked || printing} onClick={latest}>Cetak ulang struk terakhir</button>
      </div>
      {connected && <p className="mt-2">Hanya untuk pembayaran baru di tab ini. Muat ulang untuk mematikan.</p>}
      {printerNote && <p className="mt-2" aria-live="polite">{printerNote}</p>}
    </div>
    <div className="grid items-start gap-5 md:grid-cols-[1.2fr_1fr]">
      <section className="paper">
        <h2 className="mb-4 text-lg font-bold">Pilih barang</h2>
        <ProductSearch search={search}/>
        <div className="mt-3 max-h-[48vh] overflow-y-auto">
          {search.failed ? <p role="alert">Katalog gagal dimuat. Coba perbarui stok.</p>
            : !matches ? <p>Memuat…</p> : !matches.length ? <p>Tidak ada barang yang cocok.</p>
            : matches.map(product => {
              const row = cart.find(r => r.product.id === product.id)
              const pack = scannedPackage(product, search.query.trim())
              const step = pack?.factor ?? 1
              return <button className="stock-choice" key={product.id}
                disabled={locked || (row?.count ?? 0) + step > saleable(product) || (!!row && price(row.product, row.count) !== price(product, row.count))}
                onClick={() => update(product, (row?.count ?? 0) + step)}>
                <span>{product.name}<small className="mt-1 block font-normal text-slate-600">{product.code} {pack && "· +" + step + " " + product.unit + " / " + pack.unit} · Rak {saleable(product)} {product.unit}</small></span>
                <span>{money(pack ? price(product, (row?.count ?? 0) + step) * step : product.sale_price)}
                  {!!product.wholesale_min && <small className="block text-brand">≥{product.wholesale_min} · {money(product.wholesale_price!)}</small>}
                </span>
                {saleable(product) ? <Plus size={19}/> : <span className="stock habis">Habis</span>}
              </button>
            })}
        </div>
        {matches && matches.length > 0 && matches.every(p => !saleable(p)) && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm">
          Tidak ada stok rak yang siap dijual pada halaman ini. {role === 'owner' && <a className="font-bold underline" href="#barang-masuk">Catat barang masuk</a>}
        </p>}
      </section>
      {shortcut && !!cart.length && <div className="fixed inset-x-0 bottom-0 z-10 border-t border-neutral-200 bg-white p-3 pb-[max(12px,env(safe-area-inset-bottom))] md:hidden">
        <button type="button" className="primary w-full !justify-between" onClick={() => basket.current?.scrollIntoView({ block: 'start' })}>
          <span className="flex items-center gap-2"><ShoppingBasket size={19}/>Lihat keranjang ({cart.length})</span>
          <span>{money(total)}</span>
        </button>
      </div>}
      <form ref={basket} className="paper scroll-mt-3" onSubmit={pay}>
        <h2 className="flex items-center gap-2 text-lg font-bold"><ShoppingBasket size={21}/>Keranjang</h2>
        {checkFailed && <p role="alert">Stok keranjang belum terverifikasi. Tekan Perbarui stok.</p>}
        {!cart.length && <p className="my-6 text-sm text-slate-600">Pilih barang untuk memulai transaksi.</p>}
        <fieldset disabled={locked} className="min-w-0">
          {cart.map(({ product, count }) => {
            const current = available(product)
            return <div className="my-4" key={product.id}>
              <div className="flex justify-between gap-2 text-sm font-bold"><span>{product.name}</span>{money(price(product, count) * count)}</div>
              <div className="my-2 flex items-center gap-2">
                <button type="button" aria-label={'Kurangi ' + product.code} disabled={count <= 1} onClick={() => update(product, count - 1)}><Minus size={18}/></button>
                <div className="w-20"><input aria-label={'Jumlah ' + product.code} type="number" required min="1" max={saleable(current)}
                  value={count || ''} onChange={e => update(product, Number(e.target.value))}/></div>
                <button type="button" aria-label={'Tambah ' + product.code} disabled={count >= saleable(current)} onClick={() => update(product, count + 1)}><Plus size={18}/></button>
                <button type="button" aria-label={'Hapus ' + product.code} className="ml-auto text-red-800"
                  onClick={() => { setCart(cart.filter(r => r.product.id !== product.id)); setError('') }}><Trash2 size={17}/></button>
              </div>
              <p className="text-sm text-slate-600">{count} {product.unit} × {money(price(product, count))}{price(product, count) < product.sale_price ? ' · Grosir' : ''}</p>
              <div className="my-2 flex flex-wrap gap-2">
                {packages(current).map(pack => <div key={pack.unit} className="flex gap-1">
                  <button type="button" className="rounded-lg bg-blush px-3 py-2 text-brand"
                    disabled={pack.factor > saleable(current)}
                    onClick={() => update(product, pack.factor)}>
                    1 {pack.unit} = {pack.factor} {product.unit}
                  </button>
                  <button type="button" className="rounded-lg border border-neutral-200 px-3 py-2"
                    aria-label={'Tambah 1 ' + pack.unit + ' ' + product.code}
                    disabled={count + pack.factor > saleable(current)}
                    onClick={() => update(product, count + pack.factor)}>+1 {pack.unit}</button>
                </div>)}
              </div>
              {!pending && count > saleable(current) && <p className="text-sm text-red-800">Stok tersisa {saleable(current)}.</p>}
              {!pending && price(product, count) !== price(current, count) && <button className="text-amber-900 underline" type="button"
                onClick={() => update(current, count)}>Setujui harga baru {money(price(current, count))}</button>}
            </div>
          })}
          <div className="my-4 flex justify-between rounded-xl bg-blush p-4 text-lg font-bold">Total<span>{money(total)}</span></div>
          <label>Uang tunai (Rp)<input type="number" inputMode="numeric" min="0" max="9007199254740991" placeholder="0"
            value={cash} onChange={e => { setCash(e.target.value); setError('') }}/></label>
          <button type="button" className="mt-2 text-brand" disabled={!total} onClick={() => setCash(String(Math.max(0, total - Number(transfer))))}>Uang pas</button>
          <div className="mt-2 flex flex-wrap gap-2">
            {[10000,20000,50000,100000].filter(n => total > Number(transfer) && n >= total-Number(transfer)).slice(0,3).map(n =>
              <button type="button" className="rounded-xl bg-blush px-3 text-brand" key={n} aria-label={'Tunai ' + money(n)}
                onClick={() => { setCash(String(n)); setError('') }}>{money(n)}</button>)}
          </div>
          <label className="mt-4">Transfer diterima (Rp)
            <input type="number" inputMode="numeric" min="0" max={total} placeholder="0" value={transfer}
              onChange={e => { setTransfer(e.target.value); setError('') }}/>
          </label>
          <button type="button" className="mt-2 text-brand" disabled={!total}
            onClick={() => { setCash(''); setTransfer(String(total)) }}>Transfer penuh</button>
          {Number(transfer) > 0 && <p className="mt-2 text-sm">Pastikan dana sudah masuk di rekening. Verifikasi dilakukan manual.</p>}
          {Number(transfer) > total && <p role="alert">Transfer melebihi total.</p>}
          {role === 'owner' && <div className="mt-4">
            <button type="button" className="rounded-xl border px-3 py-2 aria-pressed:bg-blush aria-pressed:text-brand"
              aria-pressed={bon} onClick={() => setBon(!bon)}>{bon ? 'Batalkan bon' : 'Catat sisa sebagai bon'}</button>
            {bon && <label className="mt-3">Nama atau kode pelanggan
              <input required maxLength={100} value={customer} onChange={e => setCustomer(e.target.value)}/>
            </label>}
            {bon && change >= 0 && <p>Batalkan bon jika pembayaran sudah cukup.</p>}
          </div>}
        </fieldset>
        <div className={'my-4 flex justify-between font-bold ' + (change < 0 ? 'text-red-800' : '')}>
          {change < 0 ? (bon ? 'Sisa bon' : 'Kekurangan') : 'Kembalian'}<span>{money(Math.abs(change))}</span>
        </div>
        {error && <p role="alert" className="mb-4 text-sm text-red-800">{error}</p>}
        {pending && !busy && <p className="mb-3 text-sm">Periksa hasil transaksi tanpa menagih ulang.</p>}
        <button className="primary w-full justify-center" disabled={busy || looking || connecting || printing || (!pending && !canPay)}>
          <Banknote size={20}/>{busy ? 'Memeriksa…' : pending ? 'Kirim ulang' : bon ? 'Simpan bon' : 'Bayar'}
        </button>
      </form>
    </div>
  </main>
}
