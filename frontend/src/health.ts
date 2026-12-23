export type Health = 'healthy' | 'databaseDown' | 'offline' | 'unexpected'

export async function checkHealth(): Promise<Health> {
  try {
    const response = await fetch('/api/v1/health', {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    })
    // Vite returns an empty 500 response if the proxy cannot reach FastAPI.
    const body = await response.text()
    if ((!body && response.status === 500) || [502, 504].includes(response.status)) {
      return 'offline'
    }
    const data = JSON.parse(body)
    if (data?.service === 'ok') {
      if (response.status === 200 && data.database === 'ok') return 'healthy'
      if (response.status === 503 && data.database === 'unavailable') return 'databaseDown'
    }
    return 'unexpected'
  } catch (error) {
    return error instanceof SyntaxError ? 'unexpected' : 'offline'
  }
}
