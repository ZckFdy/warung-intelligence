import { Journal, ReversalForm, type Activity, type Refund } from './Reversals'
import { Drawer, type DrawerState } from './Drawer'
import { Credit, pendingCollection, pendingSupplier } from './Credit'
import { apiFetch } from './shop'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronRight, Plus, ReceiptText, RefreshCw, X } from 'lucide-react'
import { date, money, read } from './shop'
import { SaleProof, type SaleReceipt } from './SaleProof'

type Expense = { category: string; amount: number; note: string | null }
type SavedExpense = Expense & { id: number; occurred_at: string }
type Attempt = { key: string; data: Expense }
type Report = {
  refunds?: Refund[]; activity?: Activity[]
  stock_loss?: number; family_stock: number; stock_surplus: number
  drawer?: DrawerState
  current_supplier_reminders?: { overdue: number; today: number; upcoming: number }
  purchase_cash: number; new_payables: number; supplier_cash: number; supplier_transfer: number
  cash_sales: number; transfer_sales: number; credit_sales: number
  cash_collections: number; transfer_collections: number
  date: string; revenue: number; cogs: number; gross_profit: number
  operating_expenses: number; operating_result: number
  sales: Pick<SaleReceipt, 'id' | 'number' | 'occurred_at' | 'total'>[]
  expenses: SavedExpense[]
}

const storageKey = 'warung.pendingExpense'
const jakartaDay = (instant = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(instant)

function ExpenseForm({ close, saved }: { close: () => void; saved: (item: SavedExpense) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [pending, setPending] = useState<Attempt | null>(() => JSON.parse(sessionStorage.getItem(storageKey) || 'null'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const attempt = pending ?? {
      key: crypto.randomUUID(),
      data: {
        category: String(fields.get('category')).trim(),
        amount: Number(fields.get('amount')),
        note: String(fields.get('note')).trim() || null,
      },
    }
    setBusy(true)
    setError('')
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(attempt))
      setPending(attempt)
      const response = await apiFetch('/api/v1/expenses', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body: JSON.stringify(attempt.data), signal: AbortSignal.timeout(10000),
      })
      if (!response.ok && ![409, 422].includes(response.status)) throw new Error()
      const item = await response.json()
      if (JSON.parse(sessionStorage.getItem(storageKey) || 'null')?.key === attempt.key) {
        sessionStorage.removeItem(storageKey)
      }
      setPending(null)
      if (response.ok) saved(item)
      else setError(item.message || 'Periksa isian pengeluaran.')
    } catch {
      setError('Penyimpanan belum terkonfirmasi. Kirim ulang dengan data yang sama.')
    } finally {
      setBusy(false)
    }
  }

  return <dialog ref={dialog} aria-labelledby="expense-title" onCancel={e => busy ? e.preventDefault() : close()}>
    <form onSubmit={submit}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="expense-title" className="text-xl font-bold">Pengeluaran operasional</h2>
        <button type="button" disabled={busy} onClick={close} aria-label="Tutup"><X/></button>
      </div>
      <p className="mt-3 text-sm text-slate-600">Tanggal mengikuti waktu simpan (WIB). Catat pembelian stok di Barang masuk.</p>
      <fieldset className="my-5 grid gap-4" disabled={busy || !!pending}>
        <label>Kategori<input required name="category" maxLength={100} pattern=".*\S.*" placeholder="Transportasi" defaultValue={pending?.data.category}/></label>
        <label>Nominal (Rp)<input required name="amount" type="number" min="1" max="9007199254740991" placeholder="1000" defaultValue={pending?.data.amount}/></label>
        <label>Catatan (opsional)<textarea name="note" maxLength={500} defaultValue={pending?.data.note ?? ''}/></label>
      </fieldset>
      {error && <p role="alert" className="mb-4 text-red-800">{error}</p>}
      <button disabled={busy} className="primary w-full justify-center">{busy ? 'Menyimpan…' : pending ? 'Kirim ulang' : 'Simpan pengeluaran'}</button>
    </form>
  </dialog>
}

