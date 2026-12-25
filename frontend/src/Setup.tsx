import { useEffect, useState, type FormEvent } from 'react'
import { KeyRound, Printer, Store } from 'lucide-react'
import { ReceiptActions, type Profile } from './ReceiptActions'
import { apiFetch, read } from './shop'
import type { Role } from './Session'

type Checks = { day: string, practice: boolean, on_shelf: number, products: number, drawer: string | null, accounts: number }
const options = { headers: { 'Content-Type':'application/json' }, cache:'no-store' as const }

function Password({role}: {role: Role}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function change(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const current = fields.get('current')
    const replacement = fields.get('replacement')
    if (replacement === current) return setError('Gunakan kata sandi yang berbeda.')
    if (replacement !== fields.get('repeat')) return setError('Konfirmasi tidak cocok.')
    setBusy(true)
    setError('')
    try {
      const res = await apiFetch('/api/v1/auth/password', { ...options, method:'POST',
        signal:AbortSignal.timeout(20000), body:JSON.stringify({current, replacement}) })
      if (!res.ok) {
        const data = await res.json()
        return setError(data.detail || 'Gunakan 12–128 karakter dan periksa isian.')
      }
      window.dispatchEvent(new Event('password-changed'))
      localStorage.setItem('lismatrix.authChange', String(Date.now()))
    } catch { setError('Status perubahan belum diketahui. Periksa koneksi dan coba masuk kembali.') }
    finally { setBusy(false) }
  }
  return <details className="catalog paper mb-5 text-sm">
    <summary className="cursor-pointer font-bold text-brand"><KeyRound className="inline mr-2" size={18}/>Ganti kata sandi</summary>
    <p className="mt-3">Akun {role === 'owner' ? 'pemilik' : 'pendamping'} akan keluar dari semua perangkat. Selesaikan transaksi sebelum mengganti kata sandi.</p>
    <form onSubmit={change} className="mt-4 grid gap-4 sm:max-w-md">
      <input type="hidden" autoComplete="username" value={role}/>
      <label>Kata sandi saat ini<input name="current" type="password" autoComplete="current-password" required maxLength={128}/></label>
      <label>Kata sandi baru (12–128 karakter)<input name="replacement" type="password" autoComplete="new-password" required minLength={12} maxLength={128}/></label>
      <label>Ulangi kata sandi baru<input name="repeat" type="password" autoComplete="new-password" required minLength={12} maxLength={128}/></label>
      {error && <p role="alert" className="text-brand">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan dan keluar'}</button>
    </form>
  </details>
}

export function Setup({role, checked}: {role: Role, checked: string}) {
  const [profile,setProfile] = useState<Profile | null>()
  const [checks,setChecks] = useState<Checks | null>()
  const [notice,setNotice] = useState('')
  const [busy,setBusy] = useState(false)
  const [retry,setRetry] = useState(0)
  useEffect(() => {
    let active = true
    read('store').then(p => { if (active) setProfile(p) }).catch(() => { if (active) setProfile(null) })
    return () => { active = false }
  }, [retry])
  useEffect(() => {
    if (role !== 'owner' || !checked) return
    let active = true
    read('readiness').then(r => { if (active) setChecks(r) }).catch(() => { if (active) setChecks(null) })
    return () => { active = false }
  }, [role,checked])
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    setBusy(true)
    setNotice('')
    try {
      const res = await apiFetch('/api/v1/store', { ...options, method:'PUT', body:JSON.stringify(data), signal:AbortSignal.timeout(10000) })
      if (!res.ok) throw new Error()
      setProfile(await res.json())
      setNotice('Identitas tersimpan. Periksa hasilnya pada Uji printer thermal.')
    } catch { setNotice('Gagal menyimpan. Periksa isian dan koneksi.') }
    finally { setBusy(false) }
  }
  return <>
    {role === 'owner' && <section className="paper mb-5 text-sm">
      <div className="flex flex-wrap justify-between gap-2"><h2 className="font-bold text-lg">Kesiapan toko</h2>
        {checks && <span>{checks.practice ? 'Latihan' : 'Utama'} · {checks.day.split('-').reverse().join('/')} WIB</span>}
      </div>
      {checks ? <div className="grid gap-3 mt-4 sm:grid-cols-2">
        {[
          ['Identitas struk', profile?.confirmed ? profile.name : 'Periksa dan simpan profil'],
          ['Produk di rak', checks.on_shelf.toLocaleString('id-ID') + ' dari ' + checks.products.toLocaleString('id-ID')],
          ['Kas hari ini', checks.drawer === 'open' ? 'Sudah dibuka' : checks.drawer === 'close' ? 'Penutupan tercatat' : 'Belum dibuka'],
          ['Akun terdaftar', checks.accounts + ' dari 2'],
        ].map(([label,value]) => <div key={label} className="border-t border-neutral-200 pt-3">
          <span className="text-slate-600">{label}</span><strong className="block mt-1 wrap-anywhere">{value}</strong>
        </div>)}
        <a href="#katalog" className="font-bold text-brand">Periksa katalog</a>
        <a href="#keuangan" className="font-bold text-brand">Periksa kas</a>
      </div> : <p>{checks === null ? 'Kesiapan belum bisa diperiksa.' : 'Memeriksa kesiapan…'}</p>}
      <p className="mt-3 text-slate-600">Periksa uang fisik, cadangan terakhir, dan hasil cetak secara manual sebelum buka.</p>
    </section>}
    {profile === null && <p className="mb-4">Profil tidak tersedia. <button className="text-brand" onClick={() => setRetry(retry+1)}>Muat ulang profil</button></p>}
    {role === 'owner' && profile && <details className="catalog paper mb-5 text-sm">
      <summary className="cursor-pointer font-bold text-brand"><Store className="inline mr-2" size={18}/>Identitas toko dan struk</summary>
      <p className="mt-3">Berlaku untuk struk yang dibagikan, disalin, atau dicetak ulang di semua perangkat dalam mode ini.</p>
      <form className="grid gap-4 mt-4 sm:grid-cols-2" onSubmit={save} onChange={() => setNotice('')}>
        <label>Nama toko<input required name="name" maxLength={64} defaultValue={profile.name}/></label>
        <label>Kontak toko<input name="contact" maxLength={40} defaultValue={profile.contact}/></label>
        <label>Alamat toko<input name="address" maxLength={120} defaultValue={profile.address}/></label>
        <label>Pesan penutup<input name="footer" maxLength={100} defaultValue={profile.footer}/></label>
        <button className="primary" disabled={busy}>Simpan identitas</button>
        {notice && <p aria-live="polite">{notice}</p>}
      </form>
    </details>}
    <details className="catalog paper mb-5 min-w-0 text-sm">
      <summary className="cursor-pointer font-bold text-brand"><Printer className="inline mr-2" size={18}/>Uji printer thermal</summary>
      <p className="mt-3">Tekan Cetak iWare, lalu pilih IWARE ZJ-5809. Mulai dengan 32 karakter untuk kertas 58 mm. Jika tanda | di ujung garis pindah baris atau terpotong, pilih 28 atau 24 karakter. Ukuran tersimpan di browser ini.</p>
      <p className="mt-2">Uji ini tidak mencatat penjualan.</p>
      <ReceiptActions profile={profile ?? undefined} sale={{ id: 0, number: 'UJI CETAK - BUKAN TRANSAKSI', occurred_at: new Date().toISOString(),
        total: 7000, paid: 10000, change_due: 3000, items: [{ product_id: 0, code: 'TES', name: 'Contoh mi goreng', unit: 'pak', quantity: 2, unit_price: 3500, subtotal: 7000 }] }}/>
    </details>
    <Password role={role}/>
  </>
}
