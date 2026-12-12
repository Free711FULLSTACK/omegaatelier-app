/** Personal desktop files require an explicit plan link, regardless of the local preview port. */
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { TEMPLATES } from '@/data/templates'
import type { Floor, PlanDocument } from '@/types'
import { DemoStudio } from '@/features/robomap/RobotStudio'
import { localDrafts } from '@/atelier/drafts'
import { computeRoboSim } from '@/features/robomap/compute'

const OWN_KEY = 'omega.robomap.wohnung'
const Detail = lazy(() => import('@/features/robomap/RoboMapView').then(m => ({ default: m.RoboMapView })))

function current(): { floor: Floor; title: string } | null {
  try {
    const raw = localStorage.getItem('omega.plan.current')
    if (!raw) return null
    const doc = JSON.parse(raw) as PlanDocument
    const f = doc.floors.find((x) => x.id === doc.activeFloorId) ?? doc.floors[0]
    return f?.rooms.length ? { floor: f, title: doc.title } : null
  } catch { return null }
}

/** Grundriss aus dem Link übernehmen (#plan=base64url-JSON) und nur lokal speichern */
function importFromHash(): void {
  const m = /[#&]plan=([A-Za-z0-9_-]+)/.exec(location.hash)
  if (!m) return
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/')
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
    const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
    const f = JSON.parse(json) as Floor
    if (!f || !Array.isArray(f.rooms) || !Array.isArray(f.walls) || !Array.isArray(f.furniture) || !f.rooms.length) throw new Error('kein Grundriss')
    localStorage.setItem(OWN_KEY, JSON.stringify(f))
  } catch (e) { console.warn('[saugroboter] Grundriss-Link ungültig', e) }
  history.replaceState(null, '', location.pathname + location.search)
}

function own(): Floor | null {
  try { const raw = localStorage.getItem(OWN_KEY); return raw ? (JSON.parse(raw) as Floor) : null } catch { return null }
}

function pick(q: string | null): { floor: Floor; title: string; own: Floor | null } {
  importFromHash()
  const cur = current(), mine = own()
  if (cur && q === 'aktuell') return { ...cur, own: cur.floor }
  if (mine && q !== 'bungalow') return { floor: mine, title: mine.name || 'Meine Wohnung', own: mine }
  const doc = TEMPLATES.find((t) => t.id === 'house-bungalow')!.build()
  const floor = { ...doc.floors[0], id: 'bungalow-142-eg' }
  return { floor, title: doc.title, own: q === 'bungalow' ? floor : null }
}

/** Ein lokaler Entwurf als eigener Grundriss (?entwurf=<id>), z. B. die Laserscan-Fassung der Wohnung */
function draftFloor(id: string | null): Floor | null {
  if (!id) return null
  const doc = localDrafts().find((d) => d.id === id)
  const floor = doc ? (doc.floors.find((f) => f.id === doc.activeFloorId) ?? doc.floors[0] ?? null) : null
  if (!floor) return null
  // Das Schema der Entwürfe kennt die Saugroboter-Zusätze nicht: aus dem gespeicherten Rohtext übernehmen
  try {
    const raw = JSON.parse(localStorage.getItem('omega.atelier.draft.' + id) || 'null') as { floors?: Array<Floor & RoboExtrasCarrier> } | null
    const rf = raw?.floors?.find((f) => f.id === floor.id)
    return rf ? withRobo(floor, rf) : floor
  } catch { return floor }
}
type RoboExtrasCarrier = { roboLayout?: string; robo?: unknown }
/** Station, Sperrzonen und Reinigungsplan eines Grundrisses behalten, wenn ein Entwurf sie verloren hat. */
function withRobo(floor: Floor, from: Floor & RoboExtrasCarrier): Floor {
  const f = floor as Floor & RoboExtrasCarrier
  return { ...floor, roboLayout: f.roboLayout ?? from.roboLayout, robo: f.robo ?? from.robo } as Floor
}

