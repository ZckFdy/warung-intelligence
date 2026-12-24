export const money = (value: number) => 'Rp' + value.toLocaleString('id-ID', { maximumFractionDigits: 6 })
export const date = (value: string) => new Date(value).toLocaleString('id-ID', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta',
}) + ' WIB'

export async function read(path: string) {
  const res = await apiFetch('/api/v1/' + path, { signal: AbortSignal.timeout(10000), cache: 'no-store' })
  if (!res.ok) throw new Error()
  return res.json()
}

export async function options<T>(path: string) {
  const rows: T[] = []
  for (let page = 1; ; page++) {
    const result = await read(path + '?limit=100&page=' + page)
    rows.push(...result.items)
    if (rows.length >= result.total || !result.items.length) return rows
  }
}


export async function apiFetch(path: string, init: RequestInit) {
  const headers = new Headers(init.headers)
  headers.set('X-Lismatrix', '1')
  const response = await fetch(path, { ...init, headers })
  if (response.status === 401) window.dispatchEvent(new Event('session-ended'))
  return response
}
