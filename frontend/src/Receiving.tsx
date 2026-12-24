import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CheckCircle2, Plus, Trash2, X } from 'lucide-react'

type Product = { id: number; name: string; code: string; unit: string; quantity: number }
type Supplier = { id: number; name: string }
type Line = { product_id: number; unit_cost: number; quantity: number }
type Receipt = {
  number: string; supplier_name: string; occurred_at: string; total: number
  items: (Line & { name: string; unit: string })[]
}
type Movement = { id: number; source_id: number; number: string; occurred_at: string; delta: number; supplier_name: string; unit_cost: number }
type History = { items: Movement[]; total: number; quantity: number; average_cost: number }
type Pending = { key: string; supplier_id: number; items: Line[] }
const storageKey = 'warung.pendingPurchase'
const money = (value: number) => 'Rp' + value.toLocaleString('id-ID', { maximumFractionDigits: 6 })
const date = (value: string) => new Date(value).toLocaleString('id-ID', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta',
}) + ' WIB'

async function read(path: string) {
  const res = await fetch('/api/v1/' + path, { signal: AbortSignal.timeout(10000), cache: 'no-store' })
  if (!res.ok) throw new Error()
  return res.json()
}

async function options<T>(path: string) {
  const rows: T[] = []
  for (let page = 1; ; page++) {
    const result = await read(path + '?limit=100&page=' + page)
    rows.push(...result.items)
    if (rows.length >= result.total || !result.items.length) return rows
  }
}

function Proof({ receipt }: { receipt: Receipt }) {
  return <section className="paper">
    <h2 className="text-xl font-extrabold">Bukti pembelian · {receipt.number}</h2>
    <p className="my-3 text-sm">{receipt.supplier_name} · {date(receipt.occurred_at)}</p>
    {receipt.items.map(item => <div className="receipt-line" key={item.product_id}>
      <div><strong>{item.name}</strong><p>{item.quantity} {item.unit} × {money(item.unit_cost)}</p></div>
      <strong>{money(item.quantity * item.unit_cost)}</strong>
    </div>)}
    <div className="receipt-line font-bold">Total tunai<span>{money(receipt.total)}</span></div>
  </section>
}

