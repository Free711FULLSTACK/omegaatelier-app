/**
 * Client für „HomeRun Local“ (github.com/Bewinxed/philips-homerun-xu7100-local),
 * das inoffizielle lokale Backend für Philips-HomeRun-Saugroboter (XU7100 = 7000er-Serie).
 * Das Backend läuft im Heimnetz (Standard auf demselben Rechner:
 * http://localhost:8787) und spricht per Tuya-LAN mit dem Roboter. Auf einem
 * Smartphone bezeichnet localhost das Smartphone, nicht den Mac.
 *
 * Diese Datei kennt nur die HTTP-Schnittstelle (docs/API_CONTRACT.md + backend/server.py).
 */
import type { LiveMapInput } from './model'

export interface HrConfig { url: string; token?: string }
export type HrRobotState = 'idle' | 'cleaning' | 'paused' | 'returning' | 'docked' | 'charging' | 'emptying' | 'error' | 'unknown'

export interface HrState {
  source: 'robot' | 'cloud' | 'sim'
  connected: boolean
  online?: boolean | null
  state: HrRobotState
  battery: number | null
  fan: string | null
  water: string | null
  mode: string | null
  clean_area: number | null
  clean_time: number | null
  fault: number | null
  raw?: Record<string, unknown>
  last_update?: number
}

export interface HrCaps { gemini_ready?: boolean; profile?: 'xu7100' | 'generic' | 'cloud' | 'sim'; fallback?: 'lan_unreachable' | null; model?: string; name?: string | null; schema?: string; fan_levels?: string[]; water_levels?: string[]; remote_directions?: HrDirection[]; modes?: string[]; features?: string[] }

export type HrFeature = 'start' | 'pause' | 'stop' | 'home' | 'locate' | 'fan' | 'water' | 'remote' | 'rooms' | 'zones' | 'goto' | 'map' | 'mapping' | 'floors' | 'diagnostics' | 'runs'
/** Aufgezeichnete Fahrt (Reinigungsaufzeichnung der Tuya-Cloud) */
export interface HrRun { id: string; at: number | null; count: number; length_px: number; match: boolean }
export type HrDirection = 'forward' | 'backward' | 'turn_left' | 'turn_right'

// Old bridge versions expose the original XU7100 operations without a profile.
export function supports(caps: HrCaps | null, feature: HrFeature): boolean {
  return caps !== null && (!caps.profile || caps.features?.includes(feature) === true)
}

export interface HrRoom {
  id: number; name: string; area_m2: number; centroid?: [number, number]
  rings: Array<Array<[number, number]>>
  settings?: { fan?: string | null; water?: string | null; sweep_count?: number | null; order?: number | null; sweep_forbidden?: boolean; mop_forbidden?: boolean }
}

export interface HrVectorMap {
  room_reference?: 'last_cleaning'
  map_source?: 'stored' | 'realtime' | 'cached'; layout_revision?: string; fetched_at?: number
  ok: boolean; error?: string
  width: number; height: number; resolution_cm: number; size_m?: [number, number]
  origin: [number, number]; map_id?: number | string
  rooms: HrRoom[]
  walls: Array<[number, number]>
  charger_px: [number, number] | null
  path?: Array<[number, number]>
  robot_px?: [number, number] | null
  route_info?: { points?: number; at?: string | number | null; live?: boolean }
  route_error?: string
  floor?: string; floor_id?: string | number
  active?: boolean
  no_go_zones?: Array<{ mode: number; px: Array<[number, number]> }>
  virtual_walls?: Array<{ px: [number, number, number, number] }>
}

export function canTargetRooms(map: HrVectorMap | null) {
  return map?.ok === true && !!map.layout_revision && (map.map_source === 'realtime' ||
    (map.map_source === 'stored' && map.room_reference === 'last_cleaning'))
}

/** Revisions identify geometry. Local room labels and the active floor can change independently. */
function matchesSelection(before: HrVectorMap, after: HrVectorMap, ids: number[]) {
  if (!canTargetRooms(before) || !canTargetRooms(after) ||
      before.map_source !== after.map_source || before.layout_revision !== after.layout_revision ||
      before.map_id !== after.map_id || before.floor_id !== after.floor_id || before.floor !== after.floor) return false
  return ids.every(id => {
    const original = before.rooms.filter(r => r.id === id)
    const current = after.rooms.filter(r => r.id === id)
    return original.length === 1 && current.length === 1 && typeof original[0].name === 'string' &&
      original[0].name === current[0].name
  })
}

export interface HrFloor { id: string | number; name: string; time?: number }
export interface HrConsumable { name: string; remaining_min: number; full_min: number; percent: number | null; hours_left: number }
export interface HrDiagnostics { consumables?: HrConsumable[]; faults?: Array<{ bit?: number; label?: string } | string>; totals?: Record<string, number> }

