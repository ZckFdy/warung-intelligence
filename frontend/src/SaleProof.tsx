import { date, money } from './shop'
import { ReceiptActions } from './ReceiptActions'

export type SaleReceipt = {
  cashier?: 'owner' | 'helper' | null
  partials?: { product_id: number; quantity: number; amount: number; cash: number; reason: string; occurred_at: string }[]
  reversal?: { kind: string; reason: string; occurred_at: string }
  transfer?: number; credit?: number; customer?: string
  id: number; number: string; occurred_at: string; total: number; paid: number; change_due: number
  items: { product_id: number; name: string; code: string; unit: string; quantity: number; unit_price: number; subtotal: number }[]
}

export function SaleProof({ receipt, auto, copy }: { receipt: SaleReceipt, auto?: () => void, copy?: boolean }) {
  return <section className="paper">
    <h2 className="text-xl font-extrabold">Struk penjualan · {receipt.number}</h2>
    <p className="my-3 text-sm">{date(receipt.occurred_at)}</p>
    {receipt.items.map(item => <div className="receipt-line" key={item.product_id}>
      <div><strong>{item.name}</strong><p>{item.quantity} {item.unit} × {money(item.unit_price)}</p></div>
      <strong>{money(item.subtotal)}</strong>
    </div>)}
    <div className="receipt-line font-bold">Total<span>{money(receipt.total)}</span></div>
    <div className="receipt-line">Tunai<span>{money(receipt.paid - (receipt.transfer || 0))}</span></div>
    {!!receipt.transfer && <div className="receipt-line">Transfer<span>{money(receipt.transfer)}</span></div>}
    {!!receipt.credit && <div className="receipt-line">Bon awal · {receipt.customer}<span>{money(receipt.credit)}</span></div>}
    <div className="receipt-line text-lg font-bold text-brand">Kembalian<span>{money(receipt.change_due)}</span></div>
    {receipt.partials?.map((r,i) => <div key={i} className="my-3 rounded-xl bg-blush p-3 text-sm wrap-anywhere">
      <strong>Retur {r.quantity} × {receipt.items.find(p => p.product_id === r.product_id)?.name} · {money(r.amount)}</strong>
      <p>Tunai {money(r.cash)} · Transfer {money(r.amount-r.cash)}</p>
      <p>{date(r.occurred_at)} · {r.reason}</p>
    </div>)}
    {!!receipt.partials?.length && <p className="font-bold">Sisa penjualan {money(receipt.total-receipt.partials.reduce((sum,r) => sum+r.amount,0))}</p>}
    {receipt.reversal ? <p className="mt-4 rounded-xl bg-blush p-3 text-brand wrap-anywhere">
      {receipt.reversal.kind === 'return' ? 'Diretur' : 'Dibatalkan'} · {date(receipt.reversal.occurred_at)} · {receipt.reversal.reason}
    </p> : <ReceiptActions sale={receipt} auto={auto} duplicate={copy}/>}
  </section>
}
