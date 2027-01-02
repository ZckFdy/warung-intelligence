import { useEffect, useRef, useState } from 'react'
import { ReceiptText } from 'lucide-react'
import { money } from './shop'

export function Nota({ apply, target }: { apply: (value:string) => void, target:string }) {
  const [text, setText] = useState('')
  const [status, setStatus] = useState('')
  const task = useRef<AbortController | null>(null)
  useEffect(() => () => task.current?.abort(), [])

  async function load(file: File) {
    task.current?.abort()
    setText('')
    if (file.size > 12*1024*1024) return setStatus('Maksimal 12 MB. Potong foto ke bagian rincian harga.')
    const controller = new AbortController()
    task.current = controller
    setStatus('Membaca foto di perangkat…')
    const timer = setTimeout(() => {
      controller.abort()
      setStatus('Waktu habis. Foto ulang lebih dekat atau ketik harga.')
    }, 60000)
    try {
      const { recognize } = await import('./ocr')
      const result = await recognize(file, controller.signal)
      if (controller.signal.aborted) return
      setText(result.trim())
      setStatus(result.trim() ? 'Cocokkan baris dan harga dengan nota asli.' : 'Teks tidak terbaca. Coba foto ulang.')
    } catch {
      if (!controller.signal.aborted) setStatus('Foto gagal dibaca. Coba foto ulang atau ketik harga.')
    } finally { clearTimeout(timer) }
  }

  return <details className="nota my-3 min-w-0 rounded-xl border border-neutral-200 bg-white p-3 text-sm">
    <summary className="cursor-pointer font-bold text-brand"><ReceiptText size={17} className="inline"/> Baca harga dari nota</summary>
    <p className="my-2">Foto rincian harga dengan cahaya cukup. Foto hanya dibaca di perangkat ini.</p>
    <label>Foto nota<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
      onChange={e => {const f=e.target.files?.[0]; e.target.value=''; if(f) void load(f)}}/></label>
    {status && <p role="status" className="my-2">{status}</p>}
    {text && <>
      <p>Pilih harga per {target}. Hindari total belanja, jumlah barang, atau nomor nota.</p>
      <button type="button" className="my-2 underline" onClick={() => {setText(''); setStatus('')}}>Hapus hasil baca</button>
      <div className="max-h-64 overflow-auto">
        {text.split('\n').map((line,i) => <div className="border-t border-neutral-100 py-2 break-all" key={i}>
          {line}
          <div className="flex flex-wrap gap-2">{Array.from(line.matchAll(/(?<![\d.,])(?:\d{1,3}(?:\.\d{3})+|\d{3,10})(?:,00)?(?![\d.,])/g), (m,j) => {
            const value = Number(m[0].replace(/,00$/, '').replaceAll('.',''))
            return value > 0 && Number.isSafeInteger(value) && <button key={j} type="button"
              className="min-h-11 rounded-lg bg-blush px-3 font-bold text-brand"
              onClick={() => { apply(String(value)); setStatus('Terisi ' + money(value) + ' per ' + target + '. Periksa sebelum menyimpan.') }}>
              Pakai {money(value)}</button>
          })}</div>
        </div>)}
      </div>
    </>}
  </details>
}
