/** Optional read-only sidecar. The Web app uses the existing HomeRun client directly. */
import { createServer, type Server } from 'node:http'
import { pathToFileURL } from 'node:url'
import { TuyaAdapter } from './tuyaAdapter.ts'

export interface SidecarOptions { adapter?: TuyaAdapter; origins?: string[] }
export function createBridgeServer(options: SidecarOptions = {}): Server {
  const adapter = options.adapter ?? new TuyaAdapter()
  const origins = new Set(options.origins ?? ['http://localhost:5173', 'http://127.0.0.1:5173'])
  return createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (!/^((localhost|127\.0\.0\.1)|\[::1\])(?::\d+)?$/.test(req.headers.host ?? '')) {
      res.writeHead(403); res.end(JSON.stringify({ ok: false, error: 'Loopback Host required' })); return
    }
    const origin = req.headers.origin
    if (origin && !origins.has(origin)) {
      res.writeHead(403); res.end(JSON.stringify({ ok: false, error: 'Origin not allowed' })); return
    }
    if (origin) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin') }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
      res.writeHead(204); res.end(); return
    }
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET, OPTIONS')
      res.writeHead(405); res.end(JSON.stringify({ ok: false, error: 'Read-only sidecar; use the existing verified bridge for commands' })); return
    }
    let url: URL
    try {
      url = new URL(req.url ?? '/', 'http://localhost')
      if (url.origin !== 'http://localhost') throw new Error('Invalid origin')
    } catch {
      res.writeHead(400); res.end(JSON.stringify({ ok: false, error: 'Invalid request URL' })); return
    }
    try {
      let data: unknown
      switch (url.pathname) {
        case '/api/health': data = { ok: true, service: 'omega-assistant-sidecar', read_only: true }; break
        case '/api/state': data = await adapter.state(); break
        case '/api/capabilities': data = await adapter.capabilities(); break
        case '/api/map/vector': data = await adapter.map(url.searchParams.get('force') === '1'); break
        default: res.writeHead(404); res.end(JSON.stringify({ ok: false, error: 'Not found' })); return
      }
      res.end(JSON.stringify(data))
    } catch {
      // Do not leak upstream URLs, raw map payloads, tokens or vendor errors.
      res.writeHead(502); res.end(JSON.stringify({ ok: false, error: 'Local Python bridge unavailable or invalid response' }))
    }
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.OMEGA_SIDECAR_PORT ?? 8788)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid OMEGA_SIDECAR_PORT')
  const adapter = new TuyaAdapter({ baseUrl: process.env.OMEGA_PYTHON_BRIDGE_URL, token: process.env.OMEGA_BRIDGE_TOKEN })
  const origins = (process.env.OMEGA_WEB_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(s => s.trim()).filter(Boolean)
  const server = createBridgeServer({ adapter, origins })
  server.on('error', () => { console.error('Omega sidecar could not start; check the port.'); process.exitCode = 1 })
  server.listen(port, '127.0.0.1', () => console.info(`Omega read-only sidecar: http://127.0.0.1:${port}`))
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { server.close(); server.closeAllConnections() })
}