const STORE = 'omega.robomap.homerun'
export const DEFAULT_URL = 'http://localhost:8787'

export function isHostedStudio() {
  return typeof location !== 'undefined' && ['omegaatelier.de', 'www.omegaatelier.de', 'omegaatelier.pages.dev'].includes(location.hostname)
}

/** The signed relay always targets the Mac's default bridge. Never apply
 * a command reviewed against a different scan or host to that device. */
export function isMacBridge(url: string) {
  return ['http://localhost:8787', 'http://127.0.0.1:8787', 'http://[::1]:8787'].includes(url.replace(/\/+$/, ''))
}

export function loadConfig(): HrConfig {
  try {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('homerun') : null
    if (q) return { url: q.replace(/\/+$/, '') }
    const v = JSON.parse(localStorage.getItem(STORE) || 'null') as HrConfig | null
    if (v?.url) return v
  } catch { /* privater Modus o. Ä. */ }
  return { url: DEFAULT_URL }
}
export function saveConfig(c: HrConfig) {
  try { localStorage.setItem(STORE, JSON.stringify({ url: c.url.replace(/\/+$/, ''), token: c.token || undefined })) } catch { /* egal */ }
}

export class HrError extends Error {
  constructor(message: string, readonly kind: 'network' | 'auth' | 'http' | 'nomap', readonly status = 0) { super(message) }
}

/** Übersetzt Netzwerkfehler in etwas, womit man etwas anfangen kann. */
function netHint(url: string) {
  const page = typeof location !== 'undefined' ? location.origin : ''
  const mobile = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
  const loopback = /^http:\/\/(localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::|\/|$)/i.test(url)
  if (mobile && loopback) return `„localhost“ bezeichnet hier dein Smartphone, nicht den Mac mit der Bridge. Auf 5G ist dein Heimserver außerdem nicht erreichbar. Für die veröffentlichte HTTPS-Seite brauchst du einen privaten, TLS-gesicherten Fernzugriff mit Token. Für einen lokalen Test müssen Smartphone und Mac im selben WLAN sein und die Vorschau über den Mac erreichbar sein.`
  if (page.startsWith('https:') && url.startsWith('http:') && !loopback) return `Die HTTPS-Seite kann eine unverschlüsselte HTTP-Verbindung zum Heimnetz blockieren. Für die veröffentlichte Seite nutze einen privaten, TLS-gesicherten Fernzugriff mit Token; gib Port 8787 nicht ungeschützt im Internet frei.`
  return `HomeRun-Bridge nicht erreichbar. Läuft „./homerun start“? Steht ${page || 'diese Seite'} in „cors_origins“ der config.json? Im Browser die Nachfrage nach Zugriff aufs lokale Netzwerk erlauben.`
}

/**
 * „Failed to fetch“ sagt nicht, *warum*. Eine Probe ohne CORS (`no-cors`) trennt die
 * beiden häufigsten Fälle: Antwortet die Bridge überhaupt (dann blockiert CORS diese
 * Seite) oder ist sie gar nicht erreichbar (läuft nicht, falsche Adresse, Safari
 * blockiert HTTP von einer HTTPS-Seite)? Runde 15.
 */
async function diagnose(url: string): Promise<string> {
  const page = typeof location !== 'undefined' ? location.origin : ''
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const safari = /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|Android/.test(ua)
  // Auf dem Handy ist „localhost“ das Handy selbst — das ist dann die eigentliche Ursache.
  if (/iPhone|iPad|iPod|Android/i.test(ua) && /^http:\/\/(localhost|127\.|\[::1\])/i.test(url)) return netHint(url)
  if (safari && page.startsWith('https:') && url.startsWith('http:')) {
    return `Safari blockiert von ${page} jede unverschlüsselte Verbindung zu ${url} – auch zu localhost. Öffne OmegaAtelier für die Bridge in Chrome auf dem Mac, oder nutze die lokale Vorschau (http://localhost:5173).`
  }
  let reachable = false
  try {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 2500)
    await fetch(url + '/api/health', { mode: 'no-cors', cache: 'no-store', redirect: 'error', signal: ac.signal })
    clearTimeout(t); reachable = true
  } catch { /* nicht erreichbar */ }
  if (reachable) {
    return `Die Bridge läuft, lässt diese Seite aber nicht zu. Trage in der config.json unter „cors_origins“ exakt „${page}“ ein (mit/ohne www genau so) und starte „./homerun start“ neu. Abgelehnte Adressen stehen jetzt im Bridge-Terminal.`
  }
  return netHint(url)
}

export class HomeRun {
  constructor(readonly cfg: HrConfig) {}

