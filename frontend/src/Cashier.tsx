import { apiFetch } from './shop'
import { useEffect, useState, type FormEvent } from 'react'
import { Banknote, CheckCircle2, Minus, Plus, RefreshCw, Search, ShoppingBasket, Trash2 } from 'lucide-react'
import { money, options } from './shop'
import { SaleProof, type SaleReceipt } from './SaleProof'

type Product = { id: number; name: string; code: string; unit: string; quantity: number; sale_price: number }
type Row = { product: Product; count: number }
type Pending = { key: string; cart: Row[]; cash: string }

export function Cashier({ role }: { role: string }) {
  const storageKey = role === 'owner' ? 'warung.pendingSale' : 'warung.pendingSale.helper'
  const [pending, setPending] = useState<Pending | null>(() => JSON.parse(sessionStorage.getItem(storageKey) || 'null'))
  const [cart, setCart] = useState<Row[]>(pending?.cart || [])
  const [cash, setCash] = useState(pending?.cash || '')
  const [products, setProducts] = useState<Product[]>()
  const [query, setQuery] = useState('')
  const [reload, setReload] = useState(0)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState<SaleReceipt>()
  const locked = busy || !!pending

  useEffect(() => {
    let active = true
    setFailed(false)
    setProducts(undefined)
    options<Product>('products').then(data => {
      if (active) setProducts(data)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [reload])

  const matches = products?.filter(p => (p.code + ' ' + p.name).toLowerCase().includes(query.trim().toLowerCase()))
  const available = (product: Product) => products?.find(p => p.id === product.id) ?? product
  const total = cart.reduce((sum, row) => sum + row.product.sale_price * row.count, 0)
  const change = Number(cash) - total
  const invalid = cart.some(({ product, count }) => count < 1 || count > available(product).quantity
    || product.sale_price !== available(product).sale_price)
  const canPay = products && cart.length && !invalid && Number.isSafeInteger(Number(cash)) && change >= 0

  function update(product: Product, count: number) {
    setError('')
    setCart(rows => {
      if (!rows.some(row => row.product.id === product.id)) return [...rows, { product, count }]
      return rows.map(row => row.product.id === product.id ? { product, count } : row)
    })
  }

  async function pay(event: FormEvent) {
    event.preventDefault()
    if (busy || (!pending && !canPay)) return
    const attempt = pending ?? { key: crypto.randomUUID(), cart, cash }
    const items = attempt.cart.map(({ product, count }) => ({
      product_id: product.id, expected_price: product.sale_price, quantity: count,
    }))
    setError('')
    setBusy(true)
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(attempt))
      setPending(attempt)
      const response = await apiFetch('/api/v1/sales', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body: JSON.stringify({ items, paid: Number(attempt.cash) }),
        signal: AbortSignal.timeout(12000),
      })
      if (!response.ok && ![404, 409, 422].includes(response.status)) throw new Error()
      const data = await response.json()
      if (JSON.parse(sessionStorage.getItem(storageKey) || 'null')?.key === attempt.key) {
        sessionStorage.removeItem(storageKey)
      }
      setPending(null)
      if (response.ok) {
        setReceipt(data)
        setCart([])
        setCash('')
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

  if (receipt) return <main className="wrap catalog max-w-xl py-10">
    <p role="status" className="mb-4 flex gap-2 font-bold text-emerald-800"><CheckCircle2/>Pembayaran berhasil</p>
    <SaleProof receipt={receipt}/>
    <button className="primary mt-5" onClick={() => {
      setReceipt(undefined); setQuery(''); setReload(r => r + 1)
    }}>Transaksi baru</button>
  </main>

  return <main className="wrap catalog py-8 sm:py-12">
    <div className="mb-6 flex items-center justify-between">
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Kasir</h1>
      <button className="flex items-center gap-2 text-brand" disabled={locked}
        onClick={() => setReload(r => r + 1)}><RefreshCw size={16}/>Perbarui stok</button>
    </div>
    <div className="grid items-start gap-5 md:grid-cols-[1.2fr_1fr]">
      <section className="paper">
        <h2 className="mb-4 text-lg font-bold">Pilih barang</h2>
        <div className="relative">
          <Search size={18} className="absolute left-3 top-3 text-slate-500"/>
          <input type="search" aria-label="Cari barang" placeholder="Cari nama atau kode barang"
            value={query} onChange={e => setQuery(e.target.value)}/>
        </div>
        <div className="mt-3 max-h-[48vh] overflow-y-auto">
          {failed ? <p role="alert">Katalog gagal dimuat. Coba perbarui stok.</p>
            : !matches ? <p>Memuat…</p> : !matches.length ? <p>Tidak ada barang yang cocok.</p>
            : matches.map(product => {
              const row = cart.find(r => r.product.id === product.id)
              return <button className="stock-choice" key={product.id}
                disabled={locked || (row?.count ?? 0) >= product.quantity || (!!row && row.product.sale_price !== product.sale_price)}
                onClick={() => update(product, (row?.count ?? 0) + 1)}>
                <span>{product.name}<small className="mt-1 block font-normal text-slate-600">{product.code} · {product.quantity} {product.unit}</small></span>
                <span>{money(product.sale_price)}</span>
                {product.quantity ? <Plus size={19}/> : <span className="stock habis">Habis</span>}
              </button>
            })}
        </div>
        {products?.every(p => !p.quantity) && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm">
          Stok kosong. {role === 'owner' && <a className="font-bold underline" href="#barang-masuk">Catat barang masuk</a>}
        </p>}
      </section>
      <form className="paper" onSubmit={pay}>
        <h2 className="flex items-center gap-2 text-lg font-bold"><ShoppingBasket size={21}/>Keranjang</h2>
        {!cart.length && <p className="my-6 text-sm text-slate-600">Pilih barang untuk memulai transaksi.</p>}
        <fieldset disabled={locked} className="min-w-0">
          {cart.map(({ product, count }) => {
            const current = available(product)
            return <div className="my-4" key={product.id}>
              <div className="flex justify-between gap-2 text-sm font-bold"><span>{product.name}</span>{money(product.sale_price * count)}</div>
              <div className="my-2 flex items-center gap-2">
                <button type="button" aria-label={'Kurangi ' + product.code} disabled={count <= 1} onClick={() => update(product, count - 1)}><Minus size={18}/></button>
                <div className="w-20"><input aria-label={'Jumlah ' + product.code} type="number" required min="1" max={current.quantity}
                  value={count || ''} onChange={e => update(product, Number(e.target.value))}/></div>
                <button type="button" aria-label={'Tambah ' + product.code} disabled={count >= current.quantity} onClick={() => update(product, count + 1)}><Plus size={18}/></button>
                <button type="button" aria-label={'Hapus ' + product.code} className="ml-auto text-red-800"
                  onClick={() => { setCart(cart.filter(r => r.product.id !== product.id)); setError('') }}><Trash2 size={17}/></button>
              </div>
              {!pending && count > current.quantity && <p className="text-sm text-red-800">Stok tersisa {current.quantity}.</p>}
              {!pending && product.sale_price !== current.sale_price && <button className="text-amber-900 underline" type="button"
                onClick={() => update(current, count)}>Setujui harga baru {money(current.sale_price)}</button>}
            </div>
          })}
          <div className="my-4 flex justify-between rounded-xl bg-blush p-4 text-lg font-bold">Total<span>{money(total)}</span></div>
          <label>Uang tunai (Rp)<input type="number" min="0" max="9007199254740991" placeholder="0" required
            value={cash} onChange={e => { setCash(e.target.value); setError('') }}/></label>
          <button type="button" className="mt-2 text-brand" disabled={!total} onClick={() => setCash(String(total))}>Uang pas</button>
        </fieldset>
        <div className={'my-4 flex justify-between font-bold ' + (change < 0 ? 'text-red-800' : '')}>
          {change < 0 ? 'Kekurangan' : 'Kembalian'}<span>{money(Math.abs(change))}</span>
        </div>
        {error && <p role="alert" className="mb-4 text-sm text-red-800">{error}</p>}
        {pending && !busy && <p className="mb-3 text-sm">Periksa hasil transaksi tanpa menagih ulang.</p>}
        <button className="primary w-full justify-center" disabled={busy || (!pending && !canPay)}>
          <Banknote size={20}/>{busy ? 'Memeriksa…' : pending ? 'Kirim ulang' : 'Bayar'}
        </button>
      </form>
    </div>
  </main>
}
