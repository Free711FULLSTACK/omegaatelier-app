import { AccountLink } from '@/components/auth/AccountLink'
import type { RoboFloor } from './model'
/**
 * RoboLive — die Saugroboter-Karte für Philips-Saugroboter mit kompatibler lokaler Bridge.
 *
 * Verbindet sich mit „HomeRun Local“ im Heimnetz: Karte (Räume, Laserwände, Station,
 * Sperrzonen, letzte Route) wird zur 3D-Szene, der Zustand kommt als Live-Strom,
 * Befehle gehen zurück an den Roboter (Start, Pause, Stopp, Station, Finden,
 * Saugkraft, Wasser, Räume reinigen, Hinfahren).
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import {
  X, Play, Pause, Square, Tv, Moon, LightbulbOff, House, BellRing, Settings, PlugZap, WifiOff, RotateCcw, Box, Map as MapIcon, Crosshair, Clapperboard, Route,
  Radar as RadarIcon, Tag, ScanSearch, Battery, BatteryCharging, Timer, Gauge, Droplets, Wrench, CircleCheck, TriangleAlert, Navigation,
  Layers, Wind, Check, RefreshCw, Bot, Activity, RotateCw, FlipHorizontal2, Magnet, Sparkles, Move, ScanLine,
  Gamepad2, ArrowUp, ArrowDown, ArrowLeft, ArrowRight,
} from 'lucide-react'
import { buildLiveSim, buildLivePlanSim, buildRoboSim, liveCmd, type RoboSim, type Phase, type V2 } from './model'
import { historyHeat, scanTwin, type HistoryRun, type ScanTwin } from './scanTwin'
import { cleanStretches, JUMP_CM } from './pathKind'
import { xf, xfInv, planField, robotSamples, autoAlign, snapNear, fitOf, planKey, loadAlign, saveAlign, type AlignFit, type AlignT } from './align'
import type { Floor } from '@/types'
import { robotFloor, IDENTITY } from './vectorize'
import { RoboScene } from './RoboMapScene'
import { DeviceAssistant } from './DeviceAssistant'
import { LaserFloorMap } from './LaserFloorMap'
import { LiveStudio } from './RobotStudio'
import { HomeRunWindow } from './HomeRunWindow'
import { useRobo, newLive, type View, type Layers as LayerSet } from './store'
import {
  HomeRun, HrError, isHostedStudio, isMacBridge, loadConfig, saveConfig, supports, toLiveInput, STATE_DE, levelDe, DEFAULT_URL,
  type HrConfig, type HrState, type HrCaps, type HrFloor, type HrDiagnostics, type HrVectorMap, type HrRobotState, type HrDirection, type HrRun,
} from './homerun'
import { readCachedMap, saveCachedMap } from './mapCache'
import { KiPanel, RadarCard } from './RoboMapView'
import { LightPanel } from './LightPanel'
import { DEFAULT_PLAN } from './model'
import type { Live } from './store'
import './robomap.css'

const FurnitureFocus = lazy(() => import('./FurnitureFocus').then(m => ({ default: m.FurnitureFocus })))

const de1 = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const de0 = (v: number) => Math.round(v).toLocaleString('de-DE')
const clock = (ms: number) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const MOVING: HrRobotState[] = ['cleaning', 'returning', 'paused']

type Link = 'connecting' | 'online' | 'offline'
type MapStatus = 'idle' | 'loading' | 'ok' | 'none' | 'error'
interface LogItem { at: number; kind: 'state' | 'cmd' | 'err' | 'map'; title: string; detail?: string }

/** Was die Szene zeigt. null = Position unbekannt (Roboter unterwegs, keine Live-Route). */
function scenePhase(s: HrState | null, routeLive: boolean): Phase | null {
  if (!s) return 'done'
  switch (s.state) {
    case 'docked': case 'charging': return 'charge'
    case 'idle': return 'done'
    case 'cleaning': return routeLive ? 'clean' : null
    case 'returning': return routeLive ? 'return' : null
    default: return routeLive ? 'done' : null
  }
}
const statusClass = (s: HrState | null, link: Link) => link !== 'online' ? 'off' : !s ? 'done' : s.state === 'cleaning' ? 'clean' : s.state === 'returning' ? 'return' : s.state === 'error' ? 'err' : s.state === 'paused' ? 'paused' : 'charge'

export interface RoboLiveProps {
  title: string; onClose?: () => void; onSimulation?: () => void
  setupFirst?: boolean
  /** Eigener Grundriss: Live-Daten werden darauf ausgerichtet und dargestellt */
  plan?: Floor | null
  compute?: (floor: Floor, title: string) => Promise<RoboSim>
  /** Aus der Roboterkarte erzeugten Grundriss als neuen Entwurf öffnen (nur, wo die App das anbietet) */
  onImportPlan?: (floor: Floor, title: string) => void
}
type MapMode = 'plan' | 'robot'
type Fit = AlignFit & { key: string; manual?: boolean }

export function RoboLiveView(props: RoboLiveProps) {
  const [cfg, setCfg] = useState<HrConfig>(() => loadConfig())
  const [connection, setConnection] = useState(0)
  function applyCfg(c: HrConfig) {
    saveConfig(c)
    setCfg(c)
    setConnection(n => n + 1)
  }
  // Entering setup from the simulation must not contact a LAN device before confirmation.
  if (props.setupFirst && !connection) return <div className="rm-root rm-liveroot rs-pairing">
    <Setup cfg={cfg} err={null} link="offline" onApply={applyCfg} onClose={props.onSimulation}/>
  </div>
  return <RoboConnection key={connection} {...props} cfg={cfg} applyCfg={applyCfg} />
}