function ReceiptDialog({ id, close, saved }: { id: number; saved: (stamp: string) => void; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [receipt, setReceipt] = useState<SaleReceipt>()
  const [error, setError] = useState(false)
  useEffect(() => {
    dialog.current?.showModal()
    read('sales/' + id).then(setReceipt).catch(() => setError(true))
  }, [id])
  return <dialog ref={dialog} aria-label="Detail penjualan" onCancel={close}>
    <button className="mb-3 block ml-auto" aria-label="Tutup" onClick={close}><X/></button>
    {error ? <p role="alert">Struk gagal dimuat.</p> : receipt ? <><SaleProof receipt={receipt}/>{!receipt.reversal && <ReversalForm sale={receipt} saved={saved}/>}</> : 'Memuat struk…'}
  </dialog>
}

function Summary({ report }: { report: Report }) {
  const figures = [
    ['Omzet', report.revenue, '#c91830'],
    ['HPP', report.cogs, '#d19a46'],
    ['Laba kotor', report.gross_profit, '#478699'],
    ['Pengeluaran operasional', report.operating_expenses, '#c86a54'],
  ] as const
  const scale = Math.max(1, ...figures.map(([, n]) => Math.abs(n)))
  return <section aria-label="Ringkasan harian" className="grid gap-4 md:grid-cols-[2fr_3fr]">
    <article className="flex flex-col justify-center rounded-2xl bg-brand p-6 text-white">
      <h2 className="font-bold">Hasil operasional</h2>
      <strong className="my-3 text-3xl wrap-anywhere">{money(report.operating_result)}</strong>
      <p className="text-sm text-white">Laba kotor dikurangi biaya operasional dan kerugian stok</p>
    </article>
    <dl className="paper grid gap-3">
      {figures.map(([name, value, color]) => <div key={name}>
        <div className="flex flex-wrap justify-between gap-1 text-sm"><dt>{name}</dt><dd className="font-bold">{money(value)}</dd></div>
        <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded bg-slate-100">
          <div className="h-full rounded" style={{ width: Math.abs(value) / scale * 100 + '%', background: value < 0 ? '#b91c1c' : color }}/>
        </div>
      </div>)}
    </dl>
  </section>
}

export function Finance() {
  const [day, setDay] = useState(() => jakartaDay())
  const [report, setReport] = useState<Report>()
  const [failed, setFailed] = useState(false)
  const [supplier, setSupplier] = useState(() => !!sessionStorage.getItem(pendingSupplier))
  const reminders = report?.current_supplier_reminders
  const [credit, setCredit] = useState(() => !!sessionStorage.getItem(pendingCollection))
  const [revision, setRevision] = useState(0)
  const [selected, setSelected] = useState<number>()
  const [adding, setAdding] = useState(() => !!sessionStorage.getItem(storageKey))
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let active = true
    setReport(undefined)
    setFailed(false)
    if (day) read('reports/daily?date=' + encodeURIComponent(day)).then(data => {
      if (active) setReport(data)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [day, revision])

  return <main className="wrap catalog py-8 sm:py-12">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Keuangan</h1>
      <a className="font-bold text-brand" href="#laba">Laba produk</a>
      <button className="primary" onClick={() => { setAdding(true); setNotice('') }}>
        <Plus size={17}/>{sessionStorage.getItem(storageKey) ? 'Lanjutkan pengeluaran' : 'Catat pengeluaran'}
      </button>
    </div>
    <button className="mb-4 rounded-xl border px-4 py-3 font-bold text-brand" aria-expanded={credit}
      onClick={() => setCredit(!credit)}>{credit ? 'Tutup bon pelanggan' : 'Bon pelanggan'}</button>
    <button className="mb-4 ml-1 rounded-xl border px-3 py-3 font-bold text-brand" aria-expanded={supplier}
      onClick={() => setSupplier(!supplier)}>{supplier ? 'Tutup utang pemasok' : 'Utang pemasok'}</button>
    {reminders && (reminders.overdue + reminders.today + reminders.upcoming > 0) &&
      <button className="mb-4 block w-full rounded-xl bg-blush p-4 text-left text-sm text-brand" onClick={() => setSupplier(true)}>
        <strong className="block">Pengingat pemasok saat ini · WIB</strong>
        {reminders.overdue} terlambat · {reminders.today} hari ini · {reminders.upcoming} dalam 7 hari
      </button>}
    {supplier && <Credit supplier saved={() => setRevision(r => r + 1)}/>}
    {credit && <Credit saved={() => setRevision(r => r + 1)}/>}
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <label className="!flex flex-wrap items-center">Tanggal laporan (WIB)
        <input type="date" className="!w-auto" value={day} max={jakartaDay()}
          onChange={e => { setDay(e.target.value); setNotice('') }}/></label>
      <button className="text-brand" onClick={() => { setDay(jakartaDay()); setRevision(r => r + 1); setNotice('') }}>Hari ini</button>
      <button aria-label="Muat ulang laporan" onClick={() => setRevision(r => r + 1)}><RefreshCw size={17}/></button>
    </div>
    {notice && <p role="status" className="mb-4 rounded-xl bg-emerald-100 p-3">{notice}</p>}
    {!day ? <p>Pilih tanggal laporan.</p> : failed ? <p role="alert" className="paper">Laporan gagal dimuat. <button className="underline" onClick={() => setRevision(r => r + 1)}>Coba lagi</button></p>
      : !report ? <p>Memuat laporan…</p> : <>
        <Summary report={report}/>
        <Journal refunds={report.refunds || []} activity={report.activity || []} open={setSelected}/>
        {report.stock_loss != null && <section className="paper mt-5 text-sm">
          <h2 className="mb-3 font-bold">Koreksi persediaan</h2>
          <div className="grid gap-2 sm:grid-cols-3">
            <p>Kerugian stok {money(report.stock_loss)}</p>
            <p>Diambil keluarga {money(report.family_stock)}</p>
            <p>Stok berlebih {money(report.stock_surplus)}</p>
          </div>
          <p className="mt-2 text-slate-600">Nilai berdasarkan biaya rata-rata saat koreksi. Hanya kerugian stok yang mengurangi hasil operasional.</p>
        </section>}
        {report.drawer && <Drawer key={report.date} drawer={report.drawer} day={report.date} today={jakartaDay()}
          refresh={message => { setNotice(message); setRevision(r => r + 1) }}/>}
        {report.purchase_cash != null && <section className="paper mt-5 grid gap-3 text-sm sm:grid-cols-2">
          <div><h2 className="mb-2 font-bold">Barang masuk</h2>
            <p>Tunai termasuk uang muka {money(report.purchase_cash)}</p>
            <p>Utang baru {money(report.new_payables)}</p>
          </div>
          <div><h2 className="mb-2 font-bold">Pembayaran utang pemasok</h2>
            <p>Tunai {money(report.supplier_cash)}</p>
            <p>Transfer {money(report.supplier_transfer)}</p>
          </div>
        </section>}
        {report.cash_sales != null && <section className="paper mt-5 grid gap-4 text-sm sm:grid-cols-2">
          <div><h2 className="mb-2 font-bold">Pembayaran saat penjualan</h2>
            <p>Tunai setelah kembalian {money(report.cash_sales)}</p>
            <p>Transfer {money(report.transfer_sales)}</p>
            <p>Bon baru {money(report.credit_sales)}</p>
          </div>
          <div><h2 className="mb-2 font-bold">Pembayaran bon</h2>
            <p>Tunai {money(report.cash_collections)}</p>
            <p>Transfer {money(report.transfer_collections)}</p>
            <p className="text-slate-600">Cicilan dan pelunasan tidak menambah omzet.</p>
          </div>
        </section>}
        <div className="mt-5 grid items-start gap-4 md:grid-cols-2">
          <section className="paper"><h2 className="mb-4 text-lg font-bold">Penjualan ({report.sales.length})</h2>
            {!report.sales.length && <p className="text-sm text-slate-600">Belum ada penjualan pada tanggal ini.</p>}
            {report.sales.map(s => <button key={s.id} className="receipt-line w-full text-left" onClick={() => setSelected(s.id)}>
              <span><span className="flex items-center gap-2 text-brand"><ReceiptText size={16}/>{s.number}</span>
                <small className="font-normal">{date(s.occurred_at)}</small></span>
              <span className="flex items-center gap-1">{money(s.total)}<ChevronRight size={16}/></span>
            </button>)}
          </section>
          <section className="paper"><h2 className="mb-4 text-lg font-bold">Pengeluaran ({report.expenses.length})</h2>
            {!report.expenses.length && <p className="text-sm text-slate-600">Belum ada pengeluaran pada tanggal ini.</p>}
            {report.expenses.map(e => <div className="receipt-line text-sm" key={e.id}>
              <div><strong>{e.category}</strong><p className="text-xs text-slate-600">{date(e.occurred_at)}</p>{e.note && <p className="mt-1">{e.note}</p>}</div>
              <strong>{money(e.amount)}</strong>
            </div>)}
          </section>
        </div>
      </>}
    {selected && <ReceiptDialog id={selected} close={() => setSelected(undefined)} saved={stamp => {
      setSelected(undefined); setRevision(r => r+1); setDay(jakartaDay(new Date(stamp)))
      setNotice('Koreksi struk tersimpan. Periksa kas dan pengembalian uang.')
    }}/>}
    {adding && <ExpenseForm close={() => setAdding(false)} saved={expense => {
      setAdding(false); setDay(jakartaDay(new Date(expense.occurred_at))); setRevision(r => r + 1)
      setNotice(expense.category + ' sebesar ' + money(expense.amount) + ' tercatat.')
    }}/>}
  </main>
}
