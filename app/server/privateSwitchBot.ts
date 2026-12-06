import { confirmedOwner } from './localAccess'
type Credentials = { token: string; secret: string }
export interface PrivateSettings {
  authUrl: string
  publicKey: string
  isOwner: (id: string) => Promise<boolean>
  ticketOwner?: (request: Request) => Promise<string | null>
  homeFile?: (kind: 'floor'|'map') => Promise<unknown>
  bridgeCommand?: (route: string, input: unknown) => Promise<unknown>
  robot?: (action: 'robot-state'|'robot-pos'|'robot-runs'|'robot-run'|'start'|'pause'|'home', id?: string) => Promise<unknown>
  credentials: () => Promise<Credentials | null>
  save?: (value: Credentials) => Promise<void>
  photos?: () => Promise<string[]>
  photoInfo?: () => Promise<Record<string, { room: string; title: string }>>
  photo?: (id: string) => Promise<Uint8Array | null>
}
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization', 'X-Content-Type-Options': 'nosniff' }
const reply = (value: unknown, status = 200) => Response.json(value, { status, headers })

async function vendor(path: string, keys: Credentials) {
  const t = String(Date.now()), nonce = crypto.randomUUID(), encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(keys.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const bytes = await crypto.subtle.sign('HMAC', key, encoder.encode(keys.token + t + nonce))
  const sign = btoa(String.fromCharCode(...new Uint8Array(bytes)))
  const res = await fetch('https://api.switch-bot.com/v1.1/devices' + path, {
    headers: { Authorization: keys.token, sign, t, nonce }, redirect: 'manual', signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw new Error('vendor')
  const result = await res.json()
  if (result.statusCode !== 100 || !result.body) throw new Error('vendor')
  return result.body
}

export async function privateSwitchBot(request: Request, settings: PrivateSettings): Promise<Response> {
  const auth = request.headers.get('authorization')
  if (!auth) return reply({}, 401)
  const url = new URL(request.url)
  try {
    const uid = auth.startsWith('Mac ') ? await settings.ticketOwner?.(request) :
      await confirmedOwner(auth, settings.authUrl, settings.publicKey)
    if (!uid || !(await settings.isOwner(uid))) return reply({}, 403)

    const action = url.searchParams.get('action') || 'devices'
    if (action === 'floor' || action === 'map') {
      if (request.method !== 'GET') return reply({}, 405)
      const data = await settings.homeFile?.(action)
      return data ? reply(data) : reply({}, 404)
    }
    if (action === 'bridge-command') {
      if (request.method !== 'POST') return reply({}, 405)
      const route = url.searchParams.get('id') ?? ''
      if (!settings.bridgeCommand || !['/api/command','/api/remote','/api/fan','/api/water','/api/map/target-clean','/api/map/clean-zone','/api/floors/select','/api/rooms/clean','/api/goto','/api/mapping','/api/assistant'].includes(route)) return reply({}, 400)
      const input = await request.json()
      if (!input || typeof input !== 'object' || Array.isArray(input)) return reply({}, 400)
      return reply(await settings.bridgeCommand(route,input))
    }
    if (action === 'robot-state' || action === 'robot-pos' || action === 'robot-runs' || action === 'robot-run' || action === 'start' || action === 'pause' || action === 'home') {
      if (request.method !== (action === 'start' || action === 'pause' || action === 'home' ? 'POST' : 'GET')) return reply({}, 405)
      if (!settings.robot) return reply({}, 503)
      const run = url.searchParams.get('id') ?? ''
      if (action === 'robot-run' && !/^\d{1,20}$/.test(run)) return reply({}, 400)
      return reply(await settings.robot(action, run || undefined))
    }
    if (request.method === 'POST' && action === 'connect' && settings.save) {
      if (request.headers.get('origin') !== url.origin || !request.headers.get('content-type')?.startsWith('application/json')) return reply({}, 403)
      const input = await request.json()
      if (![input?.token, input?.secret].every(v => typeof v === 'string' && v.trim().length && v.length <= 512)) return reply({}, 400)
      const keys = { token: input.token.trim(), secret: input.secret.trim() }
      await vendor('', keys)
      await settings.save(keys)
      return reply({ connected: true })
    }
    if (request.method !== 'GET') return reply({}, 405)
    if (action === 'overview') return reply({ configured: !!await settings.credentials(), setup: !!settings.save && !auth.startsWith('Mac '), photos: await settings.photos?.() ?? [], photoInfo: await settings.photoInfo?.() ?? {} })
    const id = url.searchParams.get('id') ?? ''
    if (action === 'photo') {
      if (!/^IMG_\d{4}$/.test(id)) return reply({}, 400)
      const bytes = await settings.photo?.(id)
      return bytes ? new Response(bytes, { headers: { ...headers, 'Content-Type': 'image/jpeg' } }) : reply({}, 404)
    }
    const keys = await settings.credentials()
    if (!keys) return reply({}, 503)
    if (action === 'devices') {
      const inventory = await vendor('', keys)
      if (!Array.isArray(inventory.deviceList)) return reply({}, 502)
      const devices = inventory.deviceList.map((d: { deviceId: string; deviceName: string; deviceType: string }) =>
        ({ id: d.deviceId, name: d.deviceName, model: d.deviceType }))
      return reply({ devices })
    }
    if (action === 'status' && /^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
      const result = await vendor('/' + id + '/status', keys)
      const values = Object.fromEntries(['temperature','humidity','battery','power','slidePosition','lockState','moveDetected','brightness','openState'].filter(k =>
        ['number','string','boolean'].includes(typeof result[k])).map(k => [k, result[k]]))
      return reply({ values })
    }
    return reply({}, 400)
  } catch { return reply({}, 502) }
}
