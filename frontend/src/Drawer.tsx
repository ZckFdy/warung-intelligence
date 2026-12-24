import { useEffect, useState, type FormEvent } from 'react'
import { apiFetch, date, money } from './shop'

const labels = { open: 'Modal awal', in: 'Kas masuk lain', out: 'Kas keluar lain', withdraw: 'Pengambilan pribadi', close: 'Tutup kas' }
type Kind = keyof typeof labels
type Entry = { kind: Kind; amount: number; note: string | null; expected?: number; movements?: number }
type Attempt = { key: string; data: Entry & { business_day: string } }
export type DrawerState = {
  status: 'unopened' | 'open' | 'closed' | 'recount'
  opening: number | null; incoming: number; outgoing: number; expected: number | null
  movements: number; counted: number | null; difference: number | null
  events: (Entry & { request_id: number; occurred_at: string })[]
}
export const drawerKey = 'warung.pendingDrawer'
const difference = (n: number) => n === 0 ? 'Kas cocok' : (n > 0 ? 'Lebih ' : 'Kurang ') + money(Math.abs(n))
const hour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', hourCycle: 'h23' }).format())

export function Drawer({ drawer: d, day, today, refresh }: {
  drawer: DrawerState; day: string; today: string; refresh: (message: string) => void
}) {
  const [pending, setPending] = useState<Attempt | null>(() => JSON.parse(sessionStorage.getItem(drawerKey) || 'null'))
  const [kind, setKind] = useState<Kind>()
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [late, setLate] = useState(hour() >= 22)
  useEffect(() => {
    const timer = setInterval(() => setLate(hour() >= 22), 30000)
    return () => clearInterval(timer)
  }, [])
  const opened = d.opening != null
  const closed = d.status === 'closed'
  const current = day === today
  const choices: Kind[] = !opened ? (current ? ['open'] : []) : closed ? []
    : current ? ['in', 'out', 'withdraw', 'close'] : ['close']

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || (!kind && !pending)) return
    const fields = new FormData(e.currentTarget)
    const attempt = pending ?? { key: crypto.randomUUID(), data: {
      business_day: day, kind: kind!, amount: Number(amount), note: String(fields.get('note') || '').trim() || null,
      ...(kind === 'close' ? { expected: d.expected!, movements: d.movements } : {}),
    } }
    setBusy(true)
    setError('')
    try {
      sessionStorage.setItem(drawerKey, JSON.stringify(attempt))
      setPending(attempt)
      const res = await apiFetch('/api/v1/cash-events', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body: JSON.stringify(attempt.data), signal: AbortSignal.timeout(12000),
      })
      if (!res.ok && ![409, 422].includes(res.status)) throw new Error()
      const row = await res.json()
      if (JSON.parse(sessionStorage.getItem(drawerKey) || 'null')?.key === attempt.key) sessionStorage.removeItem(drawerKey)
      setPending(null)
      refresh(res.ok ? labels[attempt.data.kind] + ' · ' + money(row.amount) + ' tersimpan untuk ' + row.business_day
        : row.message || 'Periksa nominal dan keterangan kas.')
    } catch {
      setError('Hasil belum diketahui. Kirim ulang catatan yang sama.')
    } finally { setBusy(false) }
  }

  return <section className="paper mt-5 wrap-anywhere" aria-label="Kas laci">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold">Kas laci</h2>
      <span className="rounded-lg bg-blush px-3 py-1 text-sm font-bold text-brand">
        {{ unopened: 'Belum dibuka', open: 'Aktif', closed: 'Ditutup', recount: 'Hitung ulang' }[d.status]}
      </span>
    </div>
    {d.status === 'recount' ? <p className="mt-3 font-bold text-brand">Ada transaksi tunai setelah penutupan. Hitung ulang laci.</p>
      : current && late && !closed && <p className="mt-3 font-bold text-brand">Sudah pukul 22.00 WIB atau lebih. Periksa kas sebelum pulang.</p>}
    {!opened && current && <p className="mt-3 text-sm">Isi uang di laci sebelum transaksi pertama. Semua transaksi tunai hari ini sudah ikut dihitung.</p>}
    <div className="my-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
      <div>Modal awal<strong className="block">{opened ? money(d.opening!) : '—'}</strong></div>
      <div>Masuk<strong className="block">{money(d.incoming)}</strong></div>
      <div>Keluar<strong className="block">{money(d.outgoing)}</strong></div>
      <div>Saldo sistem<strong className="block text-brand">{opened ? money(d.expected!) : '—'}</strong></div>
    </div>
    {d.counted != null && <p className="mb-3 font-bold">Hitungan terakhir {money(d.counted)} · {difference(d.difference!)}</p>}
    {!pending && <div className="flex flex-wrap gap-2">{choices.map(k =>
      <button key={k} className="rounded-xl border px-3 py-2 text-sm font-bold text-brand aria-pressed:bg-blush"
        aria-pressed={kind === k} onClick={() => { setKind(kind === k ? undefined : k); setAmount(''); setError('') }}>
        {k === 'open' ? 'Buka kas' : labels[k]}
      </button>)}</div>}
    {(pending || kind) && <form key={kind} className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4" onSubmit={submit}>
      {pending ? <p>{labels[pending.data.kind]} · {money(pending.data.amount)} · {pending.data.business_day}</p> : <>
        <p className="text-sm">{kind === 'close' ? 'Hitung uang fisik setelah transaksi terakhir. Periksa selisih sebelum menyimpan.'
          : kind === 'open' ? 'Modal awal hanya dapat dicatat satu kali per hari.'
          : 'Jangan catat ulang penjualan, pembelian, bon, pembayaran pemasok atau biaya operasional di sini.'}</p>
        <label>{kind === 'close' ? 'Uang fisik' : labels[kind!]} (Rp)
          <input type="number" required min={kind === 'open' || kind === 'close' ? 0 : 1}
            max="9007199254740991" value={amount} onChange={e => setAmount(e.target.value)}/>
        </label>
        {kind === 'close' && amount && <strong>{difference(Number(amount) - d.expected!)}</strong>}
        <label>Keterangan {kind === 'open' || kind === 'close' ? '(opsional)' : '(wajib)'}
          <input name="note" maxLength={200} required={kind !== 'open' && kind !== 'close'} pattern=".*\S.*"/>
        </label>
      </>}
      {error && <p role="alert" className="text-brand">{error}</p>}
      <button disabled={busy} className="primary justify-center">{busy ? 'Menyimpan…' : pending ? 'Kirim ulang' :
        kind === 'close' ? 'Konfirmasi tutup kas' : 'Simpan catatan kas'}</button>
    </form>}
    {!!d.events.length && <details className="mt-4 text-sm">
      <summary className="cursor-pointer font-bold">Riwayat kas manual ({d.events.length})</summary>
      {d.events.map(e => <div className="receipt-line" key={e.request_id}>
        <div>{labels[e.kind]} · {date(e.occurred_at)}<p>{e.note}</p>
          {e.kind === 'close' && <p>Sistem {money(e.expected!)} · {difference(e.amount - e.expected!)}</p>}
        </div><strong>{money(e.amount)}</strong>
      </div>)}
    </details>}
  </section>
}
