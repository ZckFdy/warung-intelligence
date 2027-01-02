import { useRef, useState, type FormEvent } from 'react'
import { ScanLine, X } from 'lucide-react'
import { Scanner } from './Scanner'
import { Nota } from './Nota'
import { apiFetch, money, read } from './shop'
import './scan.css'

type Draft = {
  id?: number, code:string, barcode:string, name:string, unit:string, category:string, brand:string,
  photo_url:string, sale_price:string, pack_barcode:string, case_barcode:string, pack_size:string, case_size:string
}
const valid = /^[A-Za-z0-9._/-]{1,64}$/
const levels = ['Satuan','Renteng / pak','Dus']
const initial = (barcode:string): Draft => ({
  code:barcode.toUpperCase(), barcode, unit:'pcs', name:'', category:'', brand:'', photo_url:'',
  sale_price:'', pack_barcode:'', case_barcode:'', pack_size:'', case_size:'',
})

export function ScanEntry({ saved }: { saved: () => void }) {
  const modal = useRef<HTMLDialogElement>(null)
  const [opened, open] = useState(false)
  const [code, setCode] = useState('')
  const [online, setOnline] = useState(false)
  const [draft, show] = useState<Draft>()
  const [busy, wait] = useState(false)
  const [message, note] = useState('')
  const [existing, found] = useState('')
  function reset() {
    show(undefined); setCode(''); note(''); found('')
    if (modal.current) modal.current.scrollTop = 0
  }
  function close() {
    if (busy || (draft && !window.confirm('Batalkan hitungan yang belum disimpan?'))) return
    reset()
    modal.current?.close()
    open(false)
  }
  async function start(input:string) {
    const value = input.trim()
    found(''); setCode(value)
    if (busy || !valid.test(value)) return note('Periksa format barcode.')
    wait(true); note('Memeriksa katalog…')
    try {
      const local = (await read('products?barcode=' + encodeURIComponent(value))).items[0]
      if (local?.quantity) {
        found(local.name + ' sudah tercatat · ' + local.quantity + ' ' + local.unit)
        note('Untuk pembelian baru gunakan Barang masuk. Koreksi jumlah lewat Rak dan gudang.')
        return
      }
      if (local && !local.barcode) {
        note('Lengkapi barcode satuan di Katalog → Ubah harga terlebih dahulu.')
        return
      }
      const d = initial(value)
      if (local) {
        for (const key of Object.keys(d) as (keyof Omit<Draft,'id'>)[]) d[key] = String(local[key] || '')
        d.id = local.id
        note('Produk sudah ada. Hanya stok pertama yang bisa dicatat di sini.')
      } else if (online && /^(?:\d{8}|\d{12,14})$/.test(value)) {
        note('Mencari nama dan foto…')
        try {
          const result = await read('scan/lookup/' + value)
          Object.assign(d, result)
          note(d.name ? 'Periksa hasil pencarian dengan kemasan asli.' : 'Nama belum ditemukan. Lengkapi secara manual.')
        } catch { note('Pencarian online gagal. Isi data secara manual.') }
      } else note('Produk baru. Isi sesuai kemasan dan nota.')
      show(d)
    } catch { note('Katalog tidak dapat diperiksa. Coba lagi sebelum mendaftarkan barang.') }
    finally { wait(false) }
  }
  return <>
    <button className="scan-launch" onClick={() => { open(true); modal.current?.showModal() }}>
      <ScanLine size={23}/><span>Daftar lewat scan<small>Barcode, stok awal, dan foto nota</small></span>
    </button>
    <dialog ref={modal} className="scan-entry" aria-label="Registrasi lewat scan" onCancel={e => {e.preventDefault(); close()}}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold">{draft ? 'Periksa stok awal' : 'Pindai produk'}</h2>
        <button type="button" aria-label="Tutup registrasi" disabled={busy} onClick={close}><X/></button>
      </div>
      {existing && <strong className="mt-4 block">{existing}</strong>}
      {message && <p role="status" className="my-3 rounded-xl bg-slate-50 p-3 text-sm">{message}</p>}
      {opened && (!draft ? <form onSubmit={e => { e.preventDefault(); void start(code) }}>
        <fieldset disabled={busy} className="grid gap-4 pt-3">
          <p>Mulai dari barcode satuan terkecil. Pemindaian pertama dihitung satu di rak dan bisa dikoreksi.</p>
          <label className="lookup"><input type="checkbox" checked={online} onChange={e => setOnline(e.target.checked)}/>
            Cari nama dan foto otomatis</label>
          <p className="text-xs">Jika diaktifkan, barcode baru dikirim ke Open Food Facts. Foto produk dimuat dari situs mereka jika tersedia. Foto nota tetap di perangkat.</p>
          <Scanner label="Buka kamera" onCode={start}/>
          <label>Barcode satuan<input maxLength={64} value={code} onChange={e => setCode(e.target.value)} placeholder="Atau ketik di sini"/></label>
          <button className="primary justify-center" disabled={!code.trim()}>Periksa barcode</button>
        </fieldset>
      </form> : <Count initial={draft} scanned={code} busy={busy} wait={wait} done={message => {
        reset(); note(message); saved()
      }}/>)}
    </dialog>
  </>
}

