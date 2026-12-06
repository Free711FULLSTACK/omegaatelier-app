import { promises as fs } from 'node:fs'
import path from 'node:path'
import { loadEnv, type Plugin, type PreviewServer } from 'vite'
import { readTicket, siteOrigins } from './localAccess'
import { privateSwitchBot } from './privateSwitchBot'

// Only the loopback production preview receives the owner's local files.
export function privatePreview(): Plugin {
  return { name: 'private-switchbot-preview', configurePreviewServer(server: PreviewServer) {
    const env = loadEnv(server.config.mode, server.config.envDir, 'VITE_SUPABASE_')
    const dir = path.join(server.config.root, '../.git/omega-private')
    const photos = path.join(dir, 'photos')
    const keys = path.join(dir, 'switchbot.json')
    const usedTickets = new Map<string,number>()
    server.middlewares.use(async (req, res, next) => {
      if (req.url?.split('?')[0] !== '/api/private-switchbot') return next()
      const host = req.headers.host ?? ''
      if (!/^(localhost|127\.0\.0\.1):\d+$/.test(host) ||
          !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) {
        res.writeHead(403, { 'Cache-Control': 'no-store' }).end(); return
      }
      const origin = req.headers.origin
      if (origin && origin !== 'http://'+host) {
        if (!siteOrigins.has(origin)) { res.writeHead(403).end(); return }
        res.setHeader('Access-Control-Allow-Origin',origin)
        res.setHeader('Access-Control-Allow-Private-Network','true')
        res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type')
        res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS')
        res.setHeader('Cache-Control','private, no-store')
        if (req.method === 'OPTIONS') { res.writeHead(204).end(); return }
        if (!req.headers.authorization?.startsWith('Mac ')) { res.writeHead(403).end(); return }
      }
      try {
        const parts = []
        let length = 0
        for await (const chunk of req) {
          length += chunk.length
          if (length > 4096) { res.writeHead(413).end(); return }
          parts.push(chunk)
        }
        const request = new Request('http://' + host + req.url, {
          method: req.method, headers: req.headers as Record<string,string>,
          body: parts.length ? Buffer.concat(parts).toString() : undefined,
        })
        const result = await privateSwitchBot(request, {
          authUrl: env.VITE_SUPABASE_URL, publicKey: env.VITE_SUPABASE_ANON_KEY,
          isOwner: async id => {
            await fs.mkdir(dir, { recursive: true, mode: 0o700 })
            const file = path.join(dir, 'owner')
            try { await fs.writeFile(file, id, { flag: 'wx', mode: 0o600 }) }
            catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e }
            return await fs.readFile(file, 'utf8') === id
          },
          ticketOwner: async req => readTicket(req, await fs.readFile(path.join(dir,'ticket-key'),'utf8'), usedTickets),
          homeFile: async kind => {
            const files = JSON.parse(await fs.readFile(path.join(dir,'home-files.json'),'utf8'))
            return JSON.parse(await fs.readFile(files[kind],'utf8'))
          },
          bridgeCommand: async (route, input) => {
            const response = await fetch('http://127.0.0.1:8787'+route, {
              method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(input),
              redirect:'error', signal:AbortSignal.timeout(15000),
            })
            if (!response.ok) throw Error('bridge')
            const result = await response.json()
            if (result.ok === false) throw Error('command')
            return result
          },
          robot: async (action, id) => {
            const bridgeGet = async (route: string) => {
              const response = await fetch('http://127.0.0.1:8787'+route, { redirect:'error', signal:AbortSignal.timeout(25000) })
              if (!response.ok && response.status !== 404 && response.status !== 409) throw Error('bridge')
              return response.json()
            }
            if (action === 'robot-runs') {
              const [list, vec] = await Promise.all([bridgeGet('/api/map/runs'), bridgeGet('/api/map/vector')])
              if (!list.ok) return { ok:false }
              return { ok:true, layout_revision: vec.layout_revision ?? null,
                runs: (list.runs ?? []).filter((r: {match?: boolean}) => r.match).slice(0, 12)
                  .map((r: {id: string; at: number; count: number; length_px: number; minutes?: number; area_m2?: number}) => ({ id:String(r.id), at:r.at, count:r.count, length_px:r.length_px,
                    minutes: Number.isFinite(r.minutes) ? r.minutes : null, area: Number.isFinite(r.area_m2) ? r.area_m2 : null })) }
            }
            if (action === 'robot-run') {
              if (!id || !/^\d{1,20}$/.test(id)) return { ok:false }
              const run = await bridgeGet('/api/map/runs/'+id)
              return run.ok ? { ok:true, id:String(run.id), at:run.at, points:run.points } : { ok:false, error: run.error ?? null }
            }
            if (action === 'robot-pos') {
              const response = await fetch('http://127.0.0.1:8787/api/map/vector', {
                redirect:'error', signal:AbortSignal.timeout(10000),
              })
              if (!response.ok) throw Error('bridge')
              const data = await response.json()
              if (!data.ok) return { ok:false }
              // Cloud-Profil: Während einer Reinigung liefert Tuya die laufende Fahrspur (≈15 s Verzug),
              // robot_px ist dann ihr letzter Punkt. Ohne laufende Fahrt gibt es keine Position.
              const live = !!data.route_info?.live && Array.isArray(data.robot_px)
              return { ok:true, live, robot_px: live ? data.robot_px : null, resolution_cm: data.resolution_cm ?? null,
                at: data.fetched_at ?? null }
            }
            const status = action === 'robot-state'
            const response = await fetch('http://127.0.0.1:8787/api/'+(status?'state':'command'), {
              method:status?'GET':'POST', headers:status?{}:{'Content-Type':'application/json'},
              body:status?undefined:JSON.stringify({action}), redirect:'error', signal:AbortSignal.timeout(10000),
            })
            if (!response.ok) throw Error('bridge')
            const data = await response.json()
            if (!status && data.ok !== true) throw Error('command')
            return status ? { state:data.state, battery:data.battery, updatedAt:data.last_update, area:data.clean_area ?? null, minutes:data.clean_time ?? null } : {ok:true}
          },
          credentials: async () => {
            try { return JSON.parse(await fs.readFile(keys, 'utf8')) }
            catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e }
          },
          save: async value => {
            const temp = keys + '.' + crypto.randomUUID()
            await fs.writeFile(temp, JSON.stringify(value), { mode: 0o600, flag: 'wx' })
            await fs.rename(temp, keys)
          },
          photoInfo: async () => {
            try {
              const info = JSON.parse(await fs.readFile(path.join(photos,'rooms.json'),'utf8'))
              return Object.fromEntries(Object.entries(info).filter(([k]) => /^IMG_\d{4}$/.test(k))
                .map(([k,v]) => [k, { room: String((v as {room?: unknown}).room ?? '').slice(0,40), title: String((v as {title?: unknown}).title ?? '').slice(0,80) }]))
            } catch { return {} }
          },
          photos: async () => (await fs.readdir(photos).catch(() => [] as string[]))
            .filter(name => /^IMG_\d{4}\.jpg$/.test(name)).sort().map(name => name.slice(0,-4)),
          photo: async id => {
            try { return Uint8Array.from(await fs.readFile(path.join(photos,id+'.jpg'))) }
            catch { return null }
          },
        })
        res.writeHead(result.status, { ...Object.fromEntries(result.headers), Vary: 'Origin, Authorization' })
        res.end(Buffer.from(await result.arrayBuffer()))
      } catch { res.writeHead(503, { 'Cache-Control': 'no-store' }).end() }
    })
  } }
}
