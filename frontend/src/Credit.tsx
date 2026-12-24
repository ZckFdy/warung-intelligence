import { useEffect, useState } from 'react'
import { apiFetch, date, money, read } from './shop'

type Payment = { amount: number; method: 'cash' | 'transfer'; sale_id: number }
type Bill = {
  id: number; number: string; customer: string; occurred_at: string; credit: number; remaining: number
  payments: (Payment & { request_id: number; occurred_at: string })[]
}
type Attempt = { key: string; payment: Payment; number: string }
export const pendingCollection = 'warung.pendingCollection'

export function Credit({ saved }: { saved: () => void }) {
  const [pending, setPending] = useState<Attempt | null>(() => JSON.parse(sessionStorage.getItem(pendingCollection) || 'null'))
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
    read('receivables').then(data => { if (active) setRows(data.items) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [revision])

  async function collect(attempt: Attempt) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      sessionStorage.setItem(pendingCollection, JSON.stringify(attempt))
      setPending(attempt)
      const response = await apiFetch('/api/v1/repayments', {
        method: 'POST', signal: AbortSignal.timeout(12000),
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body: JSON.stringify(attempt.payment),
      })
      if (!response.ok && ![404, 409, 422].includes(response.status)) throw new Error()
      const data = await response.json()
      sessionStorage.removeItem(pendingCollection)
      setPending(null)
      refresh(r => r + 1)
      if (response.ok) {
        setNotice('Pembayaran ' + money(data.amount) + ' untuk ' + attempt.number + ' tercatat.')
        saved()
      } else setNotice(data.message || 'Periksa kembali data pembayaran.')
    } catch {
      setNotice('Hasil belum diketahui. Kirim ulang tanpa menagih pelanggan lagi.')
    } finally { setBusy(false) }
  }

  const visible = rows?.filter(b => (b.customer + ' ' + b.number).toLowerCase().includes(query.trim().toLowerCase()))
  return <section className="mb-6 grid gap-3">
    <div className="paper">
      <h2 className="text-lg font-bold">Piutang semua tanggal</h2>
      {rows && <p className="my-2 text-2xl font-bold text-brand">{money(rows.reduce((n, b) => n + b.remaining, 0))}</p>}
      <label>Cari nama, kode pelanggan atau nomor struk
        <input type="search" value={query} onChange={e => setQuery(e.target.value)}/>
      </label>
    </div>
    {notice && <p role="status" className="paper">{notice}</p>}
    {pending && <button disabled={busy} className="primary" onClick={() => collect(pending)}>
      {busy ? 'Memeriksa…' : 'Kirim ulang'} · {pending.number} · {money(pending.payment.amount)}
    </button>}
    {failed ? <button onClick={() => refresh(r => r + 1)}>Gagal memuat bon. Coba lagi</button>
      : !visible ? <p>Memuat bon…</p> : !visible.length && <p>Tidak ada bon yang sesuai.</p>}
    {visible?.map(b => <details className="paper wrap-anywhere" key={b.id}>
      <summary className="cursor-pointer font-bold">{b.customer} · {b.number}
        <span className={b.remaining ? 'text-brand' : 'text-emerald-700'}> · {b.remaining ? 'Sisa ' + money(b.remaining) : 'Lunas'}</span>
      </summary>
      <p className="my-3 text-sm">{date(b.occurred_at)} · Bon awal {money(b.credit)}</p>
      {b.payments.map(p => <p key={p.request_id} className="receipt-line text-sm">
        {date(p.occurred_at)} · {p.method === 'cash' ? 'Tunai' : 'Transfer'} <strong>{money(p.amount)}</strong>
      </p>)}
      {b.remaining > 0 && <form className="mt-4" onSubmit={e => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        if (!pending) void collect({ key: crypto.randomUUID(), number: b.number, payment: {
          sale_id: b.id, amount: Number(data.get('amount')), method: data.get('method') as Payment['method'],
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
          <button className="primary justify-center">Catat pembayaran</button>
        </fieldset>
        <p className="mt-2 text-sm text-slate-600">Untuk transfer, periksa rekening sebelum mencatat.</p>
      </form>}
    </details>)}
  </section>
}