function Count({ initial:d, scanned, busy, wait, done }: {
  initial:Draft, scanned:string, busy:boolean, wait:(v:boolean)=>void, done:(v:string)=>void
}) {
  const [item, set] = useState(d)
  const [stock, count] = useState([d.barcode,d.pack_barcode,d.case_barcode].map(code => [code === scanned ? '1' : '0','0']))
  const [where, locate] = useState(0)
  const [price, cost] = useState('')
  const [per, choose] = useState(0)
  const [expiry, date] = useState('')
  const [error, fail] = useState('')
  const [feedback, tell] = useState('')
  const [review, check] = useState(false)
  const codes = [item.barcode,item.pack_barcode.trim(),item.case_barcode.trim()]
  const factors = [1,Number(item.pack_size),Number(item.case_size)]
  const sum = (loc:number) => stock.reduce((n,row,i) => n+Number(row[loc])*factors[i],0)
  const shelf = sum(0), warehouse = sum(1), total = shelf+warehouse
  const unitCost = Math.round(Number(price)/factors[per])
  const unit = item.unit || 'satuan'
  function change(i:number, j:number, value:string) {
    count(prev => prev.map((row,k) => k === i ? row.map((v,l) => l === j ? value : v) : row))
  }
  function increment(code:string) {
    const i = codes.indexOf(code)
    if (i < 0 || codes.lastIndexOf(code) !== i || !Number.isInteger(factors[i]) || factors[i] < (i ? 2 : 1)) {
      tell('Barcode tidak cocok atau isi kemasan belum benar. Jumlah tetap.')
      return
    }
    change(i, where, String(Number(stock[i][where])+1))
    tell('+' + factors[i] + ' ' + unit + ' di ' + (where ? 'gudang' : 'rak'))
  }
  async function submit(e:FormEvent) {
    e.preventDefault()
    if (busy) return
    fail('')
    if (!item.name.trim() || !item.unit.trim()) return fail('Isi nama barang dan satuan dasar.')
    if (codes.some(code => code && !valid.test(code))) return fail('Periksa format barcode kemasan.')
    if (new Set(codes.filter(Boolean)).size !== codes.filter(Boolean).length) return fail('Setiap kemasan harus memiliki barcode berbeda.')
    if (!Number.isSafeInteger(total) || total < 1 || total > 2147483647 || !Number.isSafeInteger(total*unitCost) || unitCost < 1)
      return fail('Periksa jumlah dan harga beli. Modal satuan minimal Rp1.')
    if (stock.some((row,i) => !factors[i] && (Number(row[0]) || Number(row[1]) || codes[i])))
      return fail('Lengkapi isi kemasan sebelum menghitung.')
    if (!review) { check(true); return }
    wait(true)
    try {
      const { id, ...fields } = item
      const response = await apiFetch('/api/v1/scan', { method:'POST', headers:{'Content-Type':'application/json'},
        signal:AbortSignal.timeout(15000), body:JSON.stringify({
          ...fields, existing_id:id, brand:item.brand || null, category:item.category || null,
          photo_url:item.photo_url || null, sale_price:Number(item.sale_price),
          pack_barcode:codes[1] || null, case_barcode:codes[2] || null, pack_size:factors[1], case_size:factors[2],
          shelf, warehouse, cost:unitCost, expires_on:expiry || null,
        }) })
      const result = await response.json()
      if (!response.ok) { check(false); return fail(result.message || 'Periksa nama, barcode, ukuran kemasan, dan harga.') }
      done(item.name + ' tersimpan · ' + result.quantity + ' ' + unit + '. Siap memindai produk berikutnya.')
    } catch { fail('Hasil belum terkonfirmasi. Periksa katalog sebelum mengulang.') }
    finally { wait(false) }
  }

  function field(key:keyof Omit<Draft,'id'>, label:string, numeric=false, required=false) {
    return <label>{label}<input type={numeric ? 'number':'text'} required={required} readOnly={!!d.id}
      min={numeric ? (key==='sale_price' ? 1 : 2) : undefined}
      max={numeric ? (key==='sale_price' ? Number.MAX_SAFE_INTEGER : 2147483647) : undefined}
      maxLength={key.endsWith('barcode') ? 64 : 150} pattern={key.endsWith('barcode') ? '[A-Za-z0-9._\\/\\-]{1,64}' : undefined}
      value={item[key]} onChange={e => {
        set({...item,[key]:e.target.value})
        if ((key === 'pack_size' && per === 1) || (key === 'case_size' && per === 2)) {choose(0); cost('')}
      }}/></label>
  }
  return <form onSubmit={submit}>
    <div className="flex items-center gap-3">
      {item.photo_url && <img src={item.photo_url} referrerPolicy="no-referrer" alt="Kemasan" width="64" height="80"
        className="max-h-24 object-contain" onError={e => { e.currentTarget.hidden=true }}/>}
      <div><strong>{d.barcode}</strong>
        {/^\d{8,14}$/.test(d.barcode) && <a className="block text-xs text-brand underline" href={'https://world.openfoodfacts.org/product/'+encodeURIComponent(d.barcode)}
          target="_blank" rel="noreferrer">Open Food Facts · ODbL · Foto CC BY-SA</a>}
        {!d.id && item.photo_url && <button type="button" className="text-xs underline" onClick={() => set({...item,photo_url:''})}>Lepas foto</button>}
      </div>
    </div>
    <fieldset disabled={busy || review} className="mt-4 grid min-w-0 gap-3">
      {field('name','Nama barang',false,true)}
      <div className="scan-cols">{field('brand','Merek')}{field('category','Kategori')}</div>
      <div className="scan-cols">{field('unit','Satuan dasar',false,true)}{field('sale_price','Harga jual / satuan (Rp)',true,true)}</div>
      <details open={!!(d.pack_size || d.case_size)}>
        <summary>Kemasan renteng dan dus</summary>
        <p className="my-2 text-xs">Isi dalam satuan dasar. Contoh 1 renteng berisi 10 saset dan 1 dus berisi 120 saset.</p>
        {(['pack','case'] as const).map((key,i) => <div className="mb-3 grid gap-2" key={key}>
          {field(key+'_size' as 'pack_size'|'case_size','Isi 1 '+levels[i+1].toLowerCase(),true,!!codes[i+1])}
          <div className="flex items-end gap-2">
            <div className="min-w-0 grow">{field(key+'_barcode' as 'pack_barcode'|'case_barcode','Barcode '+levels[i+1].toLowerCase())}</div>
            {!d.id && <Scanner label={'Pindai '+(i ? 'dus':'pak')} onCode={v => set({...item,[key+'_barcode']:v})}/>}
          </div>
        </div>)}
      </details>
      <h3>Hitung stok awal</h3>
      <div className="scan-cols">
        <label>Tujuan pindai<select value={where} onChange={e => { locate(Number(e.target.value)); tell('') }}>
          <option value="0">Rak</option><option value="1">Gudang</option>
        </select></label>
        <Scanner label="Hitung lagi" counting={(feedback ? feedback+' · ' : '')+'Total '+total+' '+unit} onCode={increment}/>
      </div>
      {feedback && <p className="text-sm" role="status">{feedback}</p>}
      {levels.map((name,i) => (factors[i] > 0 || stock[i].some(Number)) && <div key={i} className="scan-cols">
        {['Rak','Gudang'].map((place,j) => <label key={j}>{place} · {name}
          <input type="number" min="0" max="2147483647" required value={stock[i][j]}
            onChange={e => change(i,j,e.target.value)}/></label>)}
      </div>)}
      <strong>Rak {shelf} + gudang {warehouse} = {total} {unit}</strong>
      <label>Kedaluwarsa (opsional)<input type="date" value={expiry} onChange={e => date(e.target.value)}/></label>
      <h3>Harga kulakan</h3>
      <div className="scan-cols">
        <label>Harga pada nota per<select value={per} onChange={e => { choose(Number(e.target.value)); cost('') }}>
          {levels.map((name,i) => factors[i]>0 && <option key={i} value={i}>{i ? name : unit}</option>)}
        </select></label>
        <label>Harga beli (Rp)<input type="number" min="1" required max={Number.MAX_SAFE_INTEGER} value={price} onChange={e => cost(e.target.value)}/></label>
      </div>
      <Nota target={per ? levels[per] : unit} apply={cost}/>
    </fieldset>
    <div className="rounded-xl bg-slate-50 p-4 text-sm">
      <strong>{item.name} · {total} {unit}</strong>
      <p>Modal {money(unitCost)} / {unit} · Total {money(total*unitCost)}</p>
      {per > 0 && Number(price)%factors[per] !== 0 && <p>Modal satuan dibulatkan ke rupiah terdekat.</p>}
      {!!Number(item.sale_price) && unitCost >= Number(item.sale_price) && <p className="font-bold text-brand">Harga jual tidak melebihi modal.</p>}
      <p className="mt-2">Hanya mencatat stok awal. Kas dan utang tidak berubah.</p>
    </div>
    {error && <p role="alert" className="my-2 text-brand">{error}</p>}
    {review && <p className="my-2">Pastikan jumlah fisik, isi kemasan, dan harga sudah sesuai. Stok awal hanya bisa diisi sekali.</p>}
    <div className="mt-4 flex flex-wrap items-center gap-4">
      {review && <button type="button" disabled={busy} onClick={() => check(false)}>Koreksi</button>}
      <button className="primary grow justify-center" disabled={busy}>{busy ? 'Menyimpan…' : review ? 'Simpan stok awal' : 'Tinjau hitungan'}</button>
    </div>
  </form>
}
