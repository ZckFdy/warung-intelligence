import { Nota } from './Nota'
import { reasons } from './Locations'
import { scannedPackage, packages, type Package, type Units } from './units'
import { byId, ProductSearch, useProductSearch } from './ProductSearch'
import { apiFetch } from './shop'
import { date, money, options, read } from './shop'
import { SaleProof, type SaleReceipt } from './SaleProof'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CheckCircle2, Plus, Trash2, X } from 'lucide-react'

type Product = Units & { id: number; name: string; code: string; unit: string; quantity: number }
type Supplier = { id: number; name: string }
type Placement = { location?: 'shelf' | 'warehouse'; expires_on?: string }
type Line = Placement & { package?: Package; product_id: number; unit_cost: number; quantity: number }
type Terms = { due_on?: string; advance?: number }
type Receipt = Terms & {
  number: string; supplier_name: string; occurred_at: string; total: number
  items: (Line & { name: string; unit: string; factor?: number; base_unit?: string; stock_quantity?: number })[]
}
type Movement = { shelf: number; warehouse: number; expires_on?: string; reason: keyof typeof reasons; lot_id: number; location: string; expected: number; counted: number; note: string; amount: number; factor?: number; unit?: string; quantity?: number; type: "purchase" | "sale" | "count" | "opening" | "return" | "void" | "partial"; unit_price: number; id: number; source_id: number; number: string; occurred_at: string; delta: number; supplier_name: string; unit_cost: number }
type History = { items: Movement[]; total: number; quantity: number; average_cost: number }
type Pending = Terms & { key: string; supplier_id: number; items: Line[] }
const storageKey = 'warung.pendingPurchase'
function Proof({ receipt }: { receipt: Receipt }) {
  return <section className="paper">
    <h2 className="text-xl font-extrabold">Bukti pembelian · {receipt.number}</h2>
    <p className="my-3 text-sm">{receipt.supplier_name} · {date(receipt.occurred_at)}</p>
    {receipt.items.map(item => <div className="receipt-line" key={item.product_id}>
      <div><strong>{item.name}</strong><p>{item.quantity} {item.unit} × {money(item.unit_cost)}</p>
        {item.location && <p>{item.location === 'warehouse' ? 'Gudang' : 'Rak'} · {item.expires_on || 'Tanpa tanggal'}</p>}
        {item.factor && item.factor > 1 && <p className="text-sm">Masuk {item.stock_quantity} {item.base_unit}</p>}</div>
      <strong>{money(item.quantity * item.unit_cost)}</strong>
    </div>)}
    <div className="receipt-line font-bold">{receipt.due_on ? 'Total pembelian' : 'Total tunai'}<span>{money(receipt.total)}</span></div>
    {receipt.due_on && <>
      <div className="receipt-line">Uang muka tunai<span>{money(receipt.advance || 0)}</span></div>
      <div className="receipt-line font-bold">Utang awal<span>{money(receipt.total - (receipt.advance || 0))}</span></div>
      <p className="mt-3">Jatuh tempo {receipt.due_on.split('-').reverse().join('/')}</p>
      <a className="text-brand underline" href="#keuangan">Lihat utang di Keuangan</a>
    </>}
  </section>
}

