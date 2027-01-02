import { useEffect, useRef, useState } from 'react'
import { ScanBarcode, X } from 'lucide-react'

export function Scanner({ onCode, label = "Pindai", counting }: { onCode: (value: string) => void, label?: string, counting?: string }) {
  const armed = useRef(true)
  const [paused, pause] = useState(false)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [torch, setTorch] = useState<boolean | null>(null)
  async function light() {
    const stream = video.current?.srcObject as MediaStream | null
    const track = stream?.getVideoTracks()[0]
    if (!track) return
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] })
      if (track.readyState === 'live') setTorch(!torch)
    } catch { setTorch(null) }
  }
  const video = useRef<HTMLVideoElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const receive = useRef(onCode)
  receive.current = onCode

  useEffect(() => {
    if (!open) return
    const modal = dialog.current!
    const preview = video.current!
    modal.showModal()
    let stream: MediaStream | undefined
    let cancelled = false
    let timer: number | undefined
    function stop() {
      cancelled = true
      clearInterval(timer)
      stream?.getTracks().forEach(track => track.stop())
      preview.srcObject = null
    }
    function close() { stop(); setOpen(false) }
    function hide() { if (document.hidden) close() }
    async function start() {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          setError('Kamera memerlukan HTTPS atau localhost. Kode bisa diketik manual.')
          return
        }
        const { decoder } = await import('./decode')
        if (cancelled) return
        const scan = decoder()
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false,
        })
        if (cancelled) return stop()
        const caps = stream.getVideoTracks()[0]?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined
        if (caps?.torch) setTorch(false)
        preview.srcObject = stream
        await preview.play()
        if (cancelled) return
        timer = window.setInterval(() => {
          if (!armed.current) return
          const code = scan(preview)
          if (!code) return
          if (!/^[A-Za-z0-9._/-]{1,64}$/.test(code)) {
            stop()
            setError('Format barcode tidak didukung. Ketik kode secara manual.')
            return
          }
          if (counting) { armed.current = false; pause(true) } else close()
          receive.current(code)
        }, 220)
      } catch {
        if (!cancelled) {
          stop()
          setError('Kamera tidak dapat dibuka. Periksa izin kamera atau ketik kode secara manual.')
        }
      }
    }
    document.addEventListener('visibilitychange', hide)
    void start()
    return () => { stop(); modal.close(); document.removeEventListener('visibilitychange', hide) }
  }, [open])

  return <>
    <button type="button" className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blush px-3 text-brand"
      onClick={() => { armed.current = true; pause(false); setError(''); setTorch(null); setOpen(true) }}><ScanBarcode size={20}/>{label}</button>
    {open && <dialog ref={dialog} aria-label="Pindai barcode" onCancel={() => setOpen(false)}>
      <div className="mb-3 flex items-center justify-between"><strong>Pindai barcode</strong>
        <button type="button" className="p-2" aria-label="Tutup kamera" onClick={() => setOpen(false)}><X/></button>
      </div>
      <div className={error ? 'hidden' : 'relative overflow-hidden rounded-lg bg-black'}>
        <video muted playsInline ref={video} className="min-h-40 w-full"/>
        <div className="absolute inset-x-4 top-1/2 h-0.5 bg-red-500"/>
      </div>
      {counting && <p role="status" className="my-3 font-bold">{counting}</p>}
      {paused && <div className="flex flex-wrap gap-3">
        <button type="button" className="primary" onClick={() => { armed.current = true; pause(false) }}>Pindai berikutnya</button>
        <button type="button" onClick={() => setOpen(false)}>Selesai</button>
      </div>}
      {!error && torch !== null && <button type="button" className="mt-3 min-h-11 w-full rounded-xl bg-blush text-brand" aria-pressed={torch} onClick={light}>
        {torch ? 'Matikan lampu' : 'Nyalakan lampu'}
      </button>}
      {error ? <p role="alert">{error}</p> : <p className="mt-2 text-sm">Sejajarkan barcode dengan garis merah. Pastikan seluruh kode terlihat.</p>}
    </dialog>}
  </>
}
