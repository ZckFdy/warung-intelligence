import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRightLeft, X } from 'lucide-react'
import { apiFetch, date, money, read } from './shop'

type Lot = {
  id: number; shelf: number; warehouse: number; expires_on: string | null
  days_left: number | null; number: string | null
}
type Move = { request_id: number; lot_id: number; occurred_at: string; shelf_delta: number }
export const reasons = { count: 'Opname', damaged: 'Rusak', expired: 'Kedaluwarsa', missing: 'Hilang', family: 'Diambil keluarga' }
type Reason = keyof typeof reasons
type Count = { key: string; product_id: number; lot_id: number; location: 'shelf' | 'warehouse'
  expected: number; counted: number; reason: Reason; note: string }
type Attempt = Count | { key: string; lot_id: number; destination: 'shelf' | 'warehouse'; quantity: number }

export function Locations({ product, close }: {
  product: { id: number; name: string; unit: string }; close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const key = 'lismatrix.transfer.' + product.id
  const [data, setData] = useState<{ lots: Lot[]; transfers: Move[] }>()
  const [pending, setPending] = useState<Attempt | null>(() => JSON.parse(sessionStorage.getItem(key) || 'null'))
  const [includeEmpty, setIncludeEmpty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [revision, refresh] = useState(0)
  const [failed, setFailed] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let active = true
    setData(undefined)
    setFailed(false)
    read('products/' + product.id + '/locations' + (includeEmpty ? '?include_empty=true' : '')).then(result => {
      if (active) setData(result)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [product.id, revision, includeEmpty])

  async function send(attempt: Attempt) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      sessionStorage.setItem(key, JSON.stringify(attempt))
      setPending(attempt)
      const { key: requestKey, ...body } = attempt
      const response = await apiFetch('counted' in body ? '/api/v1/stock-counts' : '/api/v1/transfers', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': requestKey },
        body: JSON.stringify(body), signal: AbortSignal.timeout(12000),
      })
      if (!response.ok && ![404, 409, 422].includes(response.status)) throw new Error()
      const result = await response.json()
      sessionStorage.removeItem(key)
      setPending(null)
      setNotice(!response.ok ? result.message || 'Periksa jumlah dan alasan.'
        : 'counted' in body ? 'Opname tersimpan. Selisih ' + result.delta + ' ' + product.unit + ' · Nilai ' + money(result.amount)
        : 'Pemindahan tersimpan.')
      refresh(n => n + 1)
    } catch {
      setNotice('Belum ada konfirmasi. Kirim ulang catatan yang sama.')
    } finally { setBusy(false) }
  }

  function submit(event: FormEvent<HTMLFormElement>, lot: Lot) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const destination = fields.get('destination') === 'shelf' ? 'shelf' : 'warehouse'
    void send({ key: crypto.randomUUID(), lot_id: lot.id, destination, quantity: Number(fields.get('quantity')) })
  }

  return <dialog ref={dialog} aria-label="Rak dan gudang" onCancel={e => busy ? e.preventDefault() : close()}>
    <div className="flex justify-between gap-2">
      <h2 className="text-lg font-bold">Rak dan gudang</h2>
      <button disabled={busy} aria-label="Tutup" onClick={close}><X/></button>
    </div>
    <p className="mb-4">{product.name} · {product.unit}</p>
    {notice && <p role="status" className="rounded-lg bg-neutral-100 p-3">{notice}</p>}
    {pending && !busy && <button className="primary my-2" onClick={() => send(pending)}>Kirim ulang</button>}
    {failed ? <button onClick={() => refresh(n => n + 1)}>Gagal memuat. Coba lagi</button>
      : !data ? <p>Memuat…</p> : <>
        <button type="button" disabled={busy || !!pending} className="my-3 text-sm font-bold text-brand underline"
          onClick={() => setIncludeEmpty(!includeEmpty)}>{includeEmpty ? 'Sembunyikan batch kosong' : 'Tampilkan batch kosong untuk opname'}</button>
        {!data.lots.length && <p>{includeEmpty ? 'Belum ada batch. Catat pembelian di Barang masuk.' : 'Belum ada stok.'}</p>}
        {data.lots.map(lot => {
          const expired = lot.days_left !== null && lot.days_left <= 0
          const toShelf = !expired && lot.warehouse > 0
          return <section key={lot.id} className="border-t border-neutral-200 py-4">
            <strong>Batch #{lot.id} · {lot.number || 'Saldo awal'}</strong>
            <p className={expired ? 'text-brand' : lot.days_left !== null && lot.days_left <= 30 ? 'text-amber-800' : 'text-slate-600'}>
              {lot.expires_on ? (expired ? 'Kedaluwarsa ' : 'Berlaku sebelum ') + lot.expires_on : 'Tanpa tanggal'}
            </p>
            <p className="my-2 font-bold">Rak {lot.shelf} · Gudang {lot.warehouse}</p>
            {(toShelf || lot.shelf > 0) && <form onSubmit={e => submit(e, lot)}><fieldset className="grid gap-2" disabled={busy || !!pending}>
              <label>Arah pemindahan<select name="destination">
                {toShelf && <option value="shelf">Gudang → Rak</option>}
                {lot.shelf > 0 && <option value="warehouse">Rak → Gudang</option>}
              </select></label>
              <div className="flex items-end gap-2">
                <label>Jumlah ({product.unit})<input name="quantity" type="number" min="1" max={Math.max(lot.shelf,lot.warehouse)} required/></label>
                <button className="primary"><ArrowRightLeft size={16}/>Pindahkan</button>
              </div>
            </fieldset></form>}
            <CountForm lot={lot} product={product} locked={busy || !!pending} send={send}/>
          </section>
        })}
        <h3 className="font-bold">Riwayat pemindahan · 20 terakhir</h3>
        {!data.transfers.length && <p>Belum ada pemindahan.</p>}
        {data.transfers.map(t => <div key={t.request_id} className="mt-3">
          <strong>#{t.lot_id} · {t.shelf_delta > 0 ? 'Gudang → Rak' : 'Rak → Gudang'} · {Math.abs(t.shelf_delta)} {product.unit}</strong>
          <p className="text-xs">{date(t.occurred_at)}</p>
        </div>)}
      </>}
  </dialog>
}

