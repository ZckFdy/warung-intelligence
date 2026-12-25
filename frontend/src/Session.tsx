import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Eye, EyeOff, LogOut, Store } from 'lucide-react'

export type Role = 'owner' | 'helper'
const labels = { owner: 'Pemilik', helper: 'Pendamping' }
const endpoint = '/api/v1/auth/'
const options = { headers: { 'Content-Type': 'application/json', 'X-Lismatrix': '1' }, method: 'POST' }

function announce() {
  localStorage.setItem('lismatrix.authChange', String(Date.now()))
}

export function Account({ role }: { role: Role }) {
  const [error, setError] = useState(false)
  async function logout() {
    try {
      const res = await fetch(endpoint + 'logout', { ...options, signal: AbortSignal.timeout(10000) })
      if (!res.ok) throw new Error()
      announce()
      window.dispatchEvent(new Event('session-ended'))
    } catch { setError(true) }
  }
  return <div className="account">
    <span>{labels[role]}</span>
    <button onClick={logout}><LogOut size={16}/>Keluar</button>
    {error && <p role="alert">Gagal keluar. Periksa koneksi dan coba lagi.</p>}
  </div>
}

export function Session({ children }: { children: (role: Role) => ReactNode }) {
  const [role, setRole] = useState<Role | null>()
  const [changedPassword, setChangedPassword] = useState(false)
  const [choice, setChoice] = useState<Role>('owner')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const end = () => { setRole(null); setVisible(false); setError('') }
    const passwordChanged = () => {
      if (role) setChoice(role)
      setChangedPassword(true)
      end()
    }
    const changed = (event: StorageEvent) => {
      if (event.key === 'lismatrix.authChange') location.reload()
    }
    async function check() {
      try {
        const res = await fetch(endpoint + 'session', { cache: 'no-store', signal: AbortSignal.timeout(10000) })
        if (!active) return
        if (res.status === 401) return end()
        if (!res.ok) throw new Error()
        const data = await res.json()
        if (data.role !== 'owner' && data.role !== 'helper') throw new Error()
        if (active) setRole(data.role)
      } catch {
        if (active) { setRole(null); setError('Sesi tidak dapat diperiksa. Pastikan server aktif.') }
      }
    }
    if (role === undefined) void check()
    const timer = role ? window.setInterval(check, 60000) : undefined
    window.addEventListener('session-ended', end)
    window.addEventListener('password-changed', passwordChanged)
    window.addEventListener('storage', changed)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('session-ended', end)
      window.removeEventListener('password-changed', passwordChanged)
      window.removeEventListener('storage', changed)
    }
  }, [role])

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = new FormData(event.currentTarget).get('password')
    setBusy(true)
    setError('')
    try {
      const res = await fetch(endpoint + 'login', { ...options, body: JSON.stringify({ role: choice, password }),
        signal: AbortSignal.timeout(10000) })
      if (res.status === 401) return setError('Akun atau kata sandi salah.')
      if (res.status === 429) return setError('Terlalu banyak percobaan. Coba lagi dalam 5 menit.')
      if (!res.ok || (await res.json()).role !== choice) throw new Error()
      announce()
      setVisible(false)
      setChangedPassword(false)
      setRole(choice)
    } catch { setError('Gagal masuk. Periksa koneksi ke server.') }
    finally { setBusy(false) }
  }

  if (role) return children(role)
  if (role === undefined) return <p role="status" className="p-8">Memeriksa sesi…</p>
  return <main className="login catalog">
    <form onSubmit={login} className="paper">
      <div className="brand"><Store size={28}/>Lismatrix</div>
      <h1 className="text-2xl font-extrabold tracking-tight">Masuk ke toko</h1>
      {changedPassword && <p role="status">Kata sandi diperbarui. Silakan masuk kembali.</p>}
      <fieldset disabled={busy}>
        <legend>Pilih akun</legend>
        <div className="roles">{(['owner', 'helper'] as const).map(key =>
          <button key={key} aria-pressed={choice === key} type="button"
            onClick={() => { setChoice(key); setError('') }}>{labels[key]}</button>)}</div>
        <input type="hidden" autoComplete="username" value={choice}/>
        <label htmlFor="password">Kata sandi</label>
        <div className="password">
          <input id="password" key={choice} name="password" type={visible ? 'text' : 'password'}
            required maxLength={128} autoComplete="current-password"/>
          <button type="button" aria-label={visible ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
            onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
        </div>
        {error && <p role="alert" className="text-brand">{error}</p>}
        <button className="primary w-full">{busy ? 'Memeriksa…' : 'Masuk'}</button>
      </fieldset>
    </form>
  </main>
}