export function Movements({ product, close }: { product: Product; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [page, setPage] = useState(1)
  const [history, setHistory] = useState<History>()
  const [selected, setSelected] = useState(0)
  const [receipt, setReceipt] = useState<Receipt>()
  const [error, setError] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let active = true
    setError(false)
    setReceipt(undefined)
    setHistory(undefined)
    const path = selected ? 'purchases/' + selected : 'products/' + product.id + '/movements?limit=10&page=' + page
    read(path).then(data => {
      if (active) selected ? setReceipt(data) : setHistory(data)
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [page, selected, product.id])

  return <dialog ref={dialog} aria-label="Riwayat stok" onCancel={close}>
    <div className="flex justify-between gap-3"><h2 className="text-lg font-bold">{product.name} · {product.code}</h2>
      <button onClick={close} aria-label="Tutup"><X/></button></div>
    {selected > 0 && <button className="my-4 underline" onClick={() => setSelected(0)}>Kembali ke riwayat</button>}
    {error ? <p role="alert">Data gagal dimuat. Buka kembali riwayat untuk mencoba lagi.</p>
      : receipt ? <Proof receipt={receipt}/> : history ? <>
        <div className="my-4 rounded-xl bg-[#e2f5eb] p-4 text-sm">
          <strong>Stok {history.quantity} {product.unit}</strong>
          <p>Biaya rata-rata {money(history.average_cost)} per {product.unit}</p>
        </div>
        <h3 className="mb-2 font-bold">Riwayat stok</h3>
        {!history.total && <p>Belum ada mutasi.</p>}
        {history.items.map(item => <button className="receipt-line w-full text-left" key={item.id} onClick={() => setSelected(item.source_id)}>
          <div><span className="text-emerald-800 underline">{item.number}</span> · {item.supplier_name}
            <p className="text-xs font-normal">{date(item.occurred_at)}</p></div>
          <span>+{item.delta} × {money(item.unit_cost)}</span>
        </button>)}
        {history.total > 10 && <div className="flex justify-between">
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>Sebelumnya</button>
          <button disabled={page * 10 >= history.total} onClick={() => setPage(page + 1)}>Berikutnya</button>
        </div>}
      </> : <p>Memuat…</p>}
  </dialog>
}

const blank = () => ({ product_id: 0, unit_cost: '', quantity: '1' })

export function Receiving() {
  const [pending, setPending] = useState<Pending | null>(() => JSON.parse(sessionStorage.getItem(storageKey) || 'null'))
  const [supplier, setSupplier] = useState(pending?.supplier_id || 0)
  const [lines, setLines] = useState(() => pending?.items.map(i => ({
    product_id: i.product_id, quantity: String(i.quantity), unit_cost: String(i.unit_cost),
  })) || [blank()])
  const [catalog, setCatalog] = useState<{ products: Product[]; suppliers: Supplier[] }>()
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [receipt, setReceipt] = useState<Receipt>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setFailed(false)
    Promise.all([options<Product>('products'), options<Supplier>('suppliers')])
      .then(([products, suppliers]) => { if (active) setCatalog({ products, suppliers }) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [reload])

  const items = lines.map(line => ({ ...line, quantity: Number(line.quantity), unit_cost: Number(line.unit_cost) }))
  const total = items.reduce((sum, item) => sum + item.quantity * item.unit_cost, 0)
  function change(index: number, patch: Partial<ReturnType<typeof blank>>) {
    setLines(lines.map((line, i) => i === index ? { ...line, ...patch } : line))
    setError('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (!Number.isSafeInteger(total)) return setError('Total terlalu besar.')
    const attempt = pending || { key: crypto.randomUUID(), supplier_id: supplier, items }
    setBusy(true)
    setError('')
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(attempt))
      setPending(attempt)
      const res = await fetch('/api/v1/purchases', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body: JSON.stringify({ supplier_id: attempt.supplier_id, items: attempt.items }),
        signal: AbortSignal.timeout(12000),
      })
      if (res.status >= 500) throw new Error()
      const data = await res.json()
      if (JSON.parse(sessionStorage.getItem(storageKey) || 'null')?.key === attempt.key) {
        sessionStorage.removeItem(storageKey)
      }
      setPending(null)
      if (res.ok) setReceipt(data)
      else setError(data.message || 'Periksa kembali data pembelian.')
    } catch {
      setError('Belum ada konfirmasi. Coba lagi dengan transaksi yang sama.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="wrap catalog py-9 sm:py-14">
    <h1 className="mb-6 text-3xl font-extrabold tracking-tight sm:text-4xl">Barang masuk</h1>
    {receipt ? <>
      <p role="status" className="mb-5 flex gap-2 text-emerald-800"><CheckCircle2/>Pembelian tersimpan.</p>
      <Proof receipt={receipt}/>
      <div className="mt-5 flex flex-wrap items-center gap-5">
        <a className="primary" href="#katalog">Lihat stok</a>
        <button onClick={() => {
          setReceipt(undefined); setSupplier(0); setLines([blank()]); setCatalog(undefined); setReload(reload + 1)
        }}>Pembelian baru</button>
      </div>
    </> : failed ? <p role="alert">Gagal memuat katalog. <button className="underline" onClick={() => setReload(reload + 1)}>Coba lagi</button></p>
      : !catalog ? <p>Memuat katalog…</p>
      : !catalog.products.length || !catalog.suppliers.length ? <p>Tambahkan barang dan pemasok di <a className="underline" href="#katalog">Katalog</a> terlebih dahulu.</p>
      : <form onSubmit={submit}>
        <fieldset className="paper" disabled={busy || !!pending}>
          <label className="max-w-sm">Pemasok
            <select required value={supplier || ''} onChange={e => setSupplier(Number(e.target.value))}>
              <option value="">Pilih pemasok</option>
              {catalog.suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          {lines.map((line, i) => {
            const product = catalog.products.find(p => p.id === line.product_id)
            return <div className="purchase-row" key={i}>
              <label>Barang {i + 1}
                <select required value={line.product_id || ''} onChange={e => change(i, {product_id: Number(e.target.value)})}>
                  <option value="">Pilih barang</option>
                  {catalog.products.map(p => <option key={p.id} value={p.id}
                    disabled={lines.some((row, j) => j !== i && row.product_id === p.id)}>{p.code} · {p.name}</option>)}
                </select>
              </label>
              <label>Jumlah {product && '(' + product.unit + ')'}
                <input type="number" min="1" max="2147483647" required value={line.quantity}
                  onChange={e => change(i, {quantity: e.target.value})}/>
              </label>
              <label>Harga beli per unit (Rp)
                <input type="number" min="0" required placeholder="2500" value={line.unit_cost}
                  onChange={e => change(i, {unit_cost: e.target.value})}/>
              </label>
              <div><p className="mb-2 text-xs text-slate-600">Subtotal</p><strong>{money(items[i].quantity * items[i].unit_cost)}</strong></div>
              <button type="button" disabled={lines.length === 1} aria-label={'Hapus baris ' + (i + 1)}
                onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 size={18}/></button>
            </div>
          })}
          <button type="button" className="flex items-center gap-2 text-emerald-800"
            disabled={lines.length >= catalog.products.length} onClick={() => setLines([...lines, blank()])}>
            <Plus size={18}/>Tambah baris
          </button>
        </fieldset>
        {error && <p role="alert" className="mt-4 text-red-800">{error}</p>}
        {pending && !busy && <p className="mt-3 text-sm">Kirim ulang untuk memeriksa hasil tanpa menggandakan stok.</p>}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#dff5e9] p-6">
          <div><p className="text-sm">Total pembelian tunai</p><strong className="text-2xl">{money(total)}</strong></div>
          <button className="primary" disabled={busy}>{busy ? 'Menyimpan…' : pending ? 'Kirim ulang' : 'Simpan pembelian'}</button>
        </div>
      </form>}
  </main>
}