function CountForm({ lot, product, locked, send }: {
  lot: Lot; product: { id: number; unit: string }; locked: boolean; send: (attempt: Count) => void
}) {
  const [location, setLocation] = useState<'shelf' | 'warehouse'>(lot.shelf ? 'shelf' : 'warehouse')
  const [reason, setReason] = useState<Reason>('count')
  const [count, setCount] = useState('')
  const expected = lot[location]
  const delta = Number(count) - expected
  const expired = lot.days_left != null && lot.days_left <= 0
  const invalid = (reason !== 'count' && delta >= 0) || (expired && location === 'shelf' && delta > 0)
  return <details className="mt-3 rounded-xl bg-slate-50 p-3">
    <summary className="cursor-pointer font-bold text-brand">Opname dan koreksi</summary>
    <form onSubmit={e => {
      e.preventDefault()
      if (locked || invalid || !count) return
      send({ key: crypto.randomUUID(), product_id: product.id, lot_id: lot.id, location, expected,
        counted: Number(count), reason, note: String(new FormData(e.currentTarget).get('note')).trim() })
    }}>
      <fieldset disabled={locked} className="mt-3 grid gap-3">
        <label>Lokasi hitung<select value={location} onChange={e => {
          setLocation(e.target.value as 'shelf' | 'warehouse'); setCount('')
        }}>
          <option value="shelf">Rak · {lot.shelf}</option>
          <option value="warehouse">Gudang · {lot.warehouse}</option>
        </select></label>
        <label>Alasan koreksi<select value={reason} onChange={e => setReason(e.target.value as Reason)}>
          {Object.entries(reasons).map(([key, label]) =>
            <option key={key} value={key} disabled={(expired && key === 'family') ||
              (key === 'expired' && lot.days_left != null && lot.days_left > 0)}>{label}</option>)}
        </select></label>
        <label>Sisa fisik ({product.unit})<input required type="number" min="0" max="2147483647"
          value={count} onChange={e => setCount(e.target.value)}/></label>
        <p className="text-sm">Masukkan sisa setelah barang dipisahkan. Stok sistem {expected} {product.unit}.</p>
        {count && <strong>Selisih {delta > 0 ? '+' : ''}{delta} {product.unit}</strong>}
        {count && invalid && <p role="alert">{reason !== 'count' ? 'Alasan ini hanya untuk pengurangan stok.' : 'Batch kedaluwarsa tidak boleh ditambah ke rak.'}</p>}
        <label>Catatan opname<input name="note" required pattern=".*\S.*" maxLength={200}/></label>
        <button className="primary justify-center" disabled={invalid || !count}>Simpan opname</button>
      </fieldset>
    </form>
  </details>
}