function RoboConnection({ title, onClose, onSimulation, setupFirst, plan: planProp, compute, onImportPlan, cfg, applyCfg }: RoboLiveProps & { cfg: HrConfig; applyCfg: (c: HrConfig) => void }) {
  const ownPlan = planProp?.rooms?.length ? planProp : null
  const query = new URLSearchParams(location.search)
  const privateApartment = ownPlan && (query.get('plan') === 'wohnung' || (ownPlan as RoboFloor).roboLayout === 'wohnung')
  const apartmentView = !!ownPlan && (query.get('ansicht') === 'moebel' || (privateApartment && !query.has('ansicht') && !query.has('remote') && !query.has('zone')))
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(clock)
  }, [])
  const hr = useMemo(() => new HomeRun(cfg), [cfg])
  const live = useMemo(() => newLive(), [])
  const [link, setLink] = useState<Link>('connecting')
  const [err, setErr] = useState<HrError | null>(null)
  const [st, setSt] = useState<HrState | null>(null)
  const [caps, setCaps] = useState<HrCaps | null>(null)
  const [capsError, setCapsError] = useState(false)
  const [floors, setFloors] = useState<{ list: HrFloor[]; selected: string | number | null }>({ list: [], selected: null })
  const [diag, setDiag] = useState<HrDiagnostics | null>(null)
  const [mapStatus, setMapStatus] = useState<MapStatus>('idle')
  const [cached, setCached] = useState(true)
  const hasStudio = setupFirst || location.pathname === '/saugroboter'
  const [studio, setStudio] = useState(() => hasStudio && !query.has('zone') &&
    !query.has('remote') && !query.has('ansicht') && !query.has('at'))
  const [mapErr, setMapErr] = useState('')
  const [vmap, setVmap] = useState<HrVectorMap | null>(null)
  const [rsim, setSim] = useState<RoboSim | null>(null)
  const [psim, setPsim] = useState<RoboSim | null>(null)
  const [mode, setMode] = useState<MapMode>('robot')
  const view = useRobo(s => s.view)
  const defaultViewSet = useRef(false)
  const [fit, setFit] = useState<Fit | null>(null)
  const [aligning, setAligning] = useState(false)
  const [alignBusy, setAlignBusy] = useState(false)
  const [log, setLog] = useState<LogItem[]>([])
  const [setup, setSetup] = useState(false)
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'err'; id: number } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [remoteOpen, setRemoteOpen] = useState(() => new URLSearchParams(location.search).get('remote') === '1')
  const [passes, setPasses] = useState(1)
  const [gotoAsk, setGotoAsk] = useState<V2 | null>(null)
  const prevState = useRef<HrRobotState | null>(null)
  const simKey = useRef('')

  const addLog = useCallback((it: Omit<LogItem, 'at'>) => setLog((l) => [{ ...it, at: Date.now() }, ...l].slice(0, 40)), [])
  const say = useCallback((text: string, tone: 'ok' | 'err' = 'ok') => setToast({ text, tone, id: Date.now() }), [])
  useEffect(() => { if (!toast) return; const i = setTimeout(() => setToast(null), 3800); return () => clearTimeout(i) }, [toast])

  /* ── Karte laden und in eine Szene verwandeln ── */
  const mapRequest = useRef(0)
  /** Runde 18: Karte anwenden — frisch aus der Cloud oder sofort aus dem Gerätespeicher. */
  const applyMap = useCallback((v: HrVectorMap, cached: boolean) => {
    const input = toLiveInput(v)
    if (input.key !== simKey.current && (!apartmentView || v.route_info?.live)) {
      const s = buildLiveSim(input, title)
      simKey.current = input.key
      live.t = s.T.cleanEnd; live.skipTo = live.t; live.reset++
      setSim(s)
      addLog({ kind: 'map', title: cached ? 'Letzte Karte angezeigt · wird aktualisiert' : v.route_info?.points ? 'Karte & Route geladen' : 'Karte geladen', detail: `${s.rooms.length} Räume · ${de1(s.totalArea)} m²${v.floor ? ' · ' + v.floor : ''}` })
    }
    setVmap(v); setCached(cached); setMapStatus('ok'); setMapErr('')
  }, [title, live, addLog, apartmentView])
  const cacheKey = 'map:' + cfg.url
  useEffect(() => {
    let alive = true
    void readCachedMap(cacheKey).then((v) => { if (alive && v && !simKey.current) applyMap(v, true) }).catch(() => { /* Wait for a valid bridge response. */ })
    return () => { alive = false }
  }, [cacheKey, applyMap])
  const loadMap = useCallback(async (force = false) => {
    const request = ++mapRequest.current
    setMapStatus((s) => (s === 'ok' ? s : 'loading'))
    try {
      const v = await hr.map(force)
      if (request !== mapRequest.current) return null
      applyMap(v, false)
      void saveCachedMap(cacheKey, v)
      return v
    } catch (e) {
      if (request !== mapRequest.current) return null
      const he = e as HrError
      setCached(true)
      setMapStatus(he.kind === 'nomap' ? 'none' : 'error'); setMapErr(he.message)
      return null
    }
  }, [hr, applyMap, cacheKey])

  /* ── Runde 18: Live-Schätzung. Tuya liefert während der Fahrt keine Position. Die letzte Route
     liegt aber auf der Zeitachse (≈ 1 Punkt/s), und die Fahrzeit kommt live — also wird die
     Zeitachse auf denselben Anteil der Fahrt gesetzt. Nur Anzeige, klar als Schätzung markiert. ── */
  useEffect(() => {
    const s = rsim, pts = vmap?.route_info?.points ?? 0, min = st?.clean_time
    if (!s?.live?.hasRoute || s.live.routeLive || st?.state !== 'cleaning' || !pts || min == null) return
    const frac = Math.max(0.01, Math.min(0.98, (min * 60) / pts))
    const t = s.T.cleanStart + frac * (s.T.cleanEnd - s.T.cleanStart)
    live.t = t; live.skipTo = t; live.reset++
    useRobo.getState().set({ playing: false })
  }, [st?.clean_time, st?.state, rsim, vmap, live])

  /* ── Designte Karte aus dem Laserscan, wenn es keinen eigenen Plan gibt ── */
  const mapSig = vmap ? [vmap.floor_id ?? '', vmap.map_id ?? '', vmap.width, vmap.height, vmap.rooms.map((r) => `${r.id}:${r.name}:${r.area_m2}`).join(',')].join('|') : ''
  const rsimRef = useRef<RoboSim | null>(null)
  rsimRef.current = rsim
  const autoFloor = useMemo(() => {
    if (studio || ownPlan || !mapSig || !rsimRef.current?.live) return null
    try { return robotFloor(rsimRef.current, vmap?.floor || 'Aus Roboterkarte') } catch { return null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studio, ownPlan, mapSig, !!rsim])
  const plan = ownPlan ?? autoFloor

  // The apartment renderer reads the design directly. A fresh trail also needs a laser-to-plan fit.
  const needsAlignment = apartmentView ? !!vmap?.route_info?.live : !studio
  /* ── Grundriss: Geometrie einmal rechnen ── */
  useEffect(() => {
    if (!needsAlignment || !plan?.rooms?.length) { setPsim(null); return }
    let alive = true
    const run = compute ? compute(plan, title) : new Promise<RoboSim>((res, rej) => setTimeout(() => { try { res(buildRoboSim(plan, title)) } catch (e) { rej(e) } }, 0))
    run.then((s) => alive && setPsim(s)).catch(() => { if (alive) { setPsim(null); setMode('robot') } })
    return () => { alive = false }
  }, [plan, compute, title, needsAlignment])
  const pf = useMemo(() => (psim ? planField(psim) : null), [psim])
  const smp = useMemo(() => (needsAlignment && rsim?.live ? robotSamples(rsim) : null), [needsAlignment, rsim])
  const akey = useMemo(() => (!plan || !vmap ? '' : ownPlan ? `${planKey(plan)}|${[vmap.floor_id ?? '', vmap.map_id ?? '', vmap.width, vmap.height].join(':')}` : `auto|${mapSig}`), [plan, ownPlan, vmap, mapSig])

  /* ── Ausrichtung: gemerkt oder automatisch ── */
  useEffect(() => {
    if (!pf || !smp || !akey || fit?.key === akey) return
    if (!ownPlan) { setFit({ ...fitOf(pf, smp, IDENTITY), key: akey }); return }
    const stored = loadAlign(akey)
    if (stored) { setFit({ ...fitOf(pf, smp, stored), key: akey, manual: stored.manual }); return }
    setAlignBusy(true)
    const id = setTimeout(() => {
      const f = autoAlign(pf, smp)
      setAlignBusy(false)
      setFit({ ...f, key: akey })
      if (f.score >= 0.55) { saveAlign(akey, f); addLog({ kind: 'map', title: 'Auf Grundriss ausgerichtet', detail: `Passt zu ${Math.round(f.score * 100)} %` }) }
      else { setMode('robot'); say('Roboterkarte und Grundriss passen nicht eindeutig zusammen – bitte ausrichten.', 'err') }
    }, 40)
    return () => clearTimeout(id)
  }, [pf, smp, akey, fit, ownPlan, addLog, say])

  /* ── Was gezeigt wird ── */
  const sim = useMemo(() => {
    if (mode === 'plan' && psim && rsim && fit) {
      try { return buildLivePlanSim(psim, rsim, fit, title) } catch { return rsim }
    }
    return rsim
  }, [mode, psim, rsim, fit, title])
  const planReady = !!(psim && rsim && fit)
  useEffect(() => { useRobo.setState({ sel: [], target: null }) }, [mode])

  /* ── Ausrichten von Hand ── */
  const openAlign = () => {
    if (!rsim?.live || !pf || !smp || !ownPlan) return
    const T: AlignT = fit ?? { th: 0, s: 1, tx: 0, ty: 0, mir: false }
    setMode('plan'); setAligning(true)
    useRobo.setState({ alignOn: true, alignT: { th: T.th, s: T.s, tx: T.tx, ty: T.ty, mir: T.mir }, alignPts: rsim.live.wallPts })
    useRobo.getState().set({ view: 'top', director: false })
  }
  const closeAlign = (commit: boolean) => {
    const T = useRobo.getState().alignT
    if (commit && T && pf && smp && akey) {
      const f = fitOf(pf, smp, T)
      setFit({ ...f, key: akey, manual: true }); saveAlign(akey, { ...T, manual: true })
      addLog({ kind: 'map', title: 'Ausrichtung übernommen', detail: `Passt zu ${Math.round(f.score * 100)} %` })
    }
    setAligning(false)
    useRobo.setState({ alignOn: false, alignPts: null })
    useRobo.getState().set({ view: 'orbit', director: true })
  }

  /* ── Verbinden: Zustand, Fähigkeiten, Geschosse, Wartung, Karte, Live-Strom ── */
  useEffect(() => {
    let alive = true
    setLink('connecting'); setErr(null)
    useRobo.setState({
      t: 0, s: 0, phase: 'done', room: -1, playing: true, speed: 1, view: 'orbit', director: true, focus: null,
      layers: { path: true, lidar: true, dust: false, heat: false, furniture: false, labels: true, wet: true }, sel: [], target: null,
    })
    hr.state().then((s) => {
      if (!alive) return
      setSt(s); setLink('online'); setSetup(false)
      prevState.current = s.state
      addLog({ kind: 'state', title: `Verbunden · ${STATE_DE[s.state] ?? s.state}`, detail: s.source === 'sim' ? 'Simulator des Backends (kein local_key)' : s.source === 'cloud' ? `Tuya Cloud · ${s.battery ?? '–'} % Akku` : `${s.battery ?? '–'} % Akku` })
    }).catch((e: HrError) => {
      if (!alive) return
      setLink('offline'); setErr(e)
      // On the website the relay always targets the Mac. Keep the status panel
      // visible when that Mac is offline instead of asking for a different URL.
      if (!isHostedStudio() || !isMacBridge(cfg.url)) setSetup(true)
    })
    const off = hr.stream((s) => { if (alive) { setSt(s); setLink('online') } }, (up, e) => {
      if (!alive) return
      if (up) { setLink('online'); setErr(null) } else { setLink('offline'); setSt(null); if (e) setErr(e) }
    })
    return () => { alive = false; off() }
  }, [hr, addLog, cfg.url])
  useEffect(() => {
    setCaps(null)
    setCapsError(false)
    if (link !== 'online') return
    let alive = true
    let hadMap = false
    const readCapabilities = () => hr.caps().then(c => {
      if (!alive) return
      setCaps(c); setCapsError(false)
      if (!defaultViewSet.current && c.profile === 'cloud') useRobo.getState().set({ view: 'top', director: false })
      defaultViewSet.current = true
      if (supports(c, 'floors')) hr.floors().then(f => { if (alive && f) setFloors({ list: f.floors ?? [], selected: f.selected }) }).catch(() => {})
      if (supports(c, 'diagnostics')) hr.diagnostics().then(d => alive && setDiag(d)).catch(() => {})
      hadMap = supports(c, 'map')
      if (hadMap) void loadMap()
    }).catch(() => { if (alive) setCapsError(true) })
    void readCapabilities()
    // The bridge may accept HTTP before its first device-model poll completes.
    const retry = setInterval(() => {
      if (document.hidden) return
      hr.caps().then(c => {
        if (!alive) return
        setCaps(c); setCapsError(false)
        if (!hadMap && supports(c, 'map')) void loadMap()
        hadMap = supports(c, 'map')
      }).catch(() => { if (alive) setCapsError(true) })
    }, 30000)
    return () => { alive = false; clearInterval(retry) }
  }, [hr, link, loadMap])

  /* ── Zustandswechsel: Protokoll, Kartenabruf nach der Fahrt ── */
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const loadMapRef = useRef(loadMap)
  loadMapRef.current = loadMap
  // Opening the studio or website must be read-only, even for an owner with
  // map_request. The separate local detail view retains its live laser mode.
  const passive = (studio && !apartmentView) || isHostedStudio()
  const requestLaser = !passive && !apartmentView && link === 'online' && st?.online === true &&
    st.connected && caps?.features?.includes('map_request') === true
  useEffect(() => {
    if (!requestLaser) return
    const ac = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    void hr.req('/api/assistant', {action:'request',value:'get_both'}, ac.signal).then(() => {
      if (!ac.signal.aborted) timer = setTimeout(() => void loadMapRef.current(true), 4500)
    }).catch(() => {})
    return () => { ac.abort(); clearTimeout(timer) }
  }, [hr, requestLaser])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  useEffect(() => {
    if (!st) return
    const was = prevState.current
    if (was && was !== st.state) {
      addLog({ kind: st.state === 'error' ? 'err' : 'state', title: STATE_DE[st.state] ?? st.state, detail: st.state === 'error' ? `Fehlercode ${st.fault}` : st.battery != null ? `${st.battery} % Akku` : undefined })
      if (supports(caps, 'map') && MOVING.includes(was) && (st.state === 'docked' || st.state === 'charging' || st.state === 'idle')) {
        // Fahrt vorbei: Route erscheint in der Cloud mit etwas Verzug
        timers.current.forEach(clearTimeout)
        timers.current = (passive ? [15000] : [15000, 60000, 135000]).map(ms =>
          setTimeout(() => { if (!document.hidden) void loadMapRef.current(!passive) }, ms))
      }
    }
    prevState.current = st.state
  }, [st, caps, addLog, passive])
  const moving = !!st && MOVING.includes(st.state)
  // Live-Verfolgung während der Fahrt: alle 15 s Karte und Spur beim Gerät anfordern und neu laden.
  // Nur bei sichtbarer Seite (spart Cloud-Abrufe); die Tuya-Cloud kennt sonst nur die fertige Fahrt.
  const liveTrack = !passive && moving && link === 'online' && caps?.features?.includes('map_request') === true
  useEffect(() => {
    if (!liveTrack) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      if (!alive) return
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        try { await hr.req('/api/assistant', { action: 'request', value: 'get_both' }) } catch { /* nächster Versuch */ }
        await new Promise((r) => setTimeout(r, 4000))
        if (alive) void loadMapRef.current(true)
      }
      if (alive) timer = setTimeout(() => void tick(), 15000)
    }
    timer = setTimeout(() => void tick(), 1500)
    return () => { alive = false; clearTimeout(timer) }
  }, [liveTrack, hr])
  const hasMap = supports(caps, 'map')
  useEffect(() => {
    if (link !== 'online' || !hasMap || (passive && (!moving || st?.state === 'paused'))) return
    const i = setInterval(() => { if (!document.hidden) void loadMap() }, moving ? 30000 : 120000)
    return () => clearInterval(i)
  }, [link, moving, hasMap, loadMap, passive, st?.state])
  useEffect(() => {
    if (link !== 'online' || !supports(caps, 'diagnostics')) return
    const i = setInterval(() => hr.diagnostics().then(setDiag).catch(() => {}), 600000)
    return () => clearInterval(i)
  }, [link, caps, hr])

  /* ── Zustand in die Szene ── */
  const routeLive = !!sim?.live?.routeLive
  useEffect(() => {
    live.robotPhase = scenePhase(st, routeLive)
    live.battery = st?.battery ?? live.battery
  }, [st, routeLive, live])

  /* ── Befehle ── */
  const run = useCallback(async (label: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(label)
    try { await fn(); addLog({ kind: 'cmd', title: label }); say(done ?? `${label} gesendet`) }
    catch (e) { const m = (e as Error).message; addLog({ kind: 'err', title: `${label} fehlgeschlagen`, detail: m }); say(m, 'err') }
    finally { setBusy(null) }
  }, [addLog, say])

  // Nie gesaugte Stelle gezielt nachreinigen: Live-Karte anfordern, darauf neu abgleichen, Rechteck in Kartenpixeln schicken
  const canSpotClean = !!ownPlan && caps?.features?.includes('target_clean') === true && caps?.features?.includes('map_request') === true
    && !!st?.connected && ['idle', 'docked', 'charging'].includes(st?.state ?? '')
  const cleanSpot = useCallback(async (box: { x0: number; y0: number; x1: number; y1: number }) => {
    if (!ownPlan) throw new Error('Kein Grundriss')
    await hr.req('/api/assistant', { action: 'request', value: 'get_both' })
    await new Promise((r) => setTimeout(r, 4500))
    const fresh = await hr.map(true)
    if (fresh.map_source !== 'realtime' || !fresh.layout_revision) throw new Error('Staubi liefert gerade keine Live-Karte. Bitte gleich noch einmal versuchen.')
    const stored = akey ? loadAlign(akey) : null
    const tw = scanTwin(fresh, ownPlan as RoboFloor, stored?.manual ? stored : null)
    if (!tw.quality.trusted) throw new Error('Die Live-Karte passt gerade nicht sicher zum Grundriss. Es wurde nichts gesendet.')
    const res = fresh.resolution_cm || 5, m = 10
    const pts = [[box.x0 - m, box.y0 - m], [box.x1 + m, box.y0 - m], [box.x1 + m, box.y1 + m], [box.x0 - m, box.y1 + m]].map(([x, y]) => xfInv(tw.T, x, y))
    const xs = pts.map((p) => p.x / res), ys = pts.map((p) => p.y / res)
    const rect: [number, number, number, number] = [
      Math.max(0, Math.floor(Math.min(...xs))), Math.max(0, Math.floor(Math.min(...ys))),
      Math.min(fresh.width - 1, Math.ceil(Math.max(...xs))), Math.min(fresh.height - 1, Math.ceil(Math.max(...ys))),
    ]
    const m2 = ((rect[2] - rect[0]) * (rect[3] - rect[1]) * res * res) / 1e4
    if (rect[2] <= rect[0] || rect[3] <= rect[1]) throw new Error('Die Stelle liegt außerhalb der Live-Karte.')
    if (m2 > 16) throw new Error('Der Bereich wäre größer als 16 m². Es wurde nichts gesendet.')
    await hr.targetZone(rect, fresh.layout_revision)
  }, [hr, ownPlan, akey])

  const canGoto = supports(caps, 'goto') && !!st?.connected
  const canSelectRooms = supports(caps, 'rooms') && !!st?.connected
  const sel = useRobo((s) => s.sel)
  useEffect(() => {
    useRobo.setState({
      pick: canSelectRooms ? (room) => {
        if (room < 0) return
        const cur = useRobo.getState().sel
        useRobo.setState({ sel: cur.includes(room) ? cur.filter((r) => r !== room) : [...cur, room] })
      } : null,
      goto: canGoto ? (p) => setGotoAsk(p) : null,
    })
    return () => useRobo.setState({ pick: null, goto: null, sel: [], target: null })
  }, [canGoto, canSelectRooms])
  const cleanSel = () => {
    if (!canSelectRooms || !sim?.live || !sel.length) return
    const L = sim.live
    let ids: number[], note = ''
    if (L.planRooms) {
      const miss = sel.filter((i) => !L.planRooms![i]?.ids.length).map((i) => sim.rooms[i].name)
      if (miss.length) { say(`${miss.join(', ')}: auf der Roboterkarte kein passender Raum – Ausrichtung prüfen.`, 'err'); return }
      ids = [...new Set(sel.flatMap((i) => L.planRooms![i].ids))]
      const shared = sel.filter((i) => L.planRooms![i].shared)
      if (shared.length) note = ` · ${shared.map((i) => sim.rooms[i].name).join(', ')} gehört beim Roboter zu „${[...new Set(shared.map((i) => L.planRooms![i].names[0]))].join(', ')}“ und wird mitgereinigt`
    } else ids = sel.map((i) => L.rid[i])
    if (ids.some((id) => id > 255)) { say('Geteilte Räume kennt nur die App – der Roboter kann sie nicht einzeln reinigen.', 'err'); return }
    const names = sel.map((i) => sim.rooms[i]?.name).filter(Boolean).join(', ')
    void run(`Reinigt ${names}`, () => hr.cleanRooms(ids, passes), `${sel.length} ${sel.length === 1 ? 'Raum' : 'Räume'} · ${passes}× – los geht's${note}`)
  }
  const confirmGoto = () => {
    if (!canGoto || !sim || !gotoAsk) return
    const c = liveCmd(sim, gotoAsk); const p = gotoAsk
    setGotoAsk(null)
    if (!c) return
    useRobo.setState({ target: p })
    void run('Hierhin fahren', () => hr.goto(c.x, c.y), 'Fahrziel gesendet')
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t?.closest('dialog[open], input, textarea, select')) return
      const h = useRobo.getState()
      if (e.key === '1') h.set({ view: 'orbit', director: true })
      else if (e.key === '2') h.set({ view: 'top' })
      else if (e.key === '3') h.set({ view: 'follow' })
      else if (e.key === 'Escape') { if (aligning) closeAlign(false); else if (gotoAsk) setGotoAsk(null); else if (setup && link === 'online') setSetup(false); else onClose?.() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const replay = () => { live.t = 0; live.skipTo = 0; live.reset++; useRobo.getState().set({ view: 'orbit', playing: true, director: true }) }

  const online = link === 'online'
  const planFit = fit?.key === akey && fit && (fit.manual || fit.score >= .55) ? fit : null
  const trusted = online && st?.connected && st.source !== 'sim' && (st.source !== 'cloud' || st.online === true)
    && (st.last_update == null || now / 1000 - st.last_update < 60)
  const currentRoute = !!vmap?.route_info?.live && vmap.fetched_at != null && now / 1000 - vmap.fetched_at < 45
  const path = useMemo(() => apartmentView && trusted && currentRoute && planFit && vmap?.path
    ? vmap.path.filter(([x,y]) => Number.isFinite(x) && Number.isFinite(y)).map(([x,y]) => xf(planFit, x * vmap.resolution_cm, y * vmap.resolution_cm))
    : [], [apartmentView, trusted, currentRoute, planFit, vmap])
  // Echte Laserkarte im Wohnungsgrundriss: direkt gerastert und über die Station verankert (Runde 12)
  const [runs, setRuns] = useState<HrRun[]>([])
  const [runSel, setRunSel] = useState<{ id: string; at: number | null; points: Array<[number, number]> } | null>(null)
  const canRuns = apartmentView && link === 'online' && supports(caps, 'runs')
  const lastRouteAt = vmap?.route_info?.at ?? null
  useEffect(() => {
    if (!canRuns) return
    let alive = true
    hr.runs().then((r) => { if (alive) setRuns((r.runs ?? []).filter((x) => x.match)) }).catch(() => {})
    return () => { alive = false }
  }, [canRuns, hr, lastRouteAt])
  const pickRun = useCallback(async (id: string | null) => {
    if (!id) { setRunSel(null); return }
    try { const r = await hr.run(id); setRunSel({ id: r.id, at: r.at, points: r.points }) }
    catch (e) { say(e instanceof Error ? e.message : 'Fahrt konnte nicht geladen werden.', 'err') }
  }, [hr, say])
  // Die Karte wird alle 30–120 s neu geholt; gleicher Inhalt behält dieselbe Instanz, damit Abgleich,
  // Verlauf und Scan-Animation nicht bei jedem Abruf neu laufen
  const vmapKeep = useRef<{ key: string; map: HrVectorMap } | null>(null)
  const vmapT = useMemo(() => {
    if (!vmap) return null
    const key = toLiveInput(vmap).key + '|' + (vmap.ok === false ? 'x' : '') + (vmap.walls?.length ?? 0)
    if (vmapKeep.current?.key === key) return vmapKeep.current.map
    vmapKeep.current = { key, map: vmap }
    return vmap
  }, [vmap])
  const twin = useMemo<ScanTwin | null>(() => {
    if (!apartmentView || !ownPlan || !vmapT || vmapT.ok === false || !vmapT.walls?.length || !vmapT.rooms?.length) return null
    const m: HrVectorMap = runSel ? { ...vmapT, path: runSel.points, robot_px: null, route_info: { live: false, at: runSel.at, points: runSel.points.length } } : vmapT
    try {
      const stored = akey ? loadAlign(akey) : null
      return scanTwin(m, ownPlan as RoboFloor, stored?.manual ? stored : null)
    } catch (e) { console.warn('[robomap] Laserkarte im Grundriss', e); return null }
  }, [apartmentView, ownPlan, vmapT, akey, runSel])
  // Verlauf: alle passenden Fahrten laden (einmal je Fahrt, gemerkt) und übereinanderlegen
  const [history, setHistory] = useState<HistoryRun[]>([])
  const histCache = useRef(new Map<string, HistoryRun>())
  useEffect(() => {
    if (!canRuns || !runs.length) return
    let alive = true
    void (async () => {
      for (const r of runs.slice(0, 10)) {
        if (!alive) return
        if (histCache.current.has(r.id)) continue
        try { const d = await hr.run(r.id); histCache.current.set(r.id, { id: d.id, at: d.at, points: d.points }) } catch { /* einzelne Fahrt fehlt: übergehen */ }
      }
      if (alive) setHistory(runs.map((r) => histCache.current.get(r.id)).filter((v): v is HistoryRun => !!v))
    })()
    return () => { alive = false }
  }, [canRuns, runs, hr])
  const heat = useMemo(() => {
    if (!twin?.quality.trusted || !ownPlan || !history.length || !vmapT) return null
    try { return historyHeat(twin, ownPlan as RoboFloor, history, vmapT.resolution_cm || 5) } catch (e) { console.warn('[robomap] Verlauf', e); return null }
  }, [twin, ownPlan, history, vmapT])
  // Längen in der Auswahl wie im Feld: nur Saugstrecken (sobald die Fahrt geladen ist)
  const runsShown = useMemo(() => {
    const res = vmapT?.resolution_cm || 5
    return runs.map((r) => {
      const h = history.find((x) => x.id === r.id)
      if (!h || !vmapT) return r
      let px = 0
      for (const seg of cleanStretches(h.points, vmapT.origin, JUMP_CM / res)) for (let i = 1; i < seg.length; i++) px += Math.hypot(seg[i][0] - seg[i - 1][0], seg[i][1] - seg[i - 1][1])
      return { ...r, length_px: px }
    })
  }, [runs, history, vmapT])
  const assistant = <DeviceAssistant hr={hr} state={trusted ? st : null} caps={caps} map={vmap} reload={() => loadMap(true)} />
  if (apartmentView && ownPlan) {
    const state = trusted ? st : null
    const docked = state?.state === 'charging' || state?.state === 'docked' || state?.state === 'emptying'
    const px = docked ? vmap?.charger_px : currentRoute ? vmap?.robot_px : null
    const T = twin?.quality.trusted ? twin.T : planFit
    const position = state && vmap && px && T ? xf(T, px[0] * vmap.resolution_cm, px[1] * vmap.resolution_cm) : null
    return <><Suspense fallback={<main role="status">Wohnungsgrundriss wird geladen …</main>}><FurnitureFocus assistant={assistant} floor={ownPlan} state={state} position={position} path={path} onSimulation={onSimulation}
      twin={twin && !twin.quality.trusted ? { ...twin, path: [], pathLen: [], cover: null, coverage: [] } : twin} name={caps?.name ?? undefined}
      onCleanSpot={canSpotClean ? (box) => void run('Nachreinigen', () => cleanSpot(box), 'Staubi reinigt die Stelle') : undefined}
      runs={runsShown} runId={runSel?.id ?? null} onRun={(id) => void pickRun(id)} resCm={vmap?.resolution_cm || 5} heat={heat}
      caps={caps} busy={!!busy} feedback={toast?.text} onSetup={() => setSetup(true)}
      onCmd={a => void run({ start: 'Start', stop: 'Stopp', home: 'Zur Station', pause: 'Pause', locate: 'Orten' }[a], () => hr.command(a))}
      onFan={l => void run('Saugstärke', () => hr.fan(l), 'Saugstufe gesendet.')} /></Suspense>
      {setup && <div className="rm-root rm-liveroot"><Setup cfg={cfg} err={err} link={link} onApply={applyCfg} onClose={() => setSetup(false)} /></div>}</>
  }
  if (studio && !setup && !aligning && !remoteOpen) {
    const identity = vmap ? JSON.stringify([vmap.layout_revision, vmap.floor_id, vmap.floor, vmap.map_id, vmap.map_source, vmap.rooms.map(r => [r.id, r.name])]) : 'empty'
    const noMap = caps && !supports(caps, 'map')
    return <LiveStudio key={identity} sim={rsim ?? undefined} map={vmap ?? undefined} state={trusted ? st : null} caps={capsError ? null : caps}
      cached={cached || !online} now={now} robotUrl={cfg.url} connection={link}
      status={link === 'offline' || capsError || noMap ? 'error' : mapStatus}
      message={link === 'offline' && isHostedStudio() ? 'Öffne Omega Atelier auf dem Mac mit der Bridge und erlaube den lokalen Netzwerkzugriff.'
        : capsError ? 'Die Bridge meldet keine Gerätefunktionen.' : noMap ? 'Die Bridge liefert für dieses Gerät keine Karte.' : mapErr}
      onReload={() => { if (online && !capsError && !noMap) void loadMap(); else applyCfg(cfg) }}
      onDetails={() => setStudio(false)} onClose={onClose} onSwitch={onSimulation}/>
  }
  if (studio && setup) return <div className="rm-root rm-liveroot rs-pairing">
    <Setup cfg={cfg} err={err} link={link} onApply={applyCfg} onClose={online || rsim ? () => setSetup(false) : onSimulation ?? onClose}/>
  </div>
  const flat = !!vmap?.map_source && mode === 'robot' && view === 'top'
  return (
    <div className={'rm-root rm-liveroot' + (aligning ? ' rm-aligning' : '')}>
      {flat && vmap && <LaserFloorMap key={vmap.layout_revision} map={vmap}
        cleanRoom={trusted && caps?.features?.includes('room_target') && !!st && ['idle','docked','charging'].includes(st.state)
          ? (id, confirmed) => hr.cleanMapRooms(vmap, [id], 1, confirmed) : undefined}
        state={trusted ? st : null}
        cleanZone={online && st?.connected && (st.source !== 'cloud' || st.online === true) && vmap.map_source === 'realtime' && caps?.features?.includes('zones') ? hr.cleanZone : undefined} />}
      {sim && !flat && (
        <Canvas className="rm-canvas" dpr={[1, 1.75]} camera={{ fov: 34, near: 0.05, far: 400, position: [0, 24, 20] }}
          gl={{ antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => { gl.toneMapping = THREE.NoToneMapping }}>
          <RoboScene sim={sim} live={live} />
        </Canvas>
      )}
      {!sim && <div className="rm-live-void"><div className="rm-boot-ring"><i /><i /><i /><b>Ω</b></div></div>}

      <LiveHud assistant={assistant}
        live={live} onSay={say} sim={sim} vmap={vmap} st={st} caps={caps} capsError={capsError} setupOpen={setup}
        map={{ hasPlan: !!plan?.rooms?.length, own: !!ownPlan, mode, ready: planReady, fit, busy: alignBusy, planName: plan?.name ?? title, walls: autoFloor?.walls.length ?? 0 }}
        onImport={!ownPlan && autoFloor && onImportPlan ? () => onImportPlan(autoFloor, `${title} · aus Roboterkarte`) : undefined}
        onMode={(m) => { if (m === 'plan' && !planReady) { if (!alignBusy) openAlign(); return } setMode(m) }} onAlign={openAlign} floors={floors} diag={diag} log={log} link={link} err={err} busy={busy}
        title={title} cfg={cfg} mapStatus={mapStatus} mapErr={mapErr} passes={passes} setPasses={setPasses}
        onClose={onClose} onSimulation={onSimulation} onSetup={() => setSetup(true)} onReplay={replay}
        onStudio={!studio && rsim && vmap && hasStudio ? () => { setRemoteOpen(false); setStudio(true) } : undefined}
        onCmd={(a) => {
          const L: Record<string, string> = { start: st?.state === 'paused' ? 'Fortsetzen' : 'Start', pause: 'Pause', stop: 'Stopp', home: 'Zur Station', locate: 'Roboter finden' }
          void run(L[a], () => hr.command(a))
        }}
        onFan={(l) => void run(`Saugkraft ${levelDe(l)}`, () => hr.fan(l))}
        onWater={(l) => void run(`Wasser ${levelDe(l)}`, () => hr.water(l))}
        onCleanSel={cleanSel}
        onFloor={(id) => void run('Geschoss gewechselt', async () => { await hr.selectFloor(id); setFloors((f) => ({ ...f, selected: id })); await loadMap(true) })}
        onReload={() => void loadMap(true)}
        onMapping={() => void run('Kartierung gestartet', () => hr.mapping())}
        remoteOpen={remoteOpen} onRemoteToggle={() => setRemoteOpen(v => !v)}
      />

      {remoteOpen && supports(caps, 'remote') && (
        <section className="rm-panel rm-remote" aria-label="Virtuelle Fernbedienung">
          <header><div><Gamepad2 size={17} /><strong>Fernbedienung</strong></div><button aria-label="Fernbedienung schließen" onClick={() => setRemoteOpen(false)}><X size={16} /></button></header>
          <p>Jeder Tipp gibt einen kurzen Fahrimpuls. Danach sendet die Bridge automatisch Stopp.</p>
          <div className="rm-remote-pad">
            {([
              ['forward', 'Vorwärts', ArrowUp, 'up'], ['turn_left', 'Links drehen', ArrowLeft, 'left'],
              ['turn_right', 'Rechts drehen', ArrowRight, 'right'], ['backward', 'Rückwärts', ArrowDown, 'down'],
            ] as const).map(([direction, label, Icon, place]) => (
              <button key={direction} className={place} title={label} aria-label={label}
                disabled={!!busy || !st?.connected || st.source === 'cloud' && st.online !== true || !caps?.remote_directions?.includes(direction)}
                onClick={() => void run(label, () => hr.remote(direction as HrDirection), 'Fahrimpuls beendet · Stopp gesendet')}><Icon size={20} /></button>
            ))}
            <span className="center"><Bot size={16} /></span>
          </div>
          <small>Nur bei freier Fahrbahn und Sicht auf den Roboter benutzen.</small>
        </section>
      )}

      {aligning && pf && smp && <AlignPanel pf={pf} smp={smp} onDone={closeAlign} />}
      {setup && <Setup cfg={cfg} err={err} link={link} onApply={applyCfg} onClose={online || onSimulation ? () => (online ? setSetup(false) : onSimulation?.()) : undefined} />}

      {canGoto && gotoAsk && sim && (
        <section className="rm-panel rm-ask" role="dialog" aria-label="Fahrziel">
          <span className="rm-ok"><Navigation size={20} /></span>
          <h2>Hierhin fahren?</h2>
          <p>{(() => { const k = Math.floor((gotoAsk.x - sim.grid.ox) / sim.grid.cell) + Math.floor((gotoAsk.y - sim.grid.oy) / sim.grid.cell) * sim.grid.w; const r = sim.roomGrid[k]; return r >= 0 ? sim.rooms[r].name : 'Punkt auf der Karte' })()} · der Roboter nimmt Ziele erst an, wenn er die Station verlassen hat.</p>
          <div className="rm-row">
            <button className="rm-btn" onClick={confirmGoto}><Navigation size={15} />Losfahren</button>
            <button className="rm-btn alt" onClick={() => setGotoAsk(null)}>Abbrechen</button>
          </div>
        </section>
      )}
      {toast && <div key={toast.id} className={'rm-toast ' + toast.tone} role="status">{toast.tone === 'err' ? <TriangleAlert size={15} /> : <Check size={15} />}{toast.text}</div>}
    </div>
  )
}

/* ══════════════════════════════════════════════════════════════════════
   Anzeige
   ══════════════════════════════════════════════════════════════════════ */
interface HudProps {
  assistant: ReactNode
  onStudio?: () => void
  sim: RoboSim | null; vmap: HrVectorMap | null; st: HrState | null; caps: HrCaps | null; capsError: boolean; setupOpen: boolean
  floors: { list: HrFloor[]; selected: string | number | null }; diag: HrDiagnostics | null; log: LogItem[]
  link: Link; err: HrError | null; busy: string | null; title: string; cfg: HrConfig; mapStatus: MapStatus; mapErr: string
  passes: number; setPasses: (n: number) => void
  onClose?: () => void; onSimulation?: () => void; onSetup: () => void; onReplay: () => void
  onCmd: (a: 'start' | 'pause' | 'stop' | 'home' | 'locate') => void; onFan: (l: string) => void; onWater: (l: string) => void
  live: Live; onSay: (text: string, tone?: 'ok' | 'err') => void; onCleanSel: () => void; onFloor: (id: string | number) => void; onReload: () => void; onMapping: () => void
  remoteOpen: boolean; onRemoteToggle: () => void
  map: { hasPlan: boolean; own: boolean; mode: MapMode; ready: boolean; fit: Fit | null; busy: boolean; planName: string; walls: number }
  onMode: (m: MapMode) => void; onAlign: () => void; onImport?: () => void
}

function LiveHud(p: HudProps) {
  /* Runde 18: KI-Modus und LiDAR wie in der Simulation */
  const [ki, setKi] = useState(false)
  const cleanRef = useRef(p.onCleanSel); cleanRef.current = p.onCleanSel
  const { sim, st, link } = p
  const h = useRobo()
  const online = link === 'online'
  const has = (feature: Parameters<typeof supports>[1]) => supports(p.caps, feature)
  const canDrive = !!st?.connected && (st.source !== 'cloud' || st.online === true) && !p.busy
  const name = p.caps?.name || (p.caps?.model ? `Philips ${p.caps.model}` : 'Philips-Saugroboter')
  const cls = statusClass(st, link)
  const flat = !!p.vmap?.map_source && p.map.mode === 'robot' && h.view === 'top'
  const replaying = !flat && !!sim?.live?.hasRoute && !sim.live.routeLive && h.t < (sim?.T.cleanEnd ?? 0) - 0.5
  const unknownPos = !!st && MOVING.includes(st.state) && !sim?.live?.routeLive
  const status = !online ? (link === 'connecting' ? 'Verbinde …' : 'Nicht verbunden')
    : !st ? '—'
    : !st.connected ? (st.source === 'cloud' ? 'Tuya Cloud nicht erreichbar' : 'Roboter nicht erreichbar')
    : st.source === 'cloud' && st.online === false ? 'Roboter offline · letzter Tuya-Status'
    : st.source === 'cloud' && st.online == null ? 'Tuya-Status · Gerät nicht bestätigt'
    : st.state === 'cleaning' ? `Reinigt${st.clean_area != null ? ` · ${de0(st.clean_area)} m²` : ''}`
    : st.state === 'charging' ? `Lädt · ${st.battery ?? '–'} %`
    : STATE_DE[st.state] ?? st.state
  const fanLevels = has('fan') ? (p.caps?.fan_levels ?? (p.caps?.profile ? [] : ['quiet', 'normal', 'strong', 'max'])) : []
  const waterLevels = has('water') ? (p.caps?.water_levels ?? (p.caps?.profile ? [] : ['closed', 'low', 'middle', 'high'])) : []
  const hasCommands = (['start', 'pause', 'stop', 'home', 'locate'] as const).some(has)
  const bat = st?.battery ?? null
  const charging = st?.state === 'charging' || st?.state === 'docked'
  const visited = sim ? sim.rooms.filter((r) => r.order).length : 0
  const apartmentQuery = new URLSearchParams(location.search)
  apartmentQuery.set('ansicht', 'moebel')
  apartmentQuery.delete('remote')
  apartmentQuery.delete('zone')
  const at = p.vmap?.route_info?.at
  const atText = typeof at === 'number' ? new Date(at * (at < 1e12 ? 1000 : 1)).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : at ? String(at) : null

  return (
    <>
      <header className="rm-top">
        <div className="rm-brand">
          <AccountLink className="rm-account" />
          <span className="rm-mark"><b>Ω</b></span>
          <span><strong>OMEGA <em>Robo</em> <i className={'rm-livepill ' + (online ? 'on' : '')}>Live</i></strong><small>{name}{p.vmap?.floor ? ` · ${p.vmap.floor}` : ''}{sim ? ` · ${de1(sim.totalArea)} m²` : ''}</small></span>
        </div>
        {p.onSimulation
          ? <div className="rm-seg rm-modes" role="group" aria-label="Modus"><button onClick={p.onSimulation}>Simulation</button><button aria-pressed>Live</button></div>
          : <span />}
        <div className="rm-top-r">
          {p.onStudio && <button className="rm-x" title="Roboterkarte" aria-label="Roboterkarte" onClick={p.onStudio}><MapIcon size={17}/></button>}
          {p.assistant}
          {p.map.own && location.pathname === '/saugroboter' && <a className="rm-wohnung-link" href={'?' + apartmentQuery}>Wohnung</a>}
          <HomeRunWindow />
          <span className={'rm-status ' + cls}><i />{status}</span>
          <button className="rm-x" aria-label="Verbindung einstellen" title="Verbindung" onClick={p.onSetup}><Settings size={17} /></button>
          {p.onClose && <button className="rm-x" aria-label="Karte schließen" title="Schließen (Esc)" onClick={p.onClose}><X size={18} /></button>}
        </div>
      </header>

      {online && sim && (
        <aside className="rm-col rm-left">
          {p.map.hasPlan && (
            <section className="rm-panel rm-mapmode">
              <div className="rm-seg" role="group" aria-label="Karte">
                <button aria-pressed={p.map.mode === 'plan'} onClick={() => p.onMode('plan')} title={p.map.own ? `Dein Grundriss „${p.map.planName}“ mit den echten Daten` : 'Aus dem Laserscan erzeugter, begradigter Grundriss'}><Sparkles size={14} /><span>{p.map.own ? 'Mein Grundriss' : 'Entwurf · Beta'}</span></button>
                <button aria-pressed={p.map.mode === 'robot'} onClick={() => p.onMode('robot')} title="Die Laserkarte des Roboters"><ScanLine size={14} /><span>Roboterkarte</span></button>
              </div>
              {!p.map.own ? (
                <div className="rm-fit">
                  <span className="rm-fitv ok"><Sparkles size={12} />Aus dem Laserscan erzeugt · Türen bitte prüfen</span>
                  {p.onImport && <button className="rm-link" onClick={p.onImport} title="Als neuen Entwurf im Atelier öffnen – dein aktueller Entwurf bleibt erhalten"><Move size={13} />Als Entwurf</button>}
                </div>
              ) : <div className="rm-fit">
                {p.map.busy ? <span className="rm-fitv busy"><RefreshCw size={12} className="rm-spin" />richte aus …</span>
                  : p.map.fit ? <span className={'rm-fitv ' + (p.map.fit.score >= 0.7 ? 'ok' : p.map.fit.score >= 0.55 ? 'mid' : 'bad')}><i style={{ ['--f' as string]: p.map.fit.score } as CSSProperties} />passt {Math.round(p.map.fit.score * 100)} %{p.map.fit.manual ? ' · von Hand' : ''}</span>
                  : <span className="rm-fitv">noch nicht ausgerichtet</span>}
                <button className="rm-link" onClick={p.onAlign} disabled={p.map.busy}><Move size={13} />Ausrichten</button>
              </div>}
            </section>
          )}
          <section className="rm-panel rm-rooms rm-pick">
            <h3><span>Räume</span>{p.sim ? <button className="rm-kimini" onClick={() => setKi(true)} title="KI-Modus: Reinigungsplan aus einem Auftrag"><Sparkles size={12} />KI-Modus</button> : <small>{h.sel.length ? `${h.sel.length} gewählt` : 'antippen zum Wählen'}</small>}</h3>
            <ol>
              {sim.rooms.map((r) => {
                const on = h.sel.includes(r.idx)
                const pr = sim.live?.planRooms?.[r.idx]
                const s = pr ? p.vmap?.rooms.find((x) => pr.ids.includes(x.id))?.settings : p.vmap?.rooms.find((x) => String(x.id) === r.id)?.settings
                return (
                  <li key={r.id} className={(on ? 'sel ' : '') + (r.order ? 'done' : 'wait')} style={{ ['--c' as string]: r.color, ['--p' as string]: r.order ? 1 : 0 } as CSSProperties}>
                    <button onClick={() => useRobo.getState().pick?.(r.idx, r.label)} onDoubleClick={() => useRobo.getState().set({ focus: r.idx, focusAt: 0, view: 'orbit', director: true })} aria-pressed={on} title={`${r.name} ${on ? 'abwählen' : 'wählen'}`}>
                      <i>{on ? <Check size={13} /> : r.order || '–'}</i>
                      <span><b>{r.name}</b><small>{de1(r.area)} m²{pr ? (pr.ids.length ? ` · ${pr.shared ? 'teilt' : 'Roboter'}: ${pr.names.join(' + ')}` : ' · nicht zugeordnet') : `${s?.fan ? ` · ${levelDe(s.fan)}` : ''}${s?.water && s.water !== 'closed' ? ` · Wasser ${levelDe(s.water)}` : ''}`}{s?.sweep_forbidden ? ' · gesperrt' : ''}</small></span>
                      <em>{r.order ? <CircleCheck size={15} /> : ''}</em>
                    </button>
                  </li>
                )
              })}
            </ol>
            {has('rooms') && <div className="rm-pickbar">
              <div className="rm-seg" role="group" aria-label="Durchgänge">
                {[1, 2].map((n) => <button key={n} aria-pressed={p.passes === n} onClick={() => p.setPasses(n)}>{n}×</button>)}
              </div>
              <button className="rm-btn" disabled={!h.sel.length || !canDrive} onClick={p.onCleanSel}><Wind size={15} />{h.sel.length ? `${h.sel.length} reinigen` : 'Räume wählen'}</button>
            </div>}
          </section>
          {p.sim && <RadarCard live={p.live} phase={p.st?.state === 'cleaning' ? 'clean' : p.st?.state === 'returning' ? 'return' : 'done'} />}
          <Maintenance diag={p.diag} />
        </aside>
      )}
      {ki && p.sim && (
        <KiPanel sim={p.sim} plan={DEFAULT_PLAN} forecast={() => Promise.reject(new Error('live'))} onClose={() => setKi(false)}
          onApply={(plan, go) => {
            setKi(false)
            const sim = p.sim!
            const ids = (plan.order.length ? plan.order : sim.rooms.map((r) => r.id)).filter((id) => !plan.rooms[id]?.skip)
            useRobo.setState({ sel: ids.map((id) => sim.rooms.findIndex((r) => r.id === id)).filter((i) => i >= 0) })
            // Nach dem Neuzeichnen mit der neuen Auswahl starten (der Ref hält die aktuelle Funktion).
            if (go) setTimeout(() => cleanRef.current(), 120)
          }} />
      )}

      {online && (
        <aside className="rm-col rm-right">
          <section className="rm-panel rm-cover">
            <BatteryRing pct={bat == null ? null : bat / 100} charging={charging} />
            <div>
              <h3><span>{st ? STATE_DE[st.state] : 'Zustand'}</span></h3>
              <p className="rm-big">{st?.clean_area != null ? de0(st.clean_area) : '—'}<small> m² · {st?.clean_time != null ? de0(st.clean_time) : '—'} min</small></p>
              <p className="rm-sub">{sim?.live?.hasRoute ? `${p.vmap?.route_info?.live ? 'Aktuelle Fahrspur' : 'Letzte Fahrt'}${atText ? ' · ' + atText : ''} · ${de0(sim.pathLen)} m · ${visited} von ${sim.rooms.length} Räumen` : 'Noch keine Route geladen'}</p>
            </div>
          </section>
          <section className="rm-panel rm-tiles">
            {/* Runde 18: Akku steht schon groß im Ring — hier stattdessen die Räume der Karte */}
            <Tile icon={<MapIcon size={15} />} label="Räume" value={sim ? String(sim.rooms.length) : '—'} />
            <Tile icon={<Timer size={15} />} label="Zeit" value={st?.clean_time != null ? de0(st.clean_time) : '—'} sub="min" />
            <Tile icon={<Layers size={15} />} label="Fläche" value={st?.clean_area != null ? de0(st.clean_area) : '—'} sub="m²" />
            <Tile icon={<Activity size={15} />} label="Modus" value={st?.mode ? levelDe(st.mode) : '—'} />
            <Tile icon={<RadarIcon size={15} />} label="Quelle" value={st?.source === 'sim' ? 'Simulator' : st?.source === 'cloud' ? 'Cloud' : 'Lokal'}
              sub={st?.source === 'cloud' && p.caps?.fallback === 'lan_unreachable' ? 'unterwegs' : undefined} />
            <Tile icon={<TriangleAlert size={15} />} label="Störung" value={st?.fault == null ? '—' : st.fault ? `#${st.fault}` : 'keine'} tone={st?.fault ? 'warn' : 'ok'} />
          </section>
          {(fanLevels.length > 0 || waterLevels.length > 0) && <section className="rm-panel rm-levels">
            {fanLevels.length > 0 && <><h3><span>Saugkraft</span><small>{levelDe(st?.fan)}</small></h3>
            <div className="rm-seg" role="group" aria-label="Saugkraft">
              {fanLevels.map((l) => <button key={l} aria-pressed={st?.fan === l} disabled={!canDrive} onClick={() => p.onFan(l)}><Gauge size={14} /><span>{levelDe(l)}</span></button>)}
            </div>
            </>}
            {waterLevels.length > 0 && <><h3><span>Wasser</span><small>{levelDe(st?.water)}</small></h3>
            <div className="rm-seg" role="group" aria-label="Wasser">
              {waterLevels.map((l) => <button key={l} aria-pressed={st?.water === l} disabled={!canDrive} onClick={() => p.onWater(l)}><Droplets size={14} /><span>{levelDe(l)}</span></button>)}
            </div>
            </>}
          </section>}
          <LightPanel onSay={p.onSay} />
          <LiveLog log={p.log} />
        </aside>
      )}

      {online && (
        <div className="rm-mobile">
          <span className={'rm-status ' + cls}><i />{status}</span>
          <div><b>{bat == null ? '—' : `${bat} %`}</b><small>Akku</small></div>
          <div><b>{st?.clean_area != null ? de0(st.clean_area) : '—'}</b><small>m²</small></div>
          <div><b>{h.sel.length || '–'}</b><small>gewählt</small></div>
          {sim && p.map.hasPlan && (
            <button className="rm-mobmap" onClick={() => p.onMode(p.map.mode === 'plan' ? 'robot' : 'plan')} title="Grundriss / Roboterkarte">
              {p.map.mode === 'plan' ? <Sparkles size={15} /> : <ScanLine size={15} />}<small>{p.map.mode === 'plan' ? 'Plan' : 'Laser'}</small>
            </button>
          )}
        </div>
      )}

      {online && has('map') && unknownPos && st?.state === 'cleaning' && sim?.live?.hasRoute && (
        <div className="rm-notice"><Bot size={16} /><span><b>Unterwegs · Position geschätzt.</b> {st.clean_area ?? 0} m² · {st.clean_time ?? 0} min. Staubi steht dort, wo er bei der letzten Fahrt nach derselben Zeit war. Tuya liefert für diesen Roboter keine Live-Position.</span></div>
      )}
      {online && has('map') && unknownPos && !replaying && !(st?.state === 'cleaning' && sim?.live?.hasRoute) && (
        <div className="rm-notice"><Bot size={16} /><span><b>Unterwegs.</b> Tuya hat für diese Fahrt noch keine aktuelle Position geliefert.</span></div>
      )}

      {online && p.capsError && !p.setupOpen && (
        <div className="rm-notice err"><TriangleAlert size={16} /><span>Die Bridge konnte die Modellfunktionen nicht laden.</span><button className="rm-btn alt" onClick={p.onSetup}>Verbindung prüfen</button></div>
      )}
      {online && p.caps?.profile && !has('map') && !p.setupOpen && (
        <section className="rm-panel rm-ask">
          <h2>{p.caps.profile === 'sim' ? 'Simulator verbunden' : p.caps.profile === 'cloud' ? (p.caps.fallback === 'lan_unreachable' ? 'Unterwegs · Tuya-Status' : 'Tuya-Status verbunden') : name}</h2>
          <p>{p.caps.profile === 'sim' ? 'Der Simulator liefert Statusdaten und simuliert die Bedienung. Für deinen echten Staubi am Mac im Ordner bridge „Staubi einrichten“ doppelklicken.'
            : p.caps.profile === 'cloud' && p.caps.fallback === 'lan_unreachable' ? 'Staubi ist gerade nicht im WLAN dieses Macs. Status und Akku kommen über die Tuya-Cloud, nur lesend. Zu Hause wechselt die Bridge von selbst auf die lokale Steuerung.'
            : p.caps.profile === 'cloud' ? 'Status und Akku werden über Tuya angezeigt. Die Kartenfunktion ist für diese Bridge deaktiviert.' : 'Für dieses Modell liefert die Bridge keine Karte. Verfügbare Statuswerte und Befehle erscheinen in der Geräteansicht.'}</p>
        </section>
      )}
      {online && has('map') && !sim && (p.mapStatus === 'none' || p.mapStatus === 'error' || p.mapStatus === 'loading') && (
        <section className="rm-panel rm-ask">
          <span className="rm-ok">{p.mapStatus === 'loading' ? <RefreshCw size={20} className="rm-spin" /> : <MapIcon size={20} />}</span>
          <h2>{p.mapStatus === 'loading' ? 'Karte wird geladen' : 'Noch keine Karte'}</h2>
          <p>{p.mapStatus === 'loading' ? 'Karte, Räume und letzte Fahrt kommen aus der Cloud. Das dauert meist 10–20 Sekunden.' : p.mapErr || 'Das Backend hat noch keine gespeicherte Karte.'}{p.mapStatus !== 'loading' && ' Die Karte braucht die Cloud-Verknüpfung (config.json → cloud) und eine vollständige Kartierfahrt.'}</p>
          {p.mapStatus !== 'loading' && (
            <div className="rm-row">
              <button className="rm-btn" onClick={p.onReload}><RefreshCw size={15} />Neu laden</button>
              {has('mapping') && <button className="rm-btn alt" onClick={p.onMapping} disabled={!canDrive}><ScanSearch size={15} />Kartierung starten</button>}
            </div>
          )}
        </section>
      )}

      {online && (sim || hasCommands) && (
        <nav className="rm-dock" aria-label="Steuerung">
          {hasCommands && <div className="rm-seg rm-ctl" role="group" aria-label="Roboter">
            {st?.state === 'cleaning'
              ? has('pause') && <button className="rm-play" onClick={() => p.onCmd('pause')} disabled={!canDrive} title="Pause" aria-label="Pause"><Pause size={18} /></button>
              : has('start') && <button className="rm-play" onClick={() => p.onCmd('start')} disabled={!canDrive} title={st?.state === 'paused' ? 'Fortsetzen' : 'Ganze Wohnung reinigen'} aria-label="Start"><Play size={18} /></button>}
            {has('stop') && <button onClick={() => p.onCmd('stop')} disabled={!canDrive} title="Stopp" aria-label="Stopp"><Square size={16} /></button>}
            {has('home') && <button onClick={() => p.onCmd('home')} disabled={!canDrive} title="Zur Station" aria-label="Zur Station"><House size={17} /><span>Station</span></button>}
            {has('locate') && <button onClick={() => p.onCmd('locate')} disabled={!canDrive} title="Roboter finden (Signalton)" aria-label="Roboter finden"><BellRing size={16} /><span>Finden</span></button>}
          </div>}
          {has('rooms') && h.sel.length > 0 && (
            <div className="rm-seg"><button aria-pressed onClick={p.onCleanSel} disabled={!canDrive}><Wind size={16} /><span>{h.sel.length} {h.sel.length === 1 ? 'Raum' : 'Räume'} reinigen</span></button></div>
          )}
          {has('remote') && <div className="rm-seg"><button aria-pressed={p.remoteOpen} onClick={p.onRemoteToggle} title="Virtuelle Fernbedienung" aria-label="Fernbedienung"><Gamepad2 size={17} /><span>Fernbedienung</span></button></div>}
          {sim && <><div className="rm-seg" role="group" aria-label="Ansicht">
            {([['orbit', '3D', Box], ['top', 'Draufsicht', MapIcon], ['follow', 'Folgen', Crosshair]] as Array<[View, string, typeof Box]>).map(([v, l, I]) => (
              <button key={v} aria-pressed={h.view === v} onClick={() => h.set({ view: v, director: v === 'orbit' ? true : h.director })} title={l}><I size={16} /><span>{l}</span></button>
            ))}
            <button aria-pressed={h.view === 'orbit' && h.director} onClick={() => h.set({ view: 'orbit', director: !(h.view === 'orbit' && h.director) })} title="Automatische Kamera"><Clapperboard size={16} /><span>Regie</span></button>
          </div>
          <div className="rm-seg rm-layers" role="group" aria-label="Ebenen">
            {([['path', 'Route', Route], ['lidar', 'Laser', RadarIcon], ['heat', 'Lücken', Layers], ['labels', 'Namen', Tag]] as Array<[keyof LayerSet, string, typeof Box]>).map(([k, l, I]) => (
              <button key={k} disabled={flat && k === 'heat'} aria-pressed={h.layers[k]} onClick={() => h.toggle(k)} title={k === 'heat' ? (flat ? 'Lücken in der 3D-Ansicht anzeigen' : 'Lücken: Fläche, die die letzte Fahrt nicht erreicht hat') : l}><I size={16} /><span>{l}</span></button>
            ))}
          </div>
          </>}
          {sim?.live?.hasRoute && !sim.live.routeLive && <div className="rm-seg"><button onClick={p.onReplay} title="Letzte Fahrt erneut abspielen" aria-label="Fahrt abspielen"><RotateCcw size={16} /></button></div>}
          {has('floors') && p.floors.list.length > 1 && (
            <div className="rm-seg" role="group" aria-label="Geschoss">
              {p.floors.list.map((f) => <button key={String(f.id)} aria-pressed={String(p.floors.selected) === String(f.id)} onClick={() => p.onFloor(f.id)}>{f.name}</button>)}
            </div>
          )}
        </nav>
      )}

      {online && sim && (has('rooms') || has('goto') || replaying) && <div className="rm-hint"><b>LIVE</b> {replaying ? 'Letzte Fahrt wird nachgezeichnet' : has('rooms') ? 'Räume antippen wählt' : ''}{has('goto') && <span>Doppeltippen zum Hinfahren</span>}</div>}
      {!online && !p.err && link === 'connecting' && <div className="rm-hint"><b>…</b> Verbinde mit {p.cfg.url}</div>}
      {!online && p.err && !p.setupOpen && <div className="rm-notice err"><WifiOff size={16} /><span>{p.err.message}</span><button className="rm-btn alt" onClick={p.onSetup}>Einrichten</button></div>}
    </>
  )
}

function BatteryRing({ pct, charging }: { pct: number | null; charging: boolean }) {
  const R = 44, C = 2 * Math.PI * R
  return (
    <div className={'rm-ring' + (charging ? ' charging' : '')}>
      <svg viewBox="0 0 110 110" aria-hidden="true">
        <defs><linearGradient id="rmgb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#41f0a8" /><stop offset="0.6" stopColor="#6ff3ff" /><stop offset="1" stopColor="#7aa8ff" /></linearGradient></defs>
        <circle cx="55" cy="55" r={R} className="bg" />
        {Array.from({ length: 60 }, (_, i) => <line key={i} x1="55" y1="4" x2="55" y2={i % 5 ? 7 : 9} transform={`rotate(${i * 6} 55 55)`} className="tick" />)}
        <circle cx="55" cy="55" r={R} className="fg" style={{ stroke: 'url(#rmgb)', strokeDasharray: `${C * (pct ?? 0)} ${C}` }} transform="rotate(-90 55 55)" />
      </svg>
      <b>{pct == null ? '—' : <>{Math.round(pct * 100)}<small>%</small></>}</b>
    </div>
  )
}

function Tile({ icon, label, value, sub, bar, tone }: { icon: ReactNode; label: string; value: string; sub?: string; bar?: number; tone?: 'ok' | 'warn' }) {
  return (
    <div className={'rm-tile ' + (tone ?? '')}>
      <small>{icon}{label}</small>
      <b>{value}{sub && <em>{sub}</em>}</b>
      {bar !== undefined && <u><i style={{ width: `${Math.max(0, Math.min(1, bar)) * 100}%` }} /></u>}
    </div>
  )
}

const PART_DE: Record<string, string> = { 'Side brush': 'Seitenbürste', 'Main brush': 'Hauptbürste', 'Roll brush': 'Hauptbürste', Filter: 'Filter', Mop: 'Mopp', 'Mop pad': 'Mopp', Sensors: 'Sensoren', Sensor: 'Sensoren', 'Dust bag': 'Staubbeutel' }
function Maintenance({ diag }: { diag: HrDiagnostics | null }) {
  const items = diag?.consumables ?? []
  if (!items.length) return null
  return (
    <section className="rm-panel rm-maint">
      <h3><span>Wartung</span><small>Restlaufzeit</small></h3>
      <ul>
        {items.slice(0, 5).map((c) => {
          const pc = c.percent ?? 0
          return (
            <li key={c.name} className={pc < 15 ? 'warn' : ''}>
              <span><Wrench size={12} />{PART_DE[c.name] ?? c.name}</span>
              <em>{de0(c.hours_left)} h</em>
              <u><i style={{ width: `${Math.max(2, Math.min(100, pc))}%` }} /></u>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function LiveLog({ log }: { log: LogItem[] }) {
  const ICON = { state: Bot, cmd: Navigation, err: TriangleAlert, map: MapIcon }
  return (
    <section className="rm-panel rm-events">
      <h3><span>Protokoll</span><small>live</small></h3>
      <ul>
        {log.slice(0, 7).map((e, i) => {
          const I = ICON[e.kind]
          return (
            <li key={e.at + e.title} className={(e.kind === 'err' ? 'obstacle' : e.kind === 'cmd' ? 'clean' : e.kind === 'map' ? 'map' : 'dock') + (i === 0 ? ' new' : '')}>
              <i><I size={13} /></i>
              <span><b>{e.title}</b>{e.detail && <small>{e.detail}</small>}</span>
              <time>{clock(e.at).slice(0, 5)}</time>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/* ── Einrichtung ── */
function Setup({ cfg, err, link, onApply, onClose }: { cfg: HrConfig; err: HrError | null; link: Link; onApply: (c: HrConfig) => void; onClose?: () => void }) {
  const [url, setUrl] = useState(cfg.url)
  const [token, setToken] = useState(cfg.token ?? '')
  const origin = typeof location !== 'undefined' ? location.origin : 'https://omegaatelier.pages.dev'
  const snippet = `"cors_origins": ["${origin}"]`
  const [copied, setCopied] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const targetConfig = () => {
    try {
      const u = new URL(url.trim() || DEFAULT_URL)
      if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.search || u.hash) throw new Error()
      return { url: u.href.replace(/\/+$/, ''), token: token.trim() || undefined }
    } catch { setInvalid(true); return null }
  }
  // Ein Klick am Mac: der Helfer „OMEGA Robo verbinden“ (URL omegarobo://) startet die Bridge im Terminal,
  // danach versucht die Seite mehrmals neu zu verbinden
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent) && !/iPhone|iPad/i.test(navigator.userAgent)
  const [oneClick, setOneClick] = useState<'idle' | 'starting' | 'waiting'>('idle')
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const connectOneClick = () => {
    const target = targetConfig()
    if (!target) return
    setOneClick('starting')
    window.location.href = 'omegarobo://verbinden'
    timers.current = [3500, 8000, 14000, 22000, 32000].map((ms, i, all) => setTimeout(() => {
      onApply(target)
      if (i === all.length - 1) setOneClick('waiting')
    }, ms))
  }
  return (
    <section className="rm-panel rm-setup" role="dialog" aria-label="Roboter verbinden"
      onKeyDown={e => { if (e.key === 'Escape' && onClose) { e.stopPropagation(); onClose() } }}>
      {onClose && <button className="rm-x small" aria-label="Schließen" onClick={onClose}><X size={15} /></button>}
      <span className="rm-ok"><PlugZap size={20} /></span>
      <h2>Philips-Saugroboter verbinden</h2>
      <p>{isHostedStudio() ? 'Die Karte kommt von der HomeRun-Bridge auf diesem Mac. Zum Steuern brauchst du das bestätigte Eigentümerkonto und die private Mac-Vorschau.' : 'Gib die Adresse deiner HomeRun-Bridge ein. Sie liefert die Karte und meldet, welche Funktionen dein Roboter unterstützt.'}</p>
      {isMac && <div className="rm-oneclick">
        <button className="rm-btn rm-oneclick-btn" type="button" onClick={connectOneClick} disabled={oneClick === 'starting'}>
          <PlugZap size={16} />{oneClick === 'idle' ? 'Mac-Helfer starten' : oneClick === 'starting' ? 'Starte Bridge …' : 'Erneut versuchen'}</button>
        <small>{oneClick === 'waiting' ? 'Keine Antwort. Ist der Helfer „OMEGA Robo verbinden“ auf diesem Mac eingerichtet (bridge/tools/install-helper.sh)? Protokoll: ~/Library/Logs/omega-robo-verbinden.log'
          : 'Startet die Bridge auf diesem Mac im Hintergrund und meldet, ob Staubi verbunden ist.'}</small>
      </div>}
      <form onSubmit={e => { e.preventDefault(); const target = targetConfig(); if (target) onApply(target) }}>
        <label><span>Adresse der Bridge</span><input value={url} autoFocus onChange={e => { setUrl(e.target.value); setInvalid(false); setToken('') }} placeholder={DEFAULT_URL} spellCheck={false} autoCapitalize="off" autoCorrect="off" inputMode="url" /></label>
        <label><span>Token <small>optional, wird in diesem Browser gespeichert</small></span><input value={token} onChange={(e) => setToken(e.target.value)} type="password" autoComplete="off" placeholder="Auf demselben Mac meist leer lassen" /></label>
        {invalid && <p className="rm-setup-err" role="alert">Gib eine HTTP- oder HTTPS-Adresse ohne Zugangsdaten und ohne Suchparameter ein.</p>}
        {err && link !== 'online' && <p role="alert" className="rm-setup-err"><TriangleAlert size={14} />{err.message}</p>}
        <div className="rm-row"><button className="rm-btn" type="submit"><PlugZap size={15} />{link === 'connecting' ? 'Verbinde …' : 'Verbinden'}</button></div>
      </form>
      <p className="rm-setup-note">{isHostedStudio() ? 'Öffne die Website auf dem Mac mit der Bridge. Auf dem Handy verweist localhost auf das Handy selbst.' : 'Im selben WLAN nutzt du am Smartphone die Adresse des Macs. Gib Port 8787 nicht öffentlich frei.'}</p>
      <details>
        <summary>Staubi am Mac einrichten</summary>
        <ol>
          <li>Im Projektordner <code>bridge</code> die Datei <b>Staubi einrichten</b> doppelklicken.</li>
          <li>Der Assistent sucht Staubi im WLAN und fragt nach Access ID und Access Secret deines Tuya-Projekts (iot.tuya.com → Cloud → Projekt). Das Secret bleibt auf dem Mac.</li>
          <li>Fertig. Die Bridge startet ab jetzt bei jedem Login. Zu Hause steuert sie Staubi lokal, unterwegs zeigt sie den Status über die Cloud.</li>
        </ol>
      </details>
      <details>
        <summary>Für Fortgeschrittene</summary>
        <ol>
          <li>Im lokalen Bridge-Ordner die <code>config.json</code> öffnen. Unter <code>model</code> die genaue Modellnummer vom Typenschild eintragen, einschließlich der Variante hinter dem Schrägstrich.</li>
          <li>Für einen per Tuya erreichbaren Roboter das bestehende Gerätekonto mit dem Tuya-Projekt verknüpfen. Der QR-Dialog nennt Smart Life. Ob sich ein Konto der Philips HomeRun-App damit verknüpfen lässt, ist offen.</li>
          <li>Sobald der Roboter im Projekt erscheint, Geräte-ID und Tuya-Zugangsdaten in die lokale <code>config.json</code> eintragen. Ohne lokalen Schlüssel zeigt OmegaAtelier dann den Tuya-Status als lesende Ansicht. Für lokale Steuerung zusätzlich die IP eintragen und <code>./homerun key</code> ausführen.</li>
          <li>In die <code>config.json</code> zusätzlich: <code>{snippet}</code> <button type="button" className="rm-copy" onClick={() => { void navigator.clipboard?.writeText(snippet).then(() => setCopied(true)) }}>{copied ? 'kopiert' : 'kopieren'}</button></li>
          <li>Im Ordner <code>bridge</code> startet <code>./homerun start</code> den Server auf Port 8787, <code>./homerun autostart install</code> bei jedem Login. Für Cloud-Karten des XU7100 muss <code>cloud_map_enabled</code> aktiviert sein.</li>
        </ol>
        <p className="rm-setup-note">Wenn OmegaAtelier und Bridge direkt auf demselben Mac laufen, kann <code>http://localhost:8787</code> funktionieren. Für Smartphone-Tests im WLAN muss die Vorschau vom Mac und die Bridge über die Mac-LAN-Adresse erreichbar sein; die erlaubte Seitenadresse in <code>cors_origins</code> muss exakt zur Vorschau passen.</p>
        <p className="rm-setup-note">Ohne <code>local_key</code> und ohne vollständige Tuya-Zugangsdaten startet der Simulator. Die Tuya-Zugangsdaten bleiben auf dem Mac. Für Cloud-Raumaufträge braucht die Bridge die Gerätefreigabe <code>room_target</code>.</p>
      </details>
    </section>
  )
}

/* ── Ausrichten von Hand ── */
function AlignPanel({ pf, smp, onDone }: { pf: ReturnType<typeof planField>; smp: ReturnType<typeof robotSamples>; onDone: (commit: boolean) => void }) {
  const T = useRobo((s) => s.alignT)
  const fitNow = useMemo(() => (T ? fitOf(pf, smp, T) : null), [T, pf, smp])
  const [busy, setBusy] = useState(false)
  const set = (U: AlignT) => useRobo.setState({ alignT: U })
  const rotAbout = (da: number) => {
    if (!T) return
    // um den Schwerpunkt der Laserkarte drehen, damit sie nicht wegwandert
    const mx = T.mir ? -smp.c.x : smp.c.x, c0 = Math.cos(T.th) * T.s, s0 = Math.sin(T.th) * T.s
    const pv = { x: T.tx + c0 * mx - s0 * smp.c.y, y: T.ty + s0 * mx + c0 * smp.c.y }
    const c = Math.cos(da), s = Math.sin(da), dx = T.tx - pv.x, dy = T.ty - pv.y
    set({ ...T, th: T.th + da, tx: pv.x + c * dx - s * dy, ty: pv.y + s * dx + c * dy })
  }
  const flip = () => {
    if (!T) return
    // Spiegeln an der senkrechten Achse durch den Schwerpunkt
    const mx = T.mir ? -smp.c.x : smp.c.x, c0 = Math.cos(T.th) * T.s, s0 = Math.sin(T.th) * T.s
    const pv = { x: T.tx + c0 * mx - s0 * smp.c.y, y: T.ty + s0 * mx + c0 * smp.c.y }
    const U = { ...T, mir: !T.mir }
    const mx2 = U.mir ? -smp.c.x : smp.c.x
    set({ ...U, tx: pv.x - (c0 * mx2 - s0 * smp.c.y), ty: pv.y - (s0 * mx2 + c0 * smp.c.y) })
  }
  const nudge = (dx: number, dy: number) => T && set({ ...T, tx: T.tx + dx, ty: T.ty + dy })
  const snap = () => { if (!T) return; setBusy(true); setTimeout(() => { set(snapNear(pf, smp, T)); setBusy(false) }, 10) }
  const auto = () => { setBusy(true); setTimeout(() => { const f = autoAlign(pf, smp); set({ th: f.th, s: f.s, tx: f.tx, ty: f.ty, mir: f.mir }); setBusy(false) }, 10) }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const st = e.shiftKey ? 25 : 4
      if (e.key === 'ArrowLeft') nudge(-st, 0); else if (e.key === 'ArrowRight') nudge(st, 0)
      else if (e.key === 'ArrowUp') nudge(0, -st); else if (e.key === 'ArrowDown') nudge(0, st)
      else if (e.key === 'q' || e.key === 'Q') rotAbout(-(e.shiftKey ? 5 : 0.5) * Math.PI / 180)
      else if (e.key === 'e' || e.key === 'E') rotAbout((e.shiftKey ? 5 : 0.5) * Math.PI / 180)
      else if (e.key === 'Enter') onDone(true)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const pct = fitNow ? Math.round(fitNow.score * 100) : 0
  const deg = T ? (((T.th * 180) / Math.PI) % 360 + 360) % 360 : 0
  return (
    <section className="rm-panel rm-align" role="dialog" aria-label="Ausrichten">
      <header>
        <span className="rm-ok"><Move size={18} /></span>
        <div><h2>Roboterkarte auf deinen Grundriss legen</h2><p>Ziehen verschiebt · Umschalt + Ziehen dreht · Pfeile / Q E fein</p></div>
        <div className={'rm-alignscore ' + (pct >= 70 ? 'ok' : pct >= 55 ? 'mid' : 'bad')}><b>{pct}<small>%</small></b><span>Laser {fitNow ? Math.round(fitNow.wallFit * 100) : 0} % · Fläche {fitNow ? Math.round(fitNow.freeFit * 100) : 0} % · Plan {fitNow ? Math.round(fitNow.planFit * 100) : 0} %</span></div>
      </header>
      <div className="rm-alignrow">
        <div className="rm-seg" role="group" aria-label="Drehen">
          <button onClick={() => rotAbout(-Math.PI / 2)} title="90° gegen den Uhrzeigersinn"><RotateCcw size={15} /><span>90°</span></button>
          <button onClick={() => rotAbout(Math.PI / 2)} title="90° im Uhrzeigersinn"><RotateCw size={15} /><span>90°</span></button>
          <button onClick={() => rotAbout(-Math.PI / 360)} title="−0,5°">−½°</button>
          <button onClick={() => rotAbout(Math.PI / 360)} title="+0,5°">+½°</button>
          <button onClick={flip} aria-pressed={!!T?.mir} title="Spiegeln"><FlipHorizontal2 size={15} /></button>
        </div>
        <div className="rm-seg" role="group" aria-label="Maßstab">
          <button onClick={() => T && set({ ...T, s: Math.max(0.85, T.s - 0.005) })} title="kleiner">−</button>
          <span className="rm-alignval">{T ? (T.s * 100).toFixed(1) : '100'} %</span>
          <button onClick={() => T && set({ ...T, s: Math.min(1.15, T.s + 0.005) })} title="größer">+</button>
        </div>
        <span className="rm-alignval dim">{deg.toFixed(1)}°</span>
      </div>
      <div className="rm-row">
        <button className="rm-btn alt" onClick={auto} disabled={busy}><Sparkles size={15} />Automatisch</button>
        <button className="rm-btn alt" onClick={snap} disabled={busy}><Magnet size={15} />{busy ? 'rechnet …' : 'Einrasten'}</button>
        <button className="rm-btn" onClick={() => onDone(true)} disabled={busy}><Check size={15} />Übernehmen</button>
        <button className="rm-btn alt" onClick={() => onDone(false)}>Abbrechen</button>
      </div>
    </section>
  )
}
