import { useEffect, useState } from 'react'
import { apiFetch, date, money, read } from './shop'

type Payment = { amount: number; method: 'cash' | 'transfer'; sale_id?: number; purchase_id?: number }
type Bill = {
  id: number; number: string; customer?: string; supplier_name?: string; due_on?: string; days_left?: number; occurred_at: string; credit: number; remaining: number
  payments: (Payment & { request_id: number; occurred_at: string })[]
}
type Attempt = { key: string; payment: Payment; number: string }
export const pendingCollection = 'warung.pendingCollection'

export const pendingSupplier = 'warung.pendingSupplier'

function dueLabel(days: number) {
  if (days < 0) return 'Terlambat ' + -days + ' hari'
  if (!days) return 'Jatuh tempo hari ini'
  return 'Jatuh tempo ' + days + ' hari lagi'
}

export function Credit({ saved, supplier = false }: { saved: () => void; supplier?: boolean }) {
  const storage = supplier ? pendingSupplier : pendingCollection
  const [pending, setPending] = useState<Attempt | null>(() => JSON.parse(sessionStorage.getItem(storage) || 'null'))
  const [rows, setRows] = useState<Bill[]>()
  const [revision, refresh] = useState(0)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => {
    let active = true
    setFailed(false)
    setRows(undefined)
    read(supplier ? 'payables' : 'receivables').then(data => { if (active) setRows(data.items) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [revision, supplier])

  async function collect(attempt: Attempt) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      sessionStorage.setItem(storage, JSON.stringify(attempt))
      setPending(attempt)
      const response = await apiFetch(supplier ? '/api/v1/supplier-payments' : '/api/v1/repayments', {
        method: 'POST', signal: AbortSignal.timeout(12000),
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body: JSON.stringify(attempt.payment),
      })
      if (!response.ok && ![404, 409, 422].includes(response.status)) throw new Error()
      const data = await response.json()
      sessionStorage.removeItem(storage)
      setPending(null)
      refresh(r => r + 1)
      if (response.ok) {
        setNotice('Pembayaran ' + money(data.amount) + ' untuk ' + attempt.number + ' tercatat.')
        saved()
      } else setNotice(data.message || 'Periksa kembali data pembayaran.')
    } catch {
      setNotice(supplier ? 'Hasil belum diketahui. Kirim ulang catatan tanpa membayar pemasok lagi.'
        : 'Hasil belum diketahui. Kirim ulang tanpa menagih pelanggan lagi.')
    } finally { setBusy(false) }
  }

  const visible = rows?.filter(b => ((b.supplier_name || b.customer) + ' ' + b.number).toLowerCase().includes(query.trim().toLowerCase()))
  return <section className="mb-6 grid gap-3">
    <div className="paper">
      <h2 className="text-lg font-bold">{supplier ? 'Sisa utang semua pemasok' : 'Piutang semua tanggal'}</h2>
      {rows && <p className="my-2 text-2xl font-bold text-brand">{money(rows.reduce((n, b) => n + b.remaining, 0))}</p>}
      <label>{supplier ? 'Cari pemasok atau nomor pembelian' : 'Cari nama, kode pelanggan atau nomor struk'}
        <input type="search" value={query} onChange={e => setQuery(e.target.value)}/>
      </label>
    </div>
    {notice && <p role="status" className="paper">{notice}</p>}
    {pending && <button disabled={busy} className="primary" onClick={() => collect(pending)}>
      {busy ? 'Memeriksa…' : 'Kirim ulang'} · {pending.number} · {money(pending.payment.amount)}
    </button>}
    {failed ? <button onClick={() => refresh(r => r + 1)}>Gagal memuat riwayat. Coba lagi</button>
      : !visible ? <p>Memuat riwayat…</p> : !visible.length && <p>Tidak ada tagihan yang sesuai.</p>}
    {supplier && query && visible && <p className="font-bold">Sisa sesuai pencarian {money(visible.reduce((sum, b) => sum + b.remaining, 0))}</p>}
    {visible?.map(b => <details className="paper wrap-anywhere" key={b.id}>
      <summary className="cursor-pointer font-bold">{b.supplier_name || b.customer} · {b.number}
        <span className={b.remaining ? 'text-brand' : 'text-emerald-700'}> · {b.remaining ? 'Sisa ' + money(b.remaining) : 'Lunas'}</span>
        {b.due_on && <span className={'block mt-1 text-sm ' + (b.remaining && b.days_left! <= 7 ? 'text-brand' : 'text-slate-600')}>
          {b.remaining > 0 && dueLabel(b.days_left!) + ' · '}{b.due_on.split('-').reverse().join('/')}
        </span>}
      </summary>
      <p className="my-3 text-sm">{date(b.occurred_at)} · {supplier ? 'Utang awal' : 'Bon awal'} {money(b.credit)}</p>
      {b.payments.map(p => <p key={p.request_id} className="receipt-line text-sm">
        {date(p.occurred_at)} · {p.method === 'cash' ? 'Tunai' : 'Transfer'} <strong>{money(p.amount)}</strong>
      </p>)}
      {b.remaining > 0 && <form className="mt-4" onSubmit={e => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        if (!pending) void collect({ key: crypto.randomUUID(), number: b.number, payment: {
          ...(supplier ? { purchase_id: b.id } : { sale_id: b.id }), amount: Number(data.get('amount')), method: data.get('method') as Payment['method'],
        } })
      }}>
        <fieldset disabled={busy || !!pending} className="grid gap-3 sm:grid-cols-2">
          <label>Jumlah dibayar (Rp)<input name="amount" type="number" min="1" max={b.remaining} required/></label>
          <label>Metode pembayaran<select name="method">
            <option value="cash">Tunai</option><option value="transfer">Transfer</option>
          </select></label>
          <button className="text-left text-brand" type="button" onClick={e => {
            const input = e.currentTarget.form!.querySelector('input')!
            input.value = String(b.remaining)
          }}>Isi sisa penuh</button>
          <button className="primary justify-center">{supplier ? 'Catat pembayaran pemasok' : 'Catat pembayaran'}</button>
        </fieldset>
        <p className="mt-2 text-sm text-slate-600">{supplier ? 'Catat hanya setelah membayar pemasok. Aplikasi tidak mengirim uang.' : 'Untuk transfer, periksa rekening sebelum mencatat.'}</p>
      </form>}
    </details>)}
  </section>
}