export function Movements({ product, close }: { product: Product; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [page, setPage] = useState(1)
  const [history, setHistory] = useState<History>()
  const [selected, setSelected] = useState("")
  const [receipt, setReceipt] = useState<Receipt | SaleReceipt>()
  const [error, setError] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let active = true
    setError(false)
    setReceipt(undefined)
    setHistory(undefined)
    const path = selected || 'products/' + product.id + '/movements?limit=10&page=' + page
    read(path).then(data => {
      if (active) selected ? setReceipt(data) : setHistory(data)
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [page, selected, product.id])

  return <dialog ref={dialog} aria-label="Riwayat stok" onCancel={close}>
    <div className="flex justify-between gap-3"><h2 className="text-lg font-bold">{product.name} · {product.code}</h2>
      <button onClick={close} aria-label="Tutup"><X/></button></div>
    {selected && <button className="my-4 underline" onClick={() => setSelected('')}>Kembali ke riwayat</button>}
    {error ? <p role="alert">Data gagal dimuat. Buka kembali riwayat untuk mencoba lagi.</p>
      : receipt ? ("paid" in receipt ? <SaleProof receipt={receipt}/> : <Proof receipt={receipt}/>) : history ? <>
        <div className="my-4 rounded-xl bg-blush p-4 text-sm">
          <strong>Stok {history.quantity} {product.unit}</strong>
          <p>Biaya rata-rata {money(history.average_cost)} per {product.unit}</p>
        </div>
        <h3 className="mb-2 font-bold">Riwayat stok</h3>
        {!history.total && <p>Belum ada mutasi.</p>}
        {history.items.map(item => item.type === 'opening' ? <div className="receipt-line text-sm" key={item.id}>
          <div><strong>Stok awal</strong><p>Rak {item.shelf} · Gudang {item.warehouse}</p>
            <p>Modal {money(item.unit_cost)} / {product.unit}</p>
            {item.expires_on && <p>Kedaluwarsa {item.expires_on}</p>}
            <p className="text-xs">{date(item.occurred_at)}</p></div>
          <strong>+{item.delta} {product.unit}<br/>{money(item.unit_cost * item.delta)}</strong>
        </div> : item.type === 'count' ? <div className="receipt-line wrap-anywhere text-sm" key={item.id}>
          <div><strong>{reasons[item.reason]} · Batch #{item.lot_id} · {item.location === 'shelf' ? 'Rak' : 'Gudang'}</strong>
            <p>{item.expected} → {item.counted} {product.unit}</p>
            <p>{item.note}</p><p className="text-xs">{date(item.occurred_at)}</p>
          </div>
          <strong>{item.delta > 0 ? '+' : ''}{item.delta} {product.unit}<br/>{money(item.amount)}</strong>
        </div> : <button className="receipt-line w-full text-left" key={item.id} onClick={() => setSelected((['sale','return','void','partial'].includes(item.type) ? 'sales/' : 'purchases/') + item.source_id)}>
          <div><span className="text-brand underline">{item.number}</span> · {item.type === 'sale' ? 'Penjualan' : item.type === 'partial' ? 'Retur sebagian' : item.type === 'return' ? 'Retur' : item.type === 'void' ? 'Pembatalan' : item.supplier_name}
            <p className="text-xs font-normal">{date(item.occurred_at)}</p></div>
          <span>{item.delta > 0 ? '+' : ''}{item.delta} {product.unit}<br/>
            {item.factor && item.factor > 1 ? item.quantity + ' ' + item.unit + ' × ' : 'Per ' + product.unit + ' '}
            {money(['sale','return','void','partial'].includes(item.type) ? item.unit_price : item.unit_cost)}</span>
        </button>)}
        {history.total > 10 && <div className="flex justify-between">
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>Sebelumnya</button>
          <button disabled={page * 10 >= history.total} onClick={() => setPage(page + 1)}>Berikutnya</button>
        </div>}
      </> : <p>Memuat…</p>}
  </dialog>
}

const blank = () => ({ location: undefined as Placement['location'], expires_on: undefined as string | undefined, package: undefined as Package | undefined, product_id: 0, unit_cost: '', quantity: '1' })

export function Receiving() {
  const [pending, setPending] = useState<Pending | null>(() => JSON.parse(sessionStorage.getItem(storageKey) || 'null'))
  const [tempo, setTempo] = useState(!!pending?.due_on)
  const [due, setDue] = useState(pending?.due_on || '')
  const [advance, setAdvance] = useState(String(pending?.advance || ''))
  const [supplier, setSupplier] = useState(pending?.supplier_id || 0)
  const [lines, setLines] = useState(() => pending?.items.map(i => ({
    location: i.location, expires_on: i.expires_on, package: i.package, product_id: i.product_id, quantity: String(i.quantity), unit_cost: String(i.unit_cost),
  })) || [blank()])
  const [catalog, setCatalog] = useState<{ products: Product[]; suppliers: Supplier[] }>()
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const search = useProductSearch(reload)
  const [selected, setSelected] = useState<Product[]>([])
  const [receipt, setReceipt] = useState<Receipt>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setFailed(false)
    const controller = new AbortController()
    const ids = pending?.items.map(item => item.product_id) ?? []
    Promise.all([byId(ids, controller.signal), options<Supplier>('suppliers')])
      .then(([products, suppliers]) => { if (active) setCatalog({ products, suppliers }) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false; controller.abort() }
  }, [reload])

  const choices: Product[] = [...(search.result?.items ?? [])]
  for (const product of [...selected, ...(catalog?.products ?? [])]) {
    if (lines.some(line => line.product_id === product.id) && !choices.some(p => p.id === product.id)) {
      choices.push(product)
    }
  }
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
    if (!pending && tempo && Number(advance) >= total) return setError('Uang muka harus lebih kecil dari total pembelian.')
    const attempt: Pending = pending || { key: crypto.randomUUID(), supplier_id: supplier, items,
      ...(tempo ? { due_on: due, advance: Number(advance) } : {}) }
    setBusy(true)
    setError('')
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(attempt))
      setPending(attempt)
      const res = await apiFetch('/api/v1/purchases', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body: JSON.stringify({ supplier_id: attempt.supplier_id, items: attempt.items, due_on: attempt.due_on, advance: attempt.advance }),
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
      <p role="status" className="mb-5 flex gap-2 text-brand"><CheckCircle2/>Pembelian tersimpan.</p>
      <Proof receipt={receipt}/>
      <div className="mt-5 flex flex-wrap items-center gap-5">
        <a className="primary" href="#katalog">Lihat stok</a>
        <button onClick={() => {
          setTempo(false); setDue(''); setAdvance(''); setReceipt(undefined); setSupplier(0); setLines([blank()]); setCatalog(undefined); setSelected([]); search.setQuery(''); setReload(reload + 1)
        }}>Pembelian baru</button>
      </div>
    </> : failed ? <p role="alert">Gagal memuat katalog. <button className="underline" onClick={() => setReload(reload + 1)}>Coba lagi</button></p>
      : !catalog ? <p>Memuat katalog…</p>
      : !catalog.suppliers.length || (!pending && !search.query && search.result?.total === 0) ? <p>Tambahkan barang dan pemasok di <a className="underline" href="#katalog">Katalog</a> terlebih dahulu.</p>
      : <form onSubmit={submit}>
        <fieldset className="paper" disabled={busy || !!pending}>
          <label className="max-w-sm">Pemasok
            <select required value={supplier || ''} onChange={e => setSupplier(Number(e.target.value))}>
              <option value="">Pilih pemasok</option>
              {catalog.suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <div className="mt-5 max-w-lg">
            <ProductSearch search={search}/>
            {search.failed ? <p role="alert">Pencarian gagal. <button type="button" onClick={() => setReload(r => r + 1)}>Coba lagi</button></p>
              : !search.result ? <p>Memuat barang…</p>
              : !search.result.total ? <p>Tidak ada barang yang cocok.</p> : null}
          </div>
          {lines.map((line, i) => {
            const product = choices.find(p => p.id === line.product_id)
            const units = product ? packages(product) : []
            return <div className="purchase-row" key={i}>
              <div className="grid gap-2 min-w-0">
              <label>Barang {i + 1}
                <select required value={line.product_id || ''} onChange={e => {
                  const id = Number(e.target.value)
                  const chosen = choices.find(p => p.id === id)
                  change(i, { ...blank(), product_id: id, package: chosen && scannedPackage(chosen, search.query.trim()) })
                  setSelected(choices.filter(p => p.id === id || lines.some((r, j) => j !== i && r.product_id === p.id)))
                }}>
                  <option value="">Pilih barang</option>
                  {choices.map(p => <option key={p.id} value={p.id}
                    disabled={lines.some((row, j) => j !== i && row.product_id === p.id)}>{p.code} · {p.name}</option>)}
                </select>
              </label>
              {product && (units.length > 0 || line.package) && <label>Kemasan {i + 1}
                <select value={line.package?.unit || ''} onChange={e => change(i, {
                  package: units.find(u => u.unit === e.target.value), unit_cost: '',
                })}>
                  <option value="">{product.unit}</option>
                  {units.map(u => <option key={u.unit} value={u.unit}>{u.unit} ({u.factor} {product.unit})</option>)}
                </select>
              </label>}
              {product && <>
                <Nota key={product.id} target={line.package?.unit || product.unit} apply={value => change(i, {unit_cost:value})}/>
                <label>Lokasi {i + 1}
                  <select value={line.location || 'shelf'} onChange={e => change(i, {
                    location: e.target.value === 'warehouse' ? 'warehouse' : undefined,
                  })}>
                    <option value="shelf">Rak</option><option value="warehouse">Gudang</option>
                  </select>
                </label>
                <label>Kedaluwarsa (opsional)
                  <input type="date" value={line.expires_on || ''} onChange={e => change(i, { expires_on: e.target.value || undefined })}/>
                </label>
              </>}
              </div>
              <label>Jumlah {product && '(' + (line.package?.unit || product.unit) + ')'}
                <input type="number" min="1" max="2147483647" required value={line.quantity}
                  onChange={e => change(i, {quantity: e.target.value})}/>
              </label>
              <label>Harga beli per {line.package?.unit || product?.unit || 'unit'} (Rp)
                <input type="number" min="0" required placeholder="2500" value={line.unit_cost}
                  onChange={e => change(i, {unit_cost: e.target.value})}/>
              </label>
              <div><p className="mb-2 text-xs text-slate-600">Subtotal</p><strong>{money(items[i].quantity * items[i].unit_cost)}</strong>
                {line.package && <p className="text-sm">+{Number(line.quantity) * line.package.factor} {product?.unit}</p>}</div>
              <button type="button" disabled={lines.length === 1} aria-label={'Hapus baris ' + (i + 1)}
                onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 size={18}/></button>
            </div>
          })}
          <button type="button" className="flex items-center gap-2 text-brand"
            disabled={lines.some(line => !line.product_id)} onClick={() => setLines([...lines, blank()])}>
            <Plus size={18}/>Tambah baris
          </button>
          <div className="mt-6 border-t border-slate-200 pt-4">
            <label>Pembayaran pembelian
              <select value={tempo ? 'tempo' : 'cash'} onChange={e => { setTempo(e.target.value === 'tempo'); setError('') }}>
                <option value="cash">Tunai lunas</option>
                <option value="tempo">Tempo</option>
              </select>
            </label>
            {tempo && <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label>Uang muka tunai (Rp)
                <input type="number" min="0" max={Math.max(0, total - 1)} placeholder="0" value={advance}
                  onChange={e => setAdvance(e.target.value)}/>
              </label>
              <label>Jatuh tempo (WIB)
                <input type="date" required min={new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date())}
                  value={due} onChange={e => setDue(e.target.value)}/>
              </label>
              <p className="font-bold text-brand">{total > Number(advance) ? 'Sisa utang ' + money(total - Number(advance)) : 'Gunakan tunai jika sudah lunas.'}</p>
            </div>}
          </div>
        </fieldset>
        {error && <p role="alert" className="mt-4 text-red-800">{error}</p>}
        {pending && !busy && <p className="mt-3 text-sm">Kirim ulang untuk memeriksa hasil tanpa menggandakan stok.</p>}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-blush p-6">
          <div><p className="text-sm">{tempo ? 'Total pembelian tempo' : 'Total pembelian tunai'}</p><strong className="text-2xl">{money(total)}</strong></div>
          <button className="primary" disabled={busy}>{busy ? 'Menyimpan…' : pending ? 'Kirim ulang' : 'Simpan pembelian'}</button>
        </div>
      </form>}
  </main>
}
