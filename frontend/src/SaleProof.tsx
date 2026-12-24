import { date, money } from './shop'
import { ReceiptActions } from './ReceiptActions'

export type SaleReceipt = {
  id: number; number: string; occurred_at: string; total: number; paid: number; change_due: number
  items: { product_id: number; name: string; code: string; unit: string; quantity: number; unit_price: number; subtotal: number }[]
}

export function SaleProof({ receipt }: { receipt: SaleReceipt }) {
  return <section className="paper">
    <h2 className="text-xl font-extrabold">Struk penjualan · {receipt.number}</h2>
    <p className="my-3 text-sm">{date(receipt.occurred_at)}</p>
    {receipt.items.map(item => <div className="receipt-line" key={item.product_id}>
      <div><strong>{item.name}</strong><p>{item.quantity} {item.unit} × {money(item.unit_price)}</p></div>
      <strong>{money(item.subtotal)}</strong>
    </div>)}
    <div className="receipt-line font-bold">Total<span>{money(receipt.total)}</span></div>
    <div className="receipt-line">Tunai<span>{money(receipt.paid)}</span></div>
    <div className="receipt-line text-lg font-bold text-brand">Kembalian<span>{money(receipt.change_due)}</span></div>
    <ReceiptActions sale={receipt}/>
  </section>
}
