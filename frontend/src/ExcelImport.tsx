import { useRef, useState } from 'react'
import { apiFetch, money } from './shop'

type Preview = { count: number; amount: number; warnings: number; sample: {
  code: string; name: string; sale_price: number; unit: string; shelf: number; warehouse: number
  cost: number; amount: number; expires_on: string | null
}[] }

export function ExcelImport({ saved }: { saved: (count: number, opening: boolean) => void }) {
  const [opening, setOpening] = useState(false)
  const [page, setPage] = useState(0)
  const picker = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<Preview>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function upload(file: File | undefined, save = false) {
    setPage(0)
    setError('')
    setPreview(undefined)
    if (!file || busy) return
    if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 4194304) {
      setError('Pilih berkas .xlsx maksimal 4 MB.')
      return
    }
    setBusy(true)
    try {
      const res = await apiFetch('/api/v1/catalog/import?save=' + save + (opening ? '&opening=true' : ''), {
        method: 'POST', body: file, signal: AbortSignal.timeout(60000),
      })
      const data = await res.json()
      if (!res.ok) setError(data.message)
      else if (save) {
        if (picker.current) picker.current.value = ''
        saved(data.count, opening)
      } else setPreview(data)
    } catch {
      setError(save ? 'Status penyimpanan belum diketahui. Periksa katalog sebelum mencoba lagi.' : 'Berkas gagal diperiksa. Coba lagi.')
    } finally {
      if (!save && picker.current && !picker.current.files?.length) setPreview(undefined)
      setBusy(false)
    }
  }

  return <details className="mb-5 rounded-2xl border border-neutral-200 bg-white p-4 text-sm">
    <summary className="cursor-pointer font-bold text-brand">Impor Excel</summary>
    <div className="mt-3 grid gap-3">
      <a href="/Produk-Lismatrix.xlsx" download className="font-bold text-brand underline">Unduh template Excel</a>
      <label>Jenis impor<select disabled={busy} value={opening ? 'opening' : 'products'} onChange={e => {
        setOpening(e.target.value === 'opening')
        setPreview(undefined)
        setError('')
        if (picker.current) picker.current.value = ''
      }}><option value="products">Produk baru</option><option value="opening">Stok awal</option></select></label>
      {opening ? <>
        <p>Isi tab Stok awal mulai baris 7 untuk produk tanpa riwayat. Satu batch per kode. Hitung rak dan gudang dalam satuan dasar. Isi 0 untuk lokasi kosong.</p>
        <p>Modal per satuan menentukan HPP. Periksa hasil hitung fisik dan buat cadangan sebelum menyimpan. Saldo awal hanya bisa dimasukkan sekali.</p>
      </> : <><p>Isi tab Produk mulai baris 7. Wajib isi kode, nama produk, satuan dan harga jual. Maksimal 5.000 produk baru.</p>
      <p>Stok awal nol. Pilih Stok awal untuk persediaan yang sudah ada atau Barang masuk untuk pembelian baru.</p></>}
      <input type="file" className="w-full min-w-0 file:mr-3 file:font-bold" accept=".xlsx" aria-label="Pilih Excel produk"
        ref={picker} disabled={busy} onClick={e => { e.currentTarget.value = ''; setPreview(undefined) }} onChange={e => upload(e.target.files?.[0])}/>
      {busy && <p role="status">Memproses Excel…</p>}
      {error && <p role="alert" className="text-brand">{error} Pilih ulang berkas setelah diperbaiki.</p>}
      {preview && <>
        {opening ? <>
          <strong>{preview.count} produk · Nilai persediaan {money(preview.amount)}</strong>
          {!!preview.warnings && <p role="alert" className="text-brand">{preview.warnings} produk memiliki modal setara atau lebih tinggi dari harga jual. Periksa kembali.</p>}
          {preview.sample.slice(page*10, page*10+10).map(p => <div className="border-b border-neutral-200 pb-2 wrap-anywhere" key={p.code}>
            <strong>{p.code} · {p.name}</strong>
            <p>Rak {p.shelf} + gudang {p.warehouse} = {p.shelf + p.warehouse} {p.unit}</p>
            <p className={p.cost >= p.sale_price ? 'text-brand' : ''}>Modal {money(p.cost)} / {p.unit} · Jual {money(p.sale_price)}</p>
            <p>Nilai {money(p.amount)}{p.expires_on && ' · Kedaluwarsa ' + p.expires_on}</p>
          </div>)}
          {preview.count > 10 && <div className="flex justify-between">
            <button disabled={!page} onClick={() => setPage(page-1)}>Kembali</button>
            <span>{page+1} / {Math.ceil(preview.count/10)}</span>
            <button disabled={(page+1)*10 >= preview.count} onClick={() => setPage(page+1)}>Lanjut</button>
          </div>}
        </> : <><strong>{preview.count} produk siap diimpor. Menampilkan {preview.sample.length} baris pertama.</strong>
        {preview.sample.map(p => <div className="flex flex-wrap justify-between gap-2 border-b border-neutral-200 pb-2 break-all" key={p.code}>
          <span>{p.code} · {p.name}</span><strong>{money(p.sale_price)} / {p.unit}</strong>
        </div>)}</>}
        <div className="flex flex-wrap items-center gap-5">
          <button className="primary" onClick={() => upload(picker.current?.files?.[0], true)}>{opening ? 'Simpan stok awal' : 'Simpan ' + preview.count + ' produk'}</button>
          <button onClick={() => { setPreview(undefined); if (picker.current) picker.current.value = '' }}>Batal</button>
        </div>
      </>}
    </div>
  </details>
}