  private headers(json = false): HeadersInit {
    const h: Record<string, string> = {}
    if (json) h['Content-Type'] = 'application/json'
    if (this.cfg.token) h.Authorization = `Bearer ${this.cfg.token}`
    return h
  }

  async req<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const needsAck = body !== undefined && ['/api/command','/api/map/target-clean'].includes(path)
    if (body !== undefined && isHostedStudio()) {
      if (!isMacBridge(this.cfg.url)) throw new HrError('Auf der Website ist nur die HomeRun-Bridge auf diesem Mac steuerbar.', 'auth', 403)
      const [{useAuthStore},{api}] = await Promise.all([import('@/store/useAuthStore'),import('@/components/twin/privateApi')])
      const owner = useAuthStore.getState().ownerId
      if (!owner) throw new HrError('Melde dich für die Steuerung mit dem Eigentümerkonto an.', 'auth', 403)
      const response = await api('bridge-command',owner,signal ?? new AbortController().signal,path,undefined,body)
      const data = await response.json().catch(() => null)
      if (!data || data.ok === false || (needsAck && data.ok !== true)) {
        throw new HrError('Die Bridge hat den Auftrag nicht bestätigt. Bitte prüfe den Gerätestatus.', 'http')
      }
      return data as T
    }
    let r: Response
    try {
      r = await fetch(this.cfg.url + path, {
        method: body === undefined ? 'GET' : 'POST', headers: this.headers(body !== undefined),
        body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', redirect: 'error', signal,
      })
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e
      if ((e as Error)?.name === 'TimeoutError') throw new HrError('Die HomeRun-Bridge antwortet nicht rechtzeitig.', 'network')
      throw new HrError(await diagnose(this.cfg.url), 'network')
    }
    if (r.status === 401 || r.status === 403) throw new HrError('Das Backend verlangt ein Token (Datei „api_token“ neben der config.json).', 'auth', r.status)
    let data: unknown = null
    try { data = await r.json() } catch { /* kein JSON */ }
    const d = data as { ok?: boolean; error?: string } | null
    if (!r.ok || d?.ok === false) {
      const msg = d?.error || `HTTP ${r.status}`
      throw new HrError(msg, r.status === 404 && /map/i.test(path) ? 'nomap' : 'http', r.status)
    }
    if (needsAck && d?.ok !== true) throw new HrError('Die Bridge hat den Auftrag nicht bestätigt. Bitte prüfe den Gerätestatus.', 'http')
    return data as T
  }

  state = () => this.req<HrState>('/api/state', undefined, AbortSignal.timeout(12000))
  async caps(): Promise<HrCaps> {
    try {
      // The original server returns its HTML app for unknown GET routes.
      return await this.req<HrCaps | null>('/api/capabilities', undefined, AbortSignal.timeout(12000)) ?? {}
    } catch (e) {
      if (e instanceof HrError && e.status === 404) return {}
      throw e
    }
  }
  map = (force = false) => this.req<HrVectorMap>('/api/map/vector' + (force ? '?force=1' : ''), undefined, AbortSignal.timeout(40000))
  async cleanMapRooms(map: HrVectorMap, ids: number[], passes: number, confirmedFloor: boolean) {
    if (!ids.length || ids.length > 100 || new Set(ids).size !== ids.length ||
        !ids.every(id => Number.isInteger(id) && id >= 0 && id <= 255) ||
        !Number.isInteger(passes) || passes < 1 || passes > 5) throw new Error('Ungültige Raumauswahl oder Anzahl der Durchgänge.')
    const fresh = await this.map(true)
    if (!matchesSelection(map, fresh, ids)) {
      throw new Error('Karte oder Raumnamen haben sich geändert. Bitte die Karte neu laden und die Räume erneut wählen.')
    }
    if (fresh.map_source === 'stored' && !confirmedFloor) {
      throw new Error('Bitte prüfen, ob Staubi auf der angezeigten Etage steht.')
    }
    return this.req('/api/map/target-clean', {
      mode: 'rooms', target: ids, passes, revision: fresh.layout_revision, confirm_floor: confirmedFloor,
    })
  }
  cleanZone = (rect: number[], revision: string) => this.req('/api/map/clean-zone', { rect, revision })
  /** Rechteck in Kartenpixeln [x1, y1, x2, y2] auf der aktuellen Live-Karte reinigen (Bridge: target-clean, Modus zone) */
  targetZone = (rect: [number, number, number, number], revision: string, passes = 1) =>
    this.req('/api/map/target-clean', { mode: 'zone', target: rect, passes, revision })
  floors = () => this.req<{ ok: boolean; floors: HrFloor[]; selected: string | number | null; active: string | number | null }>('/api/floors')
  selectFloor = (id: string | number) => this.req('/api/floors/select', { id })
  diagnostics = () => this.req<HrDiagnostics>('/api/diagnostics')
  command = (action: 'start' | 'pause' | 'stop' | 'home' | 'locate') => this.req('/api/command', { action })
  remote = (direction: HrDirection) => this.req('/api/remote', { direction })
  runs = () => this.req<{ ok: boolean; runs: HrRun[] }>('/api/map/runs')
  run = (id: string) => this.req<{ ok: boolean; id: string; at: number | null; points: Array<[number, number]> }>('/api/map/runs/' + encodeURIComponent(id))
  fan = (level: string) => this.req('/api/fan', { level })
  water = (level: string) => this.req('/api/water', { level })
  cleanRooms = (rooms: number[], passes = 1) => this.req('/api/rooms/clean', { rooms, passes })
  goto = (x: number, y: number) => this.req('/api/goto', { x, y })
  mapping = () => this.req('/api/mapping', {})

  /**
   * Zustand als Strom (Server-Sent Events über fetch, damit auch ein Token mitgeht).
   * Verbindet bei Abbruch selbst neu; gibt eine Abmeldefunktion zurück.
   */
  stream(onState: (s: HrState) => void, onLink: (up: boolean, err?: HrError) => void): () => void {
    const ac = new AbortController()
    let stop = false, wait = 1000
    const loop = async () => {
      while (!stop) {
        try {
          const r = await fetch(this.cfg.url + '/api/events', { headers: this.headers(), cache: 'no-store', redirect: 'error', signal: ac.signal })
          if (r.status === 401 || r.status === 403) throw new HrError('Das Backend verlangt ein Token.', 'auth', r.status)
          if (!r.ok || !r.body) throw new HrError(`Ereignisstrom: HTTP ${r.status}`, 'http', r.status)
          onLink(true); wait = 1000
          const rd = r.body.getReader(), dec = new TextDecoder()
          let buf = ''
          for (;;) {
            const { value, done } = await rd.read()
            if (done) break
            buf += dec.decode(value, { stream: true })
            let cut: number
            while ((cut = buf.search(/\r?\n\r?\n/)) >= 0) {
              const block = buf.slice(0, cut); buf = buf.slice(cut).replace(/^\r?\n\r?\n/, '')
              const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n')
              if (data) { try { onState(JSON.parse(data) as HrState) } catch { /* Teilstück */ } }
            }
          }
          throw new HrError('Ereignisstrom beendet', 'network')
        } catch (e) {
          if (stop || (e as Error)?.name === 'AbortError') return
          onLink(false, e instanceof HrError ? e : new HrError(await diagnose(this.cfg.url), 'network'))
          await new Promise((res) => setTimeout(res, wait))
          wait = Math.min(15000, wait * 1.7)
        }
      }
    }
    void loop()
    return () => { stop = true; ac.abort() }
  }
}

