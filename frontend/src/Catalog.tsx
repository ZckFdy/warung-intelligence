import { ScanEntry } from './ScanEntry'
import { ExcelImport } from './ExcelImport'
import { Scanner } from './Scanner'
import { apiFetch } from './shop'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight, Package, Plus, Search, Truck, X } from 'lucide-react'
import { Locations } from './Locations'
import { Movements } from './Receiving'

type Kind = 'products' | 'suppliers'
type Supplier = { id: number; name: string; note: string | null }
type Product = import("./units").Units & {
  photo_url?:string; brand?:string; id: number; name: string; code: string; category: string | null; unit: string
  wholesale_min?: number; wholesale_price?: number; barcode?: string | null; warehouse: number; available: number; soon: number; expired: number
  sale_price: number; minimum_stock: number; quantity: number; status: string
}
type Listing = { items: (Product | Supplier)[]; total: number; limit: number }
const rupiah = new Intl.NumberFormat('id-ID')
const labels = { products: 'barang', suppliers: 'pemasok' }

function EntryForm({ kind, close, saved, editing }: {
  kind: Kind; editing?: Product; close: () => void; saved: (name: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [barcode, setBarcode] = useState(editing?.barcode ?? '')
  const [pack, setPack] = useState(editing?.pack_barcode ?? '')
  const [box, setBox] = useState(editing?.case_barcode ?? '')
  const [unit, setUnit] = useState(editing?.unit ?? '')
  const product = kind === 'products'
  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    const sizes = {
      pack_size: Number(fields.pack_size || 0), case_size: Number(fields.case_size || 0),
    }
    const tier = { wholesale_min: Number(fields.wholesale_min), wholesale_price: Number(fields.wholesale_price) }
    if (product && (tier.wholesale_min || tier.wholesale_price) &&
        (tier.wholesale_min < 2 || tier.wholesale_price < 1 || tier.wholesale_price >= Number(fields.sale_price))) {
      return setError('Isi minimum 2 satuan atau lebih dan harga grosir di bawah harga jual.')
    }
    const payload = editing ? {
      ...(tier.wholesale_min !== (editing.wholesale_min || 0) || tier.wholesale_price !== (editing.wholesale_price || 0) ? tier : {}),
      ...(barcode.trim() !== (editing.barcode || '') ? { barcode: barcode.trim() || null } : {}),
      ...(pack.trim() !== (editing.pack_barcode || '') ? {pack_barcode:pack.trim() || null} : {}),
      ...(box.trim() !== (editing.case_barcode || '') ? {case_barcode:box.trim() || null} : {}),
      ...(sizes.pack_size !== (editing.pack_size || 0) ? { pack_size: sizes.pack_size } : {}),
      ...(sizes.case_size !== (editing.case_size || 0) ? { case_size: sizes.case_size } : {}),
      sale_price: Number(fields.sale_price), minimum_stock: Number(fields.minimum_stock),
    } : product ? {
      ...fields, ...sizes, ...tier, barcode: barcode.trim() || null, sale_price: Number(fields.sale_price), minimum_stock: Number(fields.minimum_stock),
      category: fields.category || null,
    } : { ...fields, note: fields.note || null }
    setBusy(true)
    setError('')
    try {
      const response = await apiFetch('/api/v1/' + kind + (editing ? '/' + editing.id : ''), {
        method: editing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(10000),
      })
      const data = await response.json()
      if (!response.ok) {
        setError(data.message || 'Periksa kembali isian formulir.')
        if (response.status === 409) form.querySelector('input')?.focus()
        return
      }
      saved(data.name)
    } catch {
      setError('Penyimpanan belum terkonfirmasi. Periksa daftar sebelum mencoba lagi.')
    } finally {
      setBusy(false)
    }
  }

  return <dialog ref={dialog} aria-labelledby="entry-title" onCancel={e => busy ? e.preventDefault() : close()}>
    <form onSubmit={submit}>
      <div className="flex items-center justify-between">
        <h2 id="entry-title" className="text-xl font-extrabold">{editing ? 'Ubah ' + editing.name : 'Tambah ' + labels[kind]}</h2>
        <button type="button" aria-label="Tutup" disabled={busy} onClick={close}><X size={21}/></button>
      </div>
      <fieldset disabled={busy} className="my-6 grid gap-4">
        {product && !editing && <label>Kode barang<input required name="code" placeholder="MI01" pattern=".*\S.*"/></label>}
        {!editing && <label>Nama {labels[kind]}<input required name="name" pattern=".*\S.*" placeholder={product ? 'Mi Instan' : 'Toko Jaya'}/></label>}
        {product ? <>
          <div className="flex items-end gap-2">
            <label className="grow">Barcode (opsional)<input value={barcode} maxLength={64}
              placeholder="Pindai atau ketik" onChange={e => setBarcode(e.target.value)}/></label>
            <Scanner onCode={setBarcode}/>
          </div>
          {editing && <>
            <div className="flex items-end gap-2"><label className="grow">Barcode renteng / pak<input value={pack} onChange={e => setPack(e.target.value)}/></label><Scanner label="Pindai pak" onCode={setPack}/></div>
            <div className="flex items-end gap-2"><label className="grow">Barcode dus<input value={box} onChange={e => setBox(e.target.value)}/></label><Scanner label="Pindai dus" onCode={setBox}/></div>
          </>}
          {!editing && <div className="grid grid-cols-2 gap-3">
            <label>Kategori (opsional)<input name="category" placeholder="Makanan"/></label>
            <label>Satuan<input required name="unit" value={unit} onChange={e => setUnit(e.target.value)} pattern=".*\S.*" placeholder="bungkus"/></label>
          </div>}
          <div className="grid grid-cols-2 gap-3">
            <label>Harga jual (Rp)<input required type="number" name="sale_price" min="1" max="9007199254740991" placeholder="3500" defaultValue={editing?.sale_price}/></label>
            <label>Stok minimum<input required type="number" name="minimum_stock" min="0" max="2147483647" defaultValue={editing?.minimum_stock ?? 0}/></label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label>Minimum grosir<input type="number" min="2" max="2147483647" name="wholesale_min"
              placeholder="Opsional" defaultValue={editing?.wholesale_min || ''}/></label>
            <label>Harga grosir (Rp)<input type="number" min="1" max="9007199254740991" name="wholesale_price"
              placeholder="Per satuan" defaultValue={editing?.wholesale_price || ''}/></label>
          </div>
          <p className="text-xs text-slate-600">Harga grosir berlaku untuk semua {unit || 'satuan'} saat jumlah minimum tercapai. Kosongkan keduanya untuk menonaktifkan.</p>
          <p className="text-sm text-slate-600">Harga jual dan stok minimum per {unit || 'satuan dasar'}. Untuk barang timbang, gunakan gram. 1 kg = 1.000 gram.</p>
          <div className="grid grid-cols-2 gap-3">
            {unit.trim().toLowerCase() !== 'pak' && <label>Isi 1 pak<input type="number" min="2" max="2147483647"
              name="pack_size" placeholder="Opsional" defaultValue={editing?.pack_size || ''}/></label>}
            {unit.trim().toLowerCase() !== 'dus' && <label>Isi 1 dus<input type="number" min="2" max="2147483647"
              name="case_size" placeholder="Opsional" defaultValue={editing?.case_size || ''}/></label>}
          </div>
          <p className="text-xs text-slate-600">Masukkan isi kemasan dalam {unit || 'satuan dasar'}. Kosongkan jika tidak digunakan.</p>
          <p className="rounded-xl bg-neutral-100 p-3 text-sm">{editing ? 'Harga baru berlaku untuk penjualan berikutnya. Struk lama tetap sama.' : 'Stok awal 0. Stok bertambah saat barang masuk dicatat.'}</p>
        </> : <label>Catatan (opsional)<textarea name="note" rows={3}/></label>}
      </fieldset>
      {error && <p role="alert" className="mb-4 text-sm text-red-800">{error}</p>}
      <div className="flex justify-end gap-4">
        <button type="button" disabled={busy} onClick={close}>Batal</button>
        <button className="primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan ' + labels[kind]}</button>
      </div>
    </form>
  </dialog>
}

export function Catalog() {
  const [kind, setKind] = useState<Kind>('products')
  const [exact, setExact] = useState(false)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<Listing>()
  const [failure, setFailure] = useState(false)
  const [editing, setEditing] = useState<Product>()
  const [adding, setAdding] = useState(false)
  const [locations, setLocations] = useState<Product>()
  const [expiry, setExpiry] = useState('')
  const [selected, setSelected] = useState<Product>()
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const product = kind === 'products'

  useEffect(() => {
    const controller = new AbortController()
    setFailure(false)
    setResult(undefined)
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ [exact ? 'barcode' : 'q']: query.trim(), page: String(page) })
      if (expiry) params.set('expiry', expiry)
      if (status) params.set('status', status)
      try {
        const response = await apiFetch('/api/v1/' + kind + '?' + params, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        })
        if (!response.ok) throw new Error()
        const data = await response.json()
        if (!controller.signal.aborted) setResult(data)
      } catch {
        if (!controller.signal.aborted) setFailure(true)
      }
    }, 200)
    return () => { clearTimeout(timer); controller.abort() }
  }, [kind, query, status, expiry, page, revision, exact])

  function resetFilters() {
    setExact(false)
    setQuery('')
    setStatus('')
    setExpiry('')
    setPage(1)
    setNotice('')
  }

  const searchLabel = product ? 'Cari nama atau kode barang' : 'Cari nama pemasok'
  return <main className="wrap catalog py-9 sm:py-14">
    <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Katalog</h1>
      <button className="primary" onClick={() => { setNotice(''); setAdding(true) }}><Plus size={18}/>Tambah {labels[kind]}</button>
    </div>
    {product && <ScanEntry saved={() => {resetFilters(); setRevision(r => r + 1)}}/>}
    {product && <ExcelImport saved={(count, opening) => {
      resetFilters(); setNotice(opening ? 'Stok awal ' + count + ' produk tersimpan.' : count + ' produk berhasil diimpor. Stok awal nol.'); setRevision(r => r + 1)
    }}/>}
    {notice && <p role="status" className="mb-4 rounded-xl bg-emerald-50 p-4 text-sm text-[#095c43]">{notice}</p>}
    <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
      <div className="flex gap-6 border-b border-neutral-200 px-5">
        {(['products', 'suppliers'] as const).map(key =>
          <button key={key} className="kind" aria-pressed={kind === key}
            onClick={() => { setKind(key); resetFilters() }}>
            {key === 'products' ? <><Package size={18}/>Barang</> : <><Truck size={18}/>Pemasok</>}
          </button>)}
      </div>
      <div className="flex flex-col flex-wrap gap-3 p-5 sm:flex-row">
        <div className="relative grow">
          <Search className="absolute top-3 left-3 text-slate-500" size={18}/>
          <input type="search" aria-label={searchLabel} placeholder={searchLabel} value={query}
            onChange={e => { setExact(false); setQuery(e.target.value); setPage(1); setNotice('') }}/>
        </div>
        {product && <Scanner onCode={value => { resetFilters(); setExact(true); setQuery(value) }}/>}
        {product && <select aria-label="Kedaluwarsa" value={expiry} onChange={e => { setExpiry(e.target.value); setPage(1) }}>
          <option value="">Semua tanggal</option><option value="soon">Dalam 30 hari</option>
          <option value="expired">Sudah kedaluwarsa</option>
        </select>}
        {product && <select aria-label="Status stok" value={status} onChange={e => { setStatus(e.target.value); setPage(1) }}>
          <option value="">Semua status stok</option><option value="aman">Aman</option>
          <option value="menipis">Menipis</option><option value="habis">Habis</option>
        </select>}
      </div>
      {failure ? <p role="alert" className="p-8 text-center">Katalog gagal dimuat. <button className="underline" onClick={() => setRevision(r => r + 1)}>Coba lagi</button></p>
        : !result ? <p className="p-8 text-center">Memuat…</p>
        : !result.total ? <p className="p-10 text-center text-slate-600">{query || status || expiry ? 'Tidak ada hasil yang cocok.' : 'Belum ada ' + labels[kind] + '.'}</p>
        : <>
          <div className="overflow-x-auto">
            <table>
              <thead><tr>{(product ? ['Barang', 'Harga jual', 'Stok', 'Minimum', 'Status'] : ['Nama pemasok', 'Catatan']).map(title => <th key={title}>{title}</th>)}</tr></thead>
              <tbody>{result.items.map(item => <tr key={item.id}>
                {'code' in item ? <>
                  <td>{item.photo_url && <a target="_blank" rel="noreferrer" href={'https://world.openfoodfacts.org/product/'+encodeURIComponent(item.barcode || '')}>
                    <img loading="lazy" referrerPolicy="no-referrer" src={item.photo_url} alt="Open Food Facts · CC BY-SA"
                      className="mb-1 h-14 w-14 object-contain" onError={e => {e.currentTarget.hidden=true}}/></a>}
                    <strong>{item.name}</strong>{item.brand && <small className="block">{item.brand}</small>}<div className="mt-1 text-xs text-slate-500">{item.code}{item.category && ' · ' + item.category}</div>
                    {item.barcode && <div className="text-xs text-slate-600">{item.barcode}</div>}
                    <button className="mt-2 text-brand underline" onClick={() => setSelected(item)}>Riwayat stok</button>
                    <button className="block text-brand underline" onClick={() => setLocations(item)}>Rak dan gudang</button></td>
                  <td>Rp{rupiah.format(item.sale_price)}
                    {!!item.wholesale_min && <small className="block">Mulai {item.wholesale_min} · Rp{rupiah.format(item.wholesale_price!)}</small>}
                    <button className="mt-1 block text-brand underline" onClick={() => setEditing(item)}>Ubah harga</button></td><td><span>{item.quantity} {item.unit}</span>
                    {item.warehouse != null && <div className="mt-1 text-xs">Rak {item.quantity - item.warehouse} · Gudang {item.warehouse}<br/>Siap jual {item.available}</div>}
                    {item.expired > 0 && <p className="text-xs text-brand">{item.expired} kedaluwarsa</p>}
                    {item.soon > 0 && <p className="text-xs text-amber-800">{item.soon} dalam 30 hari</p>}</td><td>{item.minimum_stock}</td>
                  <td><span className={'stock ' + item.status}>{item.status}</span></td>
                </> : <><td><strong>{item.name}</strong></td><td className="whitespace-pre-wrap">{item.note || '—'}</td></>}
              </tr>)}</tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-neutral-200 px-5 py-4 text-sm text-slate-600">
            {result.total} {labels[kind]}
            {result.total > result.limit && <div className="flex items-center gap-3">
              <button aria-label="Sebelumnya" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft/></button>
              {page} / {Math.ceil(result.total / result.limit)}
              <button aria-label="Berikutnya" disabled={page * result.limit >= result.total} onClick={() => setPage(page + 1)}><ChevronRight/></button>
            </div>}
          </div>
        </>}
    </section>
    {locations && <Locations product={locations} close={() => { setLocations(undefined); setRevision(r => r + 1) }}/>}
    {selected && <Movements product={selected} close={() => setSelected(undefined)}/>}
    {editing && <EntryForm kind="products" editing={editing} close={() => setEditing(undefined)} saved={name => {
      setEditing(undefined); setNotice(name + ' berhasil diperbarui.'); setRevision(r => r + 1)
    }}/>}
    {adding && <EntryForm kind={kind} close={() => setAdding(false)} saved={name => {
      setAdding(false); resetFilters(); setNotice(name + ' berhasil disimpan.'); setRevision(r => r + 1)
    }}/>}
  </main>
}
