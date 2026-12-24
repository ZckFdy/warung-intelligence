import { Scanner } from './Scanner'
import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { apiFetch } from './shop'

export type Product = import("./units").Units & {
  wholesale_min?: number; wholesale_price?: number; available?: number; id: number; name: string; code: string; unit: string; quantity: number; sale_price: number
}
type Page = { items: Product[]; total: number }
const limit = 20

async function request(params: URLSearchParams, signal: AbortSignal): Promise<Page> {
  const res = await apiFetch('/api/v1/products?' + params, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]), cache: 'no-store',
  })
  if (!res.ok) throw new Error()
  return res.json()
}

export async function byId(ids: number[], signal: AbortSignal) {
  const items: Product[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const params = new URLSearchParams({ limit: '100' })
    for (const id of ids.slice(i, i + 100)) params.append('ids', String(id))
    items.push(...(await request(params, signal)).items)
  }
  return items
}

export function useProductSearch(reload: number) {
  const [exact, setExact] = useState(false)
  const [query, setText] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<Page>()
  const [failed, setFailed] = useState(false)
  function setQuery(value: string, scanned = false) {
    setExact(scanned)
    if (value !== query || scanned !== exact || page !== 1) setResult(undefined)
    setText(value)
    setPage(1)
  }
  useEffect(() => {
    const controller = new AbortController()
    setResult(undefined)
    setFailed(false)
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({  [exact ? 'barcode' : 'q']: query.trim(), page: String(page), limit: String(limit) })
      try {
        const data = await request(params, controller.signal)
        if (!controller.signal.aborted) setResult(data)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }, query && !exact ? 150 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [query, page, reload, exact])
  return { exact, query, setQuery, page, setPage, result, failed }
}

export function ProductSearch({ search }: { search: ReturnType<typeof useProductSearch> }) {
  const { query, setQuery, page, setPage, result } = search
  return <>
    <div className="flex flex-wrap gap-2">
    <div className="relative min-w-0 flex-1">
      <Search size={18} className="absolute left-3 top-3 text-slate-500"/>
      <input type="search" aria-label="Cari barang" placeholder="Cari nama atau kode barang"
        value={query} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }}
        onChange={e => setQuery(e.target.value)}/>
    </div>
    <Scanner onCode={value => setQuery(value, true)}/>
    </div>
    {search.exact && <p className="mt-2 text-xs">Barcode · {query}</p>}
    {result && result.total > limit && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
      <button type="button" className="text-brand" disabled={page <= 1} onClick={() => setPage(page - 1)}>Sebelumnya</button>
      <span aria-live="polite">{(page - 1) * limit + 1}–{(page - 1) * limit + result.items.length} / {result.total}</span>
      <button type="button" className="text-brand" disabled={page * limit >= result.total} onClick={() => setPage(page + 1)}>Berikutnya</button>
    </div>}
  </>
}