/** /api/map/vector → neutrale Eingabe für buildLiveSim. */
export function toLiveInput(v: HrVectorMap): LiveMapInput {
  const at = v.route_info?.at ?? null
  return {
    key: [
      v.layout_revision, v.robot_px, v.charger_px, v.floor_id, v.map_id, v.width, v.height, v.resolution_cm, v.origin,
      v.rooms.length, v.rooms.map(r => `${r.id}:${r.name}`).join(','), at, v.path?.length ?? 0, v.route_info?.live ? 'L' : '',
    ].join('|'),
    res: v.resolution_cm || 5,
    origin: v.origin ?? [0, 0],
    rooms: v.rooms.map((r) => ({ id: r.id, name: r.name, rings: r.rings, area: r.area_m2 })),
    walls: v.walls ?? [],
    charger: v.charger_px ?? null,
    path: v.path ?? [],
    nogo: (v.no_go_zones ?? []).map((z) => ({ mode: z.mode, px: z.px })),
    vwalls: (v.virtual_walls ?? []).map((w) => w.px),
    routeLive: !!v.route_info?.live,
    routeAt: at,
  }
}

export const STATE_DE: Record<HrRobotState, string> = {
  unknown: 'Status unbekannt', idle: 'Bereit', cleaning: 'Reinigt', paused: 'Pausiert', returning: 'Fährt zur Station', docked: 'An der Station', charging: 'Lädt', emptying: 'Entleert den Staubbehälter', error: 'Störung',
}
export const LEVEL_DE: Record<string, string> = {
  quiet: 'Leise', gentle: 'Leise', normal: 'Normal', strong: 'Stark', max: 'Turbo', closed: 'Aus', low: 'Wenig', middle: 'Mittel', high: 'Viel',
}
export const levelDe = (v: string | null | undefined) => (v ? LEVEL_DE[v] ?? v : '—')
