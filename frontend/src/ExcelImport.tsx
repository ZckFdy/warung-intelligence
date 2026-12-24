import { useRef, useState } from 'react'
import { apiFetch, money } from './shop'

type Preview = { count: number; sample: { code: string; name: string; sale_price: number; unit: string }[] }

export function ExcelImport({ saved }: { saved: (count: number) => void }) {
  const picker = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<Preview>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function upload(file: File | undefined, save = false) {
    setError('')
    setPreview(undefined)
    if (!file || busy) return
    if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 4194304) {
      setError('Pilih berkas .xlsx maksimal 4 MB.')
      return
    }
    setBusy(true)
    try {
      const res = await apiFetch('/api/v1/catalog/import?save=' + save, {
        method: 'POST', body: file, signal: AbortSignal.timeout(60000),
      })
      const data = await res.json()
      if (!res.ok) setError(data.message)
      else if (save) {
        if (picker.current) picker.current.value = ''
        saved(data.count)
      } else setPreview(data)
    } catch {
      setError(save ? 'Status penyimpanan belum diketahui. Periksa katalog sebelum mencoba lagi.' : 'Berkas gagal diperiksa. Coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  return <details className="mb-5 rounded-2xl border border-neutral-200 bg-white p-4 text-sm">
    <summary className="cursor-pointer font-bold text-brand">Impor Excel</summary>
    <div className="mt-3 grid gap-3">
      <a href="/Produk-Lismatrix.xlsx" download className="font-bold text-brand underline">Unduh template Excel</a>
      <p>Isi tab Produk mulai baris 7. Wajib isi kode, nama produk, satuan dan harga jual. Maksimal 5.000 produk baru.</p>
      <p>Stok awal nol. Catat biaya beli dan jumlah lewat Barang masuk. Produk lama tidak ditimpa.</p>
      <input type="file" className="w-full min-w-0 file:mr-3 file:font-bold" accept=".xlsx" aria-label="Pilih Excel produk"
        ref={picker} disabled={busy} onChange={e => upload(e.target.files?.[0])}/>
      {busy && <p role="status">Memproses Excel…</p>}
      {error && <p role="alert" className="text-brand">{error} Pilih ulang berkas setelah diperbaiki.</p>}
      {preview && <>
        <strong>{preview.count} produk siap diimpor. Menampilkan {preview.sample.length} baris pertama.</strong>
        {preview.sample.map(p => <div className="flex flex-wrap justify-between gap-2 border-b border-neutral-200 pb-2 break-all" key={p.code}>
          <span>{p.code} · {p.name}</span><strong>{money(p.sale_price)} / {p.unit}</strong>
        </div>)}
        <div className="flex flex-wrap items-center gap-5">
          <button className="primary" onClick={() => upload(picker.current?.files?.[0], true)}>Simpan {preview.count} produk</button>
          <button onClick={() => { setPreview(undefined); if (picker.current) picker.current.value = '' }}>Batal</button>
        </div>
      </>}
    </div>
  </details>
}
