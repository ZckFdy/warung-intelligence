import { useState, type FormEvent } from 'react'
import type { SaleReceipt } from './SaleProof'
import { apiFetch, date, money } from './shop'

type Attempt = { key: string; body: { sale_id: number; kind: string; reason: string } }
export type Refund = { id: number; number: string; occurred_at: string; kind: string; reason: string
  total: number; cash: number; transfer: number; credit: number }
export type Activity = { staff_role: string; action: string; occurred_at: string; reference?: string }
const labels: Record<string, string> = {
  login: 'Masuk', logout: 'Keluar', sale: 'Penjualan', return: 'Retur', void: 'Pembatalan',
  product: 'Tambah barang', edit: 'Ubah barang', catalog: 'Impor produk', opening: 'Stok awal',
  purchase: 'Barang masuk', supplier: 'Tambah pemasok', expense: 'Pengeluaran', cash_event: 'Kas',
  transfer: 'Pindah stok', stock_count: 'Opname', repayment: 'Pembayaran bon', supplier_payment: 'Bayar pemasok',
}

export function Journal({ refunds, activity, open }: { refunds: Refund[]; activity: Activity[]; open: (id: number) => void }) {
  return <>
    {!!refunds.length && <section className="paper mt-5 text-sm">
      <h2 className="font-bold">Retur dan pembatalan ({refunds.length})</h2>
      <p>Omzet dan HPP sudah dikurangi. Daftar penjualan tetap menampilkan struk asli.</p>
      {refunds.map(r => <button className="receipt-line w-full flex-wrap text-left" key={r.id} onClick={() => open(r.id)}>
        <span className="wrap-anywhere"><strong className="text-brand">{labels[r.kind]} · {r.number}</strong>
          <span className="block">{r.reason}</span><small>{date(r.occurred_at)}</small></span>
        <span>Tunai {money(r.cash)} · Transfer {money(r.transfer)} · Bon {money(r.credit)}</span>
      </button>)}
    </section>}
    <details className="paper mt-5 text-sm">
      <summary className="cursor-pointer font-bold text-brand">Aktivitas akun ({activity.length})</summary>
      <div className="max-h-80 overflow-auto">{activity.map((a,i) => <div key={i} className="receipt-line flex-wrap">
        <span>{a.staff_role === 'owner' ? 'Pemilik' : 'Pendamping'} · {date(a.occurred_at)}</span>
        <strong className="wrap-anywhere">{labels[a.action] || a.action} {a.reference}</strong>
      </div>)}</div>
    </details>
  </>
}

export function ReversalForm({ sale, saved }: { sale: SaleReceipt; saved: (stamp: string) => void }) {
  const storage = 'lismatrix.refund.' + sale.id
  const [pending, setPending] = useState<Attempt | null>(() => JSON.parse(sessionStorage.getItem(storage) || 'null'))
  const [kind, setKind] = useState(pending?.body.kind || 'return')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cash = sale.total - (sale.transfer || 0) - (sale.credit || 0)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const attempt = pending ?? { key: crypto.randomUUID(), body: { sale_id: sale.id, kind,
      reason: String(new FormData(event.currentTarget).get('reason')).trim() } }
    setBusy(true)
    setError('')
    try {
      sessionStorage.setItem(storage, JSON.stringify(attempt))
      setPending(attempt)
      const result = await apiFetch('/api/v1/reversals', {
        method: 'POST', body: JSON.stringify(attempt.body), signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
      })
      if (!result.ok && ![404,409,422].includes(result.status)) throw new Error()
      const data = await result.json()
      sessionStorage.removeItem(storage)
      setPending(null)
      if (result.ok) saved(data.occurred_at)
      else setError(data.message)
    } catch {
      setError('Status belum pasti. Periksa kembali struk atau kirim ulang. Jangan kembalikan uang dua kali.')
    } finally { setBusy(false) }
  }
  return <details className="paper mt-4 text-sm" open={!!pending || !!error || undefined}>
    <summary className="cursor-pointer font-bold text-brand">Retur atau batalkan struk</summary>
    <form className="mt-4 grid gap-3" onSubmit={submit}>
      <label>Tindakan<select disabled={!!pending} value={kind} onChange={e => setKind(e.target.value)}>
        <option value="return">Retur seluruh barang</option><option value="void">Batalkan seluruh penjualan</option>
      </select></label>
      <p>{kind === 'return' ? 'Barang kembali ke gudang. Periksa kondisinya sebelum dipindah ke rak.'
        : 'Gunakan jika barang tidak jadi keluar. Stok kembali ke rak asal.'}</p>
      <p>Tunai {money(cash)} · Transfer {money(sale.transfer || 0)} · Bon dibatalkan {money(sale.credit || 0)}</p>
      <p>Dicatat hari ini. Pengembalian uang dilakukan manual. Bon yang sudah dicicil tidak dapat diproses.</p>
      <label>Alasan<input name="reason" maxLength={200} required pattern=".*\S.*" readOnly={!!pending} defaultValue={pending?.body.reason}/></label>
      <label className="!flex items-center gap-2"><input type="checkbox" className="!w-auto" required/>Saya sudah memeriksa seluruh barang dan nominal.</label>
      {error && <p role="alert" className="text-brand">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Menyimpan…' : pending ? 'Kirim ulang' : 'Konfirmasi ' + labels[kind].toLowerCase()}</button>
    </form>
  </details>
}