export function SaugroboterPage() {
  const go = useNavigate()
  const route = useLocation()
  return <RobotRoute key={route.key} close={() => (window.history.state?.idx > 0 ? go(-1) : go('/'))}/>
}

function RobotRoute({ close }: { close: () => void }) {
  const route = useLocation()
  const [mode, setMode] = useState<'overview' | 'detail' | 'connect' | 'live'>(() => {
    const query = new URLSearchParams(route.search)
    if (query.has('live')) return 'live'
    return query.has('at') || query.get('ansicht') === 'details' ? 'detail' : 'overview'
  })
  const plan = new URLSearchParams(route.search).get('plan')
  const entwurf = new URLSearchParams(route.search).get('entwurf')
  const fromDraft = useMemo(() => draftFloor(entwurf), [entwurf, route.key])
  const { floor, title, own: mine } = useMemo(() => pick(plan), [plan, route.key])
  const loopback = ['localhost', '127.0.0.1'].includes(location.hostname)
  const desktopDraft = entwurf === 'desktop-wohnung' || entwurf === 'desktop-wohnung-laser'
  const useDesktopFile = !fromDraft && loopback && (entwurf ? desktopDraft : plan === 'wohnung')
  const file = useDesktopFile ? (entwurf === 'desktop-wohnung-laser' ? '/__local/wohnung-laser.json' : '/__local/wohnung.json') : null
  const [loaded, setLoaded] = useState<{ file: string; floor: Floor | null } | null>(null)
  useEffect(() => {
    if (!file) return
    const ac = new AbortController()
    fetch(file, { signal: ac.signal, cache: 'no-store' }).then(async r => {
      if (!r.ok) throw Error()
      const data = await r.json() as Floor & RoboExtrasCarrier
      if (!Array.isArray(data.rooms) || !Array.isArray(data.furniture) || !Array.isArray(data.walls)) throw Error()
      const saved = localDrafts().find(doc => doc.id === (entwurf ?? 'desktop-wohnung'))?.floors.find(f => f.id === data.id)
      if (!ac.signal.aborted) setLoaded({ file, floor: saved ? withRobo(saved, data) : data })
    }).catch(() => { if (!ac.signal.aborted) setLoaded({ file, floor: null }) })
    return () => ac.abort()
  }, [file, entwurf])
  if (file && loaded?.file !== file) return <main className="rs-studio"><div className="rs-empty" role="status">Wohnung wird geladen …</div></main>
  const problem = file && !loaded?.floor ? 'Die lokale Wohnungsdatei fehlt.'
    : plan === 'aktuell' && !current() ? 'In diesem Browser ist kein aktueller Entwurf gespeichert.'
    : entwurf && !fromDraft && !file ? 'Dieser Entwurf ist in diesem Browser nicht gespeichert.' : ''
  if (problem) return <main className="rs-studio">
    <div className="rs-empty" role="status">
      <h2>Grundriss nicht verfügbar</h2>
      <p>{problem}</p>
      <Link to="/saugroboter?plan=bungalow" replace>Demo-Grundriss öffnen</Link>
      <button onClick={close}>Zurück</button>
    </div>
  </main>
  const personal = fromDraft ?? (file ? loaded?.floor : null)
  const props = { floor: personal ?? floor, title: personal?.name ?? title }
  if (mode === 'overview') return <DemoStudio {...props} onSwitch={() => setMode('connect')} onDetails={() => setMode('detail')} onClose={close}/>
  return <Suspense fallback={<main className="rs-studio"><div className="rs-empty" role="status">Roboteransicht wird geladen …</div></main>}>
    <Detail {...props} ownPlan={personal ?? mine} compute={computeRoboSim} live={mode !== 'detail'} setupFirst={mode === 'connect'}
      onOverview={() => setMode('overview')} onClose={mode === 'live' ? close : () => setMode('overview')} />
  </Suspense>
}
