import { AccountLink } from '@/components/auth/AccountLink'
/**
 * RoboMapView — die Saugroboter-Karte als Vollbild (Claude, Runde 10).
 *
 * Ein Geschoss des Grundrisses wird zur Live-Karte eines Saug- und
 * Wischroboters: Kartierung mit LiDAR, Raumaufteilung, Randreinigung und
 * Bahnen, KI-Hinderniserkennung, Sperrzone, Teppich-Boost, Rückkehr und
 * Absaugstation. Im Modus „Live“ (RoboLive.tsx) zeigt und steuert dieselbe
 * Szene einen echten Philips HomeRun über HomeRun Local.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import {
  X, Play, Pause, RotateCcw, SkipForward, Box, Map as MapIcon, Crosshair, Clapperboard, Route, Radar as RadarIcon, Sparkles, Flame, Sofa, Tag,
  Battery, BatteryCharging, Timer, Hourglass, Gauge, Droplets, ScanLine, CircleCheck, House, TriangleAlert, Ban, Layers, Wind, Waves, Fan as FanIcon, ArrowUp, ArrowDown, ArrowRight,
} from 'lucide-react'
import type { Floor } from '@/types'
import { buildRoboSim, roomProgress, sampleSim, newState, normPlan, roomSetOf, DEFAULT_PLAN, FANS, WATERS, WORKS, FAN_DE, WATER_DE, WORK_DE, FAN_PA, TANK_ML, type RoboSim, type Phase, type MapEvent, type MapRoom, type CleanPlan, type RoboFloor, type RoomRule, type Fan, type Water, type Work } from './model'
import { kiPlan, KI_PRESETS, type KiResult } from './ai'
import { RoboScene, PHASE_SPEED } from './RoboMapScene'
import { useRobo, newLive, DEFAULT_LAYERS, RADAR_N, type Live, type View, type Layers as LayerSet } from './store'
import { RoboLiveView } from './RoboLive'
import './robomap.css'

const PH: Record<Phase, string> = { map: 'Kartierung', clean: 'Reinigung', return: 'Rückkehr', empty: 'Absaugen', charge: 'Lädt', done: 'Bereit' }
/** Restzeit: unter einer Stunde mm:ss, darüber h:mm (passt in die Kachel) */
const rest = (s: number) => s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}` : mmss(s)
const mmss = (s: number) => { const v = Math.max(0, s), m = Math.floor(v / 60), r = Math.floor(v % 60); return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` }
const de1 = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const de0 = (v: number) => Math.round(v).toLocaleString('de-DE')

export interface RoboMapProps {
  floor: Floor
  title: string
  onClose?: () => void
  /** Rechnet die Fahrt (in der App: im Worker). Ohne Angabe im Hauptfaden. */
  compute?: (floor: Floor, title: string, plan?: CleanPlan) => Promise<RoboSim>
  /** Mit dem echten Roboter starten (sonst Simulation; ?live in der Adresse wirkt genauso). */
  live?: boolean
  setupFirst?: boolean
  onOverview?: () => void
  /** Eigener Grundriss für die Live-Ansicht. Fehlt die Angabe, gilt `floor` (im Atelier: der offene Entwurf); null = keiner. */
  ownPlan?: Floor | null
  /** Live ohne eigenen Plan: aus der Roboterkarte erzeugten Grundriss als neuen Entwurf öffnen */
  onImportPlan?: (floor: Floor, title: string) => void
}

export function RoboMapView({ live, ownPlan, onImportPlan, setupFirst, onOverview, ...p }: RoboMapProps) {
  const [mode, setMode] = useState<'sim' | 'live'>(() => ((live ?? (typeof location !== 'undefined' && new URLSearchParams(location.search).has('live'))) ? 'live' : 'sim'))
  return mode === 'live'
    ? <RoboLiveView setupFirst={setupFirst} title={p.title} onClose={p.onClose} onSimulation={onOverview ?? (() => setMode('sim'))} plan={ownPlan === undefined ? p.floor : ownPlan} compute={p.compute} onImportPlan={onImportPlan} />
    : <RoboSimView {...p} onLive={() => setMode('live')} />
}

type Fc = { min: number; water: number; bat: number; breaks: number; area: number }
const PLAN_KEY = (id: string) => 'omega.robomap.plan.' + id
function loadPlan(floor: Floor): CleanPlan {
  try { const raw = localStorage.getItem(PLAN_KEY(floor.id)); if (raw) return normPlan(JSON.parse(raw)) } catch { /* privat/blockiert */ }
  return normPlan((floor as RoboFloor).robo?.plan ?? DEFAULT_PLAN)
}
function savePlan(floor: Floor, p: CleanPlan) { try { localStorage.setItem(PLAN_KEY(floor.id), JSON.stringify(p)) } catch { /* voll */ } }
const samePlan = (a: CleanPlan, b: CleanPlan) => JSON.stringify({ ...a, label: '' }) === JSON.stringify({ ...b, label: '' })
const PHS: Record<Phase, string> = { map: 'Startet', clean: 'Reinigen', return: 'Zur Station', empty: 'Absaugen', charge: 'Lädt', done: 'Bereit' }

function RoboSimView({ floor, title, onClose, compute, onLive }: Omit<RoboMapProps, 'live'> & { onLive: () => void }) {
  const [sim, setSim] = useState<RoboSim | null>(null)
  const [plan, setPlan] = useState<CleanPlan>(() => loadPlan(floor))
  const planRef = useRef(plan)
  planRef.current = plan
  const [err, setErr] = useState('')
  const [boot, setBoot] = useState(true)
  const [busy, setBusy] = useState('')
  const live = useMemo(() => newLive(), [])
  const run = useCallback((f: Floor, t: string, p: CleanPlan) => (compute
    ? compute(f, t, p)
    : new Promise<RoboSim>((res, rej) => setTimeout(() => { try { res(buildRoboSim(f, t, p)) } catch (e) { rej(e) } }, 40))), [compute])
  useEffect(() => {
    useRobo.setState({ t: 0, s: 0, phase: 'map', room: -1, playing: true, speed: 1, view: 'orbit', director: true, layers: { ...DEFAULT_LAYERS }, focus: null })
    let alive = true
    const t0 = performance.now()
    run(floor, title, planRef.current).then((s) => {
      if (!alive) return
      setTimeout(() => {
        if (!alive) return
        const at = Number(new URLSearchParams(location.search).get('at'))
        if (at > 0) { live.skipTo = Math.min(at, s.T.mapEnd); live.t = Math.min(at, s.T.chargeEnd); live.display = 4 }
        setSim(s); setTimeout(() => alive && setBoot(false), 700)
      }, Math.max(0, 1600 - (performance.now() - t0)))
    }).catch((e: unknown) => alive && setErr((e as Error)?.message || String(e)))
    return () => { alive = false }
  }, [floor, title, run, live])
  /** Plan übernehmen und die Fahrt von vorn starten */
  const start = useCallback((p: CleanPlan) => {
    const np = normPlan(p)
    setPlan(np); savePlan(floor, np); setBusy('Plane die Fahrt')
    run(floor, title, np).then((s) => {
      live.t = 0; live.reset++
      setSim(s); setBusy('')
      useRobo.getState().set({ playing: true, focus: null, director: true })
    }).catch((e: unknown) => { setBusy(''); setErr((e as Error)?.message || String(e)) })
  }, [floor, title, run, live])
  /** Mitten in der Fahrt: „Zur Station gehen“ oder „Raum auslassen“ — rechnet ab jetzt neu */
  const act = useCallback((action: 'home' | 'skip') => {
    if (!sim) return
    try {
      const s = buildRoboSim(floor, title, sim.plan ?? planRef.current, { prev: sim, t: live.t, action })
      setSim(s); useRobo.getState().set({ playing: true })
    } catch (e) { console.warn('[robomap]', e) }
  }, [sim, floor, title, live])
  const forecast = useCallback((p: CleanPlan): Promise<Fc> => run(floor, title, p).then((s) => {
    const end = sampleSim(s, s.T.cleanEnd, newState())
    return { min: (s.T.cleanEnd - s.T.cleanStart - (s.T.breaks ?? []).reduce((a, b) => a + (b.resume - b.dock), 0)) / 60, water: s.water?.used ?? 0, bat: end.battery, breaks: s.T.breaks?.length ?? 0, area: end.area || s.cleanArea }
  }), [run, floor, title])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA') return
      const h = useRobo.getState()
      if (e.key === ' ') { e.preventDefault(); h.set({ playing: !h.playing }) }
      else if (e.key === '1') h.set({ view: 'orbit', director: true })
      else if (e.key === '2') h.set({ view: 'top' })
      else if (e.key === '3') h.set({ view: 'follow' })
      else if (e.key === 'Escape' && onClose) onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <div className="rm-root">
      {sim && (
        <Canvas className="rm-canvas" dpr={[1, 1.75]} camera={{ fov: 34, near: 0.05, far: 400, position: [0, 24, 20] }}
          gl={{ antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => { gl.toneMapping = THREE.NoToneMapping }}>
          <RoboScene sim={sim} live={live} />
        </Canvas>
      )}
      {sim && <Hud sim={sim} live={live} title={title} onClose={onClose} onLive={onLive} plan={plan} setPlan={setPlan} start={start} act={act} forecast={forecast} />}
      {busy && <div className="rm-busy" role="status"><i />{busy} …</div>}
      {boot && <Boot ready={!!sim} err={err} title={title} onClose={onClose} />}
    </div>
  )
}

/* ── Startbild ── */
function Boot({ ready, err, title, onClose }: { ready: boolean; err: string; title: string; onClose?: () => void }) {
  const lines = ['Grundriss einlesen', 'Belegungsraster 4 cm', 'Abstandsfeld & Türen', 'Reinigungsplan je Raum', 'Bahnen & Wasser planen', 'LiDAR kalibrieren']
  const [n, setN] = useState(0)
  useEffect(() => { const i = setInterval(() => setN((v) => Math.min(lines.length, v + 1)), 240); return () => clearInterval(i) }, [lines.length])
  return (
    <div className={'rm-boot' + (ready ? ' out' : '')}>
      <div className="rm-boot-ring"><i /><i /><i /><b>Ω</b></div>
      <h1>OMEGA <span>Robo</span></h1>
      <p className="rm-boot-sub">{title} · Saugroboter-Karte</p>
      <ul>{lines.map((l, i) => <li key={l} className={i < n ? 'on' : ''}><i />{l}</li>)}</ul>
      {err ? <p className="rm-boot-err">{err}</p> : <div className="rm-boot-bar"><i style={{ width: `${ready ? 100 : (n / lines.length) * 88}%` }} /></div>}
      {onClose && <button className="rm-x rm-boot-x" aria-label="Schließen" title="Schließen (Esc)" onClick={onClose}><X size={18} /></button>}
    </div>
  )
}

/* ══════════════════════════════════════════════════════════════════════
   Anzeige
   ══════════════════════════════════════════════════════════════════════ */
interface HudProps {
  sim: RoboSim; live: Live; title: string; onClose?: () => void; onLive: () => void
  plan: CleanPlan; setPlan: (p: CleanPlan) => void; start: (p: CleanPlan) => void; act: (a: 'home' | 'skip') => void; forecast: (p: CleanPlan) => Promise<Fc>
}
function Hud({ sim, live, title, onClose, onLive, plan, setPlan, start, act, forecast }: HudProps) {
  const h = useRobo()
  const T = sim.T
  const legacy = !sim.ka
  const cleanedPoly = sim.rooms.reduce((a, r) => a + r.area * roomProgress(r, h.s), 0)
  const cleaned = legacy ? cleanedPoly : h.area
  const total = legacy ? sim.cleanArea : sim.floorArea ?? sim.cleanArea
  const pct = total > 0 ? Math.min(1, cleaned / total) : 0
  const room = h.room >= 0 ? sim.rooms[h.room] : null
  const curRoom = h.phase === 'clean' ? sim.rooms.find((r) => r.order > 0 && h.s >= r.sStart && h.s < r.sEnd) ?? room : room
  const roomPct = curRoom ? roomProgress(curRoom, h.s) : 0
  const breakNow = (T.breaks ?? []).find((b) => h.t >= b.a && h.t < b.b)
  const status = h.phase === 'map' ? (sim.known ? 'Verlässt die Station · positioniert' : `Kartiert${room ? ' · ' + room.name : ''}`)
    : h.phase === 'clean' ? (breakNow ? 'Fährt zurück an die Stelle' : `Reinigt ${curRoom?.name ?? ''} · ${Math.round(roomPct * 100)} %`)
    : h.phase === 'return' ? (breakNow ? 'Akku leer – fährt zum Laden' : 'Fährt zur Station')
    : h.phase === 'empty' ? 'Absaugstation leert den Behälter'
    : h.phase === 'charge' ? `Lädt${breakNow ? ' zwischendurch' : ''} · ${Math.round(h.battery)} %` : 'Bereit'
  const restart = () => { live.t = 0; live.reset++; useRobo.getState().set({ playing: true, focus: null, director: true, view: useRobo.getState().view }) }
  const skip = () => { if (live.t < T.mapEnd) { live.skipTo = T.mapEnd; live.t = T.mapEnd } }
  const [summary, setSummary] = useState(true)
  const [ki, setKi] = useState(false)
  const finished = h.phase === 'charge' && !breakNow || h.phase === 'done' || h.phase === 'empty'
  useEffect(() => { if (!finished) setSummary(true) }, [finished])
  const breakSec = (T.breaks ?? []).reduce((a, b) => a + Math.max(0, Math.min(h.t, b.resume) - b.dock), 0)
  const runSec = Math.max(0, Math.min(h.t, T.cleanEnd) - breakSec)
  const canAct = h.phase === 'clean' && !breakNow && h.t < T.cleanEnd - 2
  const PHl = { ...PH, map: sim.known ? 'Positionierung' : 'Kartierung' }
  const fanI = Math.max(0, h.fan - 1), fanName = h.fan ? FAN_DE[FANS[fanI]] : ''
  const mopName = h.phase !== 'clean' ? 'aus' : h.mop ? `${WATER_DE[WATERS[h.mop]]}${curRoom?.set?.yMop ? ' · Y' : ''}` : h.carpet && curRoom?.set && curRoom.set.water !== 'closed' ? 'pausiert' : 'trocken'
  const endBat = useMemo(() => sampleSim(sim, T.cleanEnd, newState()).battery, [sim, T.cleanEnd])
  return (
    <>
      <header className="rm-top">
        <div className="rm-brand">
          <AccountLink className="rm-account" />
          <span className="rm-mark"><b>Ω</b></span>
          <span><strong>OMEGA <em>Robo</em></strong><small>{title} · {de1(sim.totalArea)} m²</small></span>
        </div>
        <Steps sim={sim} t={h.t} phase={h.phase} />
        <div className="rm-top-r">
          <span className={'rm-status ' + h.phase}><i />{status}</span>
          <button className="rm-kibtn" onClick={() => setKi(true)} title="KI-Modus: Reinigungsplan aus einem Auftrag"><Sparkles size={14} />KI</button>
          <button className="rm-golive" onClick={onLive} title="Philips-Saugroboter verbinden"><i />Live</button>
          {onClose && <button className="rm-x" aria-label="Karte schließen" title="Schließen (Esc)" onClick={onClose}><X size={18} /></button>}
        </div>
      </header>

      <aside className="rm-col rm-left">
        <PlanPanel sim={sim} h={h} live={live} plan={plan} setPlan={setPlan} start={start} forecast={forecast} onKi={() => setKi(true)} />
        <RadarCard live={live} phase={h.phase} />
      </aside>

      <aside className="rm-col rm-right">
        <section className="rm-panel rm-cover">
          <Ring pct={pct} />
          <div>
            <h3><span>Gereinigt</span></h3>
            <p className="rm-big">{de1(cleaned)}<small> / {de1(total)} m²</small></p>
            <p className="rm-sub">{sim.stats.lanes} Bahnen · {sim.stats.edges} Randfahrten · {de0(sim.pathLen)} m Weg</p>
          </div>
        </section>
        <section className="rm-panel rm-tiles">
          <Tile icon={finished || h.phase === 'empty' || h.phase === 'charge' ? <BatteryCharging size={15} /> : <Battery size={15} />} label="Akku" value={`${Math.round(h.battery)} %`} bar={h.battery / 100} tone={h.battery < 25 ? 'warn' : 'ok'} />
          <Tile icon={<Timer size={15} />} label="Zeit" value={rest(runSec)} sub={runSec >= 3600 ? 'h' : 'min'} />
          <Tile icon={<Hourglass size={15} />} label="Rest" value={h.t < T.cleanEnd ? rest(T.cleanEnd - h.t) : '—'} sub={h.t < T.cleanEnd ? (T.cleanEnd - h.t >= 3600 ? 'h' : 'min') : ''} />
          <Tile icon={<FanIcon size={15} />} label="Saugen" value={h.pa ? (h.carpet && h.pa >= FAN_PA.max && fanName !== 'Max' ? 'Boost' : fanName || '—') : 'aus'} sub={h.pa ? `${de0(h.pa)} Pa` : ''} badge={h.carpet && h.phase === 'clean' && h.pa ? 'Teppich' : undefined} />
          <Tile icon={<Droplets size={15} />} label="Wasser" value={`${Math.round(h.water)}`} sub="ml" bar={h.water / TANK_ML} tone={h.water < TANK_ML * 0.15 ? 'warn' : 'ok'} />
          <Tile icon={<Waves size={15} />} label="Mopp" value={mopName} badge={h.mop && h.phase === 'clean' ? 'vibriert' : undefined} />
        </section>
        <Spark pa={h.pa} t={h.t} />
        <Events sim={sim} t={h.t} />
      </aside>

      <MobileStrip pct={pct} battery={h.battery} t={runSec} status={status} phase={h.phase} area={cleaned} />

      <div className="rm-pbar" aria-label="Status">
        <b className={h.phase}>{breakNow && h.phase !== 'clean' ? 'Zwischenladen' : PHS[h.phase]}</b><i />
        <span>{de0(cleaned)} m²</span><i />
        <span>{Math.floor(runSec / 60)} min</span><i />
        <span>{h.battery < 25 ? <Battery size={14} /> : <BatteryCharging size={14} />}{Math.round(h.battery)} %</span>
        {h.water < TANK_ML && <><i /><span><Droplets size={13} />{Math.round(h.water)} ml</span></>}
      </div>

      <nav className="rm-dock" aria-label="Steuerung">
        <div className="rm-seg rm-ctl">
          <button onClick={() => act('home')} disabled={!canAct} title="Zur Station gehen (beendet die Reinigung)"><House size={16} /><span>Zur Station</span></button>
          <button className="rm-play" onClick={() => h.set({ playing: !h.playing })} aria-label={h.playing ? 'Pause' : 'Weiter'} title="Pause/Weiter (Leertaste)">{h.playing ? <Pause size={18} /> : <Play size={18} />}</button>
          <button onClick={() => act('skip')} disabled={!canAct} title="Raum auslassen (weiter mit dem nächsten)"><SkipForward size={16} /><span>Raum auslassen</span></button>
          <button onClick={restart} title="Von vorn" aria-label="Von vorn"><RotateCcw size={16} /></button>
          {h.phase === 'map' && !sim.known && <button onClick={skip} title="Kartierung überspringen" aria-label="Kartierung überspringen"><SkipForward size={17} /></button>}
        </div>
        <div className="rm-seg rm-speed" role="group" aria-label="Tempo (1× = Echtzeit)">
          {[1, 2, 5, 10, 30, 60].map((v) => <button key={v} aria-pressed={h.speed === v} onClick={() => h.set({ speed: v })} title={v === 1 ? 'Echtzeit – so schnell wie der echte Roboter' : `${v}× Zeitraffer`}>{v}×</button>)}
        </div>
        <div className="rm-seg" role="group" aria-label="Ansicht">
          {([['orbit', '3D', Box], ['top', 'Draufsicht', MapIcon], ['follow', 'Folgen', Crosshair]] as Array<[View, string, typeof Box]>).map(([v, l, I]) => (
            <button key={v} aria-pressed={h.view === v} onClick={() => h.set({ view: v, director: v === 'orbit' ? true : h.director })} title={l}><I size={16} /><span>{l}</span></button>
          ))}
          <button aria-pressed={h.view === 'orbit' && h.director} onClick={() => h.set({ view: 'orbit', director: !(h.view === 'orbit' && h.director) })} title="Automatische Kamera"><Clapperboard size={16} /><span>Regie</span></button>
        </div>
        <div className="rm-seg rm-layers" role="group" aria-label="Ebenen">
          {([['path', 'Weg', Route], ['wet', 'Nässe', Droplets], ['lidar', 'LiDAR', RadarIcon], ['dust', 'Staub', Sparkles], ['heat', 'Schmutzkarte', Flame], ['furniture', 'Möbel', Sofa], ['labels', 'Namen', Tag]] as Array<[keyof LayerSet, string, typeof Box]>).map(([k, l, I]) => (
            <button key={k} aria-pressed={h.layers[k]} onClick={() => h.toggle(k)} title={l}><I size={16} /><span>{l}</span></button>
          ))}
        </div>
      </nav>

      <div className="rm-hint"><b>{h.speed === 1 ? 'Echtzeit' : `×${h.speed} Zeitraffer`}</b>{PHl[h.phase]}<span>Ziehen dreht · Scrollen zoomt · Leertaste pausiert</span></div>

      {ki && <KiPanel sim={sim} plan={plan} forecast={forecast} onClose={() => setKi(false)} onApply={(p, go) => { setKi(false); if (go) start(p); else setPlan(p) }} />}

      {finished && summary && (
        <section className="rm-panel rm-summary" role="dialog" aria-label="Reinigungsbericht">
          <button className="rm-x small" aria-label="Bericht schließen" onClick={() => setSummary(false)}><X size={15} /></button>
          <span className="rm-ok"><CircleCheck size={22} /></span>
          <h2>{sim.events.some((e) => e.title === 'Zur Station gerufen') ? 'Reinigung beendet' : 'Reinigung abgeschlossen'}</h2>
          <p>{sim.title} · {sim.stats.rooms} Räume · {sim.plan ? `${sim.plan.custom ? 'Benutzerdefiniert' : 'Autom. Reinigung'} · ${WORK_DE[sim.plan.work]}` : ''}{sim.plan?.label ? ' · ' + sim.plan.label : ''}</p>
          <dl>
            <div><dt>Fläche</dt><dd>{de1(legacy ? sim.cleanArea : sim.ka![sim.n - 1])} m²</dd></div>
            <div><dt>Dauer</dt><dd>{Math.round((T.cleanEnd - T.cleanStart - (T.breaks ?? []).reduce((a, b) => a + b.resume - b.dock, 0)) / 60)} min</dd></div>
            <div><dt>Wasser</dt><dd>{Math.round(sim.water?.used ?? 0)} ml</dd></div>
            <div><dt>Akku</dt><dd>{Math.round(endBat)} %</dd></div>
            <div><dt>Weg</dt><dd>{de0(sim.pathLen)} m</dd></div>
          </dl>
          <div className="rm-row">
            <button className="rm-btn" onClick={restart}><RotateCcw size={15} />Nochmal</button>
            <button className="rm-btn alt" onClick={() => { h.set({ view: 'top', layers: { ...h.layers, wet: true } }); setSummary(false) }}><Droplets size={15} />Nässe</button>
            <button className="rm-btn alt" onClick={() => { h.set({ view: 'top', layers: { ...h.layers, heat: true } }); setSummary(false) }}><Flame size={15} />Schmutzkarte</button>
          </div>
        </section>
      )}
    </>
  )
}

/* ══════════════════════════════════════════════════════════════════════
   Reinigungsplan: Autom. Reinigung / Benutzerdefiniert — wie in der Philips-App
   ══════════════════════════════════════════════════════════════════════ */
const WORK_ICON: Record<Work, ReactNode> = {
  both: <><FanIcon size={13} /><Droplets size={13} /></>, sweep: <FanIcon size={14} />, mop: <Droplets size={14} />, sweep_then_mop: <><FanIcon size={13} /><ArrowRight size={11} /><Droplets size={13} /></>,
}
function SetChips({ set, skip }: { set: { fan: Fan; water: Water; passes: number; yMop: boolean }; skip?: boolean }) {
  if (skip) return <span className="rm-chips off"><Ban size={12} />aus</span>
  return (
    <span className="rm-chips" title={`Saugen ${FAN_DE[set.fan]} · Wasser ${WATER_DE[set.water]} · ${set.passes}×${set.yMop ? ' · Y-Wischen' : ''}`}>
      <s className={'f f' + FANS.indexOf(set.fan)}><FanIcon size={11} /></s>
      <s className={'w w' + WATERS.indexOf(set.water)}><Droplets size={11} /></s>
      {set.yMop && <s className="y">Y</s>}
      <b>×{set.passes}</b>
    </span>
  )
}
function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div className="rm-pseg"><small>{label}</small>
      <div role="group" aria-label={label}>{options.map(([v, l]) => <button key={String(v)} aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}</div>
    </div>
  )
}

function PlanPanel({ sim, h, live, plan, setPlan, start, forecast, onKi }: { sim: RoboSim; h: ReturnType<typeof useRobo.getState>; live: Live; plan: CleanPlan; setPlan: (p: CleanPlan) => void; start: (p: CleanPlan) => void; forecast: (p: CleanPlan) => Promise<Fc>; onKi: () => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const dirty = !!sim.plan && !samePlan(plan, sim.plan)
  const [fc, setFc] = useState<Fc | null>(null)
  useEffect(() => {
    setFc(null)
    if (!dirty) return
    let alive = true
    const id = setTimeout(() => { forecast(plan).then((f) => { if (alive) setFc(f) }).catch(() => {}) }, 420)
    return () => { alive = false; clearTimeout(id) }
  }, [plan, dirty, forecast])
  const upd = (fn: (p: CleanPlan) => void) => { const p: CleanPlan = JSON.parse(JSON.stringify(plan)); fn(p); p.label = undefined; setPlan(normPlan(p)) }
  const setRoom = (id: string, r: RoomRule) => upd((p) => { p.custom = true; p.rooms[id] = { ...p.rooms[id], ...r } })
  // Anzeige-Reihenfolge: geplante Reihenfolge, sonst wie gefahren
  const listed = sim.rooms.slice().sort((a, b) => {
    const oi = (r: MapRoom) => { const i = plan.order.indexOf(r.id); return plan.custom && i >= 0 && (dirty || !r.order) ? i : (r.order || 50) + (plan.custom && i >= 0 ? 0 : 0) }
    return oi(a) - oi(b)
  })
  const move = (id: string, d: number) => upd((p) => {
    const ids = listed.map((r) => r.id)
    const i = ids.indexOf(id), j = i + d
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    p.order = ids; p.custom = true
  })
  const g = plan.global
  const totalMin = Math.round((sim.T.cleanEnd - sim.T.cleanStart - (sim.T.breaks ?? []).reduce((a, b) => a + b.resume - b.dock, 0)) / 60)
  return (
    <section className="rm-panel rm-rooms rm-plan">
      <h3><span>Reinigung</span><button className="rm-kimini" onClick={onKi} title="KI-Modus"><Sparkles size={12} />KI-Modus</button></h3>
      <div className="rm-mode" role="group" aria-label="Modus">
        <button aria-pressed={!plan.custom} onClick={() => upd((p) => { p.custom = false })}>Autom. Reinigung</button>
        <button aria-pressed={plan.custom} onClick={() => upd((p) => { p.custom = true })}>Benutzerdefiniert</button>
      </div>
      <div className="rm-work" role="group" aria-label="Reinigungsmodus">
        {WORKS.map((w) => <button key={w} aria-pressed={plan.work === w} onClick={() => upd((p) => { p.work = w })} title={WORK_DE[w]}>{WORK_ICON[w]}</button>)}
        <small>{WORK_DE[plan.work]}</small>
      </div>
      {!plan.custom && (
        <div className="rm-redit glob">
          <Seg label="Saugkraft" value={g.fan} options={FANS.map((f) => [f, FAN_DE[f]] as [Fan, string])} onChange={(v) => upd((p) => { p.global.fan = v })} />
          <Seg label="Wasser" value={g.water} options={WATERS.map((w) => [w, WATER_DE[w]] as [Water, string])} onChange={(v) => upd((p) => { p.global.water = v })} />
          <div className="rm-redit-row">
            <Seg label="Durchgänge" value={g.passes} options={[[1, '1×'], [2, '2×'], [3, '3×']]} onChange={(v) => upd((p) => { p.global.passes = v })} />
            <button className="rm-tgl" aria-pressed={g.yMop} onClick={() => upd((p) => { p.global.yMop = !p.global.yMop })} title="Y-Wischmuster: schräg vor und zurück, wischt gründlicher, dauert länger">Y-Wischen</button>
          </div>
        </div>
      )}
      <ol>
        {listed.map((r, li) => {
          const eff = roomSetOf(plan, r.id)
          const p = roomProgress(r, h.s)
          const st = r.skipped ? 'skip' : p >= 0.999 ? 'done' : h.phase === 'clean' && h.s >= r.sStart && h.s < r.sEnd ? 'now' : 'wait'
          const isOpen = open === r.id && plan.custom
          const info = r.skipped ? r.skipped : `${de1(r.area)} m²${r.order && r.dur ? ` · ${Math.max(1, Math.round(r.dur / 60))} min` : ''}${r.water ? ` · ${Math.round(r.water)} ml` : ''}${r.carpet ? ' · Teppich' : ''}`
          return (
            <li key={r.id} className={st + (isOpen ? ' open' : '')} style={{ ['--c' as string]: r.color, ['--p' as string]: p } as CSSProperties}>
              <button onClick={() => { if (plan.custom) setOpen(isOpen ? null : r.id); useRobo.getState().set({ focus: r.idx, focusAt: live.display, view: 'orbit', director: true }) }} title={plan.custom ? `${r.name}: Einstellungen` : `${r.name} ansehen`}>
                <i>{dirty && plan.custom ? li + 1 : r.order || '–'}</i>
                <span><b>{r.name}</b><small>{info}</small></span>
                <SetChips set={eff} skip={eff.skip} />
                <em>{st === 'done' ? <CircleCheck size={15} /> : st === 'now' ? `${Math.round(p * 100)}%` : ''}</em>
              </button>
              <u />
              {isOpen && (
                <div className="rm-redit">
                  <Seg label="Saugkraft" value={eff.fan} options={FANS.map((f) => [f, FAN_DE[f]] as [Fan, string])} onChange={(v) => setRoom(r.id, { fan: v })} />
                  <Seg label="Wasser" value={eff.water} options={WATERS.map((w) => [w, WATER_DE[w]] as [Water, string])} onChange={(v) => setRoom(r.id, { water: v })} />
                  <div className="rm-redit-row">
                    <Seg label="Durchgänge" value={eff.passes} options={[[1, '1×'], [2, '2×'], [3, '3×']]} onChange={(v) => setRoom(r.id, { passes: v })} />
                    <button className="rm-tgl" aria-pressed={eff.yMop} onClick={() => setRoom(r.id, { yMop: !eff.yMop })} title="Y-Wischmuster">Y</button>
                  </div>
                  <div className="rm-redit-row tools">
                    <button onClick={() => move(r.id, -1)} disabled={li === 0} title="Früher reinigen"><ArrowUp size={13} /></button>
                    <button onClick={() => move(r.id, 1)} disabled={li === listed.length - 1} title="Später reinigen"><ArrowDown size={13} /></button>
                    <button className="rm-tgl" aria-pressed={eff.skip} onClick={() => setRoom(r.id, { skip: !eff.skip })}><Ban size={12} />{eff.skip ? 'Ausgelassen' : 'Auslassen'}</button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ol>
      <footer className="rm-planfoot">
        <small>{dirty
          ? fc ? <>Neu: ≈ {Math.round(fc.min)} min · {Math.round(fc.water)} ml · Akku {Math.round(fc.bat)} %{fc.breaks ? ` · ${fc.breaks}× zwischenladen` : ''}</> : 'Rechne die Fahrt …'
          : <>{sim.plan?.label ? sim.plan.label + ' · ' : ''}≈ {totalMin} min · {Math.round(sim.water?.used ?? 0)} ml{(sim.T.breaks?.length ?? 0) ? ` · ${sim.T.breaks!.length}× laden` : ''}</>}</small>
        <button className={'rm-btn' + (dirty ? ' hot' : ' alt')} onClick={() => start(plan)}><Play size={14} />{dirty ? 'Mit Plan starten' : 'Neu starten'}</button>
      </footer>
    </section>
  )
}

/* ══════════════════════════════════════════════════════════════════════
   KI-Modus: Auftrag in Alltagssprache → Plan je Raum (lokal)
   ══════════════════════════════════════════════════════════════════════ */
export function KiPanel({ sim, plan, forecast, onClose, onApply }: { sim: RoboSim; plan: CleanPlan; forecast: (p: CleanPlan) => Promise<Fc>; onClose: () => void; onApply: (p: CleanPlan, go: boolean) => void }) {
  const [text, setText] = useState('')
  const [res, setRes] = useState<KiResult | null>(null)
  const [fc, setFc] = useState<Fc | null>(null)
  const [think, setThink] = useState(false)
  const rooms = useMemo(() => sim.rooms.map((r) => ({ id: r.id, name: r.name, area: r.area, carpet: r.carpet })), [sim])
  const make = (t: string) => {
    setThink(true); setFc(null)
    setTimeout(() => {
      const r = kiPlan(t, rooms, plan)
      setRes(r); setThink(false)
      forecast(r.plan).then(setFc).catch(() => {})
    }, 380)
  }
  const ordered = res ? (res.plan.order.length ? res.plan.order.map((id) => rooms.find((r) => r.id === id)!).filter(Boolean) : rooms) : []
  return (
    <section className="rm-panel rm-ki" role="dialog" aria-label="KI-Modus">
      <button className="rm-x small" aria-label="Schließen" onClick={onClose}><X size={15} /></button>
      <header><span className="rm-ki-orb"><Sparkles size={16} /></span><div><h2>KI-Modus</h2><small>Benutzerdefinierter Plan aus deinem Auftrag · rechnet lokal</small></div></header>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} autoFocus
        placeholder={'Was soll Staubi machen? z. B. „Nach dem Kochen Küche gründlich wischen, Schlafzimmer leise, Bad zuletzt“'}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) make(text) }} />
      <div className="rm-ki-chips">{KI_PRESETS.map((p) => <button key={p.id} onClick={() => { setText(p.prompt); make(p.prompt) }}>{p.label}</button>)}</div>
      <button className="rm-btn hot rm-ki-go" onClick={() => make(text)} disabled={think}><Sparkles size={15} />{think ? 'Denkt nach …' : text.trim() ? 'Plan erstellen' : 'KI-Vorschlag'}</button>
      {res && !think && (
        <div className="rm-ki-res">
          <ul className="rm-ki-sum">{res.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>
          <ol className="rm-ki-rooms">
            {ordered.map((r, i) => {
              const s = roomSetOf(res.plan, r.id)
              const c = sim.rooms.find((x) => x.id === r.id)?.color
              return (
                <li key={r.id} style={{ ['--c' as string]: c, animationDelay: `${i * 70}ms` } as CSSProperties} className={s.skip ? 'skip' : ''}>
                  <i>{s.skip ? '–' : i + 1 - ordered.slice(0, i).filter((q) => roomSetOf(res.plan, q.id).skip).length}</i>
                  <span><b>{r.name}</b><small>{(res.notes[r.id] ?? []).slice(-2).join(' · ')}</small></span>
                  <SetChips set={s} skip={s.skip} />
                </li>
              )
            })}
          </ol>
          <p className="rm-ki-fc">{fc ? <>≈ <b>{Math.round(fc.min)} min</b> · <b>{Math.round(fc.water)} ml</b> Wasser · Akku am Ende <b>{Math.round(fc.bat)} %</b>{fc.breaks ? <> · <b>{fc.breaks}×</b> zwischenladen</> : null}</> : 'Rechne die Fahrt …'}</p>
          <div className="rm-row">
            <button className="rm-btn hot" onClick={() => onApply(res.plan, true)}><Play size={15} />Übernehmen &amp; starten</button>
            <button className="rm-btn alt" onClick={() => onApply(res.plan, false)}>Nur übernehmen</button>
          </div>
        </div>
      )}
    </section>
  )
}


function Steps({ sim, t, phase }: { sim: RoboSim; t: number; phase: Phase }) {
  const T = sim.T
  const parts: Array<[string, number, number, boolean]> = [
    [sim.known ? 'Start' : 'Kartierung', 0, T.mapEnd, phase === 'map'],
    ['Reinigung', T.mapEnd, T.cleanEnd, phase === 'clean'],
    ['Rückkehr', T.cleanEnd, T.returnEnd, phase === 'return'],
    ['Station', T.returnEnd, T.chargeEnd, phase === 'empty' || phase === 'charge' || phase === 'done'],
  ]
  return (
    <ol className="rm-steps">
      {parts.map(([l, a, b, on]) => {
        const p = Math.min(1, Math.max(0, (t - a) / Math.max(1e-6, b - a)))
        return <li key={l} className={(on ? 'on ' : '') + (p >= 1 ? 'done' : '')} style={{ ['--p' as string]: p } as CSSProperties}><span>{l}</span><i /></li>
      })}
    </ol>
  )
}

function Ring({ pct }: { pct: number }) {
  const R = 44, C = 2 * Math.PI * R
  return (
    <div className="rm-ring">
      <svg viewBox="0 0 110 110" aria-hidden="true">
        <defs><linearGradient id="rmg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6ff3ff" /><stop offset="0.55" stopColor="#7aa8ff" /><stop offset="1" stopColor="#b387ff" /></linearGradient></defs>
        <circle cx="55" cy="55" r={R} className="bg" />
        {Array.from({ length: 60 }, (_, i) => <line key={i} x1="55" y1="4" x2="55" y2={i % 5 ? 7 : 9} transform={`rotate(${i * 6} 55 55)`} className="tick" />)}
        <circle cx="55" cy="55" r={R} className="fg" style={{ strokeDasharray: `${C * pct} ${C}` }} transform="rotate(-90 55 55)" />
      </svg>
      <b>{Math.round(pct * 100)}<small>%</small></b>
    </div>
  )
}

function Tile({ icon, label, value, sub, bar, tone, badge }: { icon: ReactNode; label: string; value: string; sub?: string; bar?: number; tone?: 'ok' | 'warn'; badge?: string }) {
  return (
    <div className={'rm-tile ' + (tone ?? '')}>
      <small>{icon}{label}</small>
      <b>{value}{sub && <em>{sub}</em>}</b>
      {bar !== undefined && <u><i style={{ width: `${Math.max(0, Math.min(1, bar)) * 100}%` }} /></u>}
      {badge && <span className="rm-badge">{badge}</span>}
    </div>
  )
}

/** Saugkraft-Verlauf der letzten Sekunden. */
function Spark({ pa, t }: { pa: number; t: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const hist = useRef<number[]>([])
  const last = useRef(-1)
  useEffect(() => {
    if (t < last.current) hist.current = []
    last.current = t
    hist.current.push(pa)
    if (hist.current.length > 150) hist.current.shift()
    const c = ref.current; if (!c) return
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = c.clientWidth, hgt = c.clientHeight
    if (c.width !== w * dpr) { c.width = w * dpr; c.height = hgt * dpr }
    const g = c.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hgt)
    const a = hist.current, n = 150
    g.strokeStyle = 'rgba(140,190,255,.10)'; g.lineWidth = 1
    for (const y of [0.25, 0.5, 0.75]) { g.beginPath(); g.moveTo(0, hgt * y); g.lineTo(w, hgt * y); g.stroke() }
    const X = (i: number) => (i + n - a.length) * (w / (n - 1)), Y = (v: number) => hgt - 4 - (v / 9000) * (hgt - 10)
    const grad = g.createLinearGradient(0, 0, 0, hgt); grad.addColorStop(0, 'rgba(111,243,255,.35)'); grad.addColorStop(1, 'rgba(111,243,255,0)')
    g.beginPath(); a.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)))); g.lineTo(X(a.length - 1), hgt); g.lineTo(X(0), hgt); g.closePath(); g.fillStyle = grad; g.fill()
    g.beginPath(); a.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)))); g.strokeStyle = '#6ff3ff'; g.lineWidth = 1.6; g.shadowColor = '#6ff3ff'; g.shadowBlur = 8; g.stroke(); g.shadowBlur = 0
    if (a.length) { g.fillStyle = '#fff'; g.beginPath(); g.arc(X(a.length - 1), Y(a[a.length - 1]), 2.6, 0, Math.PI * 2); g.fill() }
  }, [pa, t])
  return (
    <section className="rm-panel rm-spark">
      <h3><span>Saugkraft</span><small>{pa ? `${de0(pa)} Pa` : 'aus'} · Verlauf</small></h3>
      <canvas ref={ref} />
    </section>
  )
}

const EV_ICON: Partial<Record<MapEvent['kind'], typeof Box>> = {
  start: ScanLine, room: Layers, map: MapIcon, clean: Wind, carpet: Waves, obstacle: TriangleAlert, nogo: Ban, roomdone: CircleCheck,
  done: CircleCheck, return: House, dock: BatteryCharging, empty: Wind, charge: BatteryCharging, water: Droplets, lowbat: Battery, undock: House, skip: SkipForward,
}
function Events({ sim, t }: { sim: RoboSim; t: number }) {
  const list = sim.events.filter((e) => e.t <= t).slice(-7).reverse()
  return (
    <section className="rm-panel rm-events">
      <h3><span>Protokoll</span><small>{sim.events.filter((e) => e.t <= t).length} Ereignisse</small></h3>
      <ul>
        {list.map((e, i) => {
          const I = EV_ICON[e.kind] ?? ScanLine
          return (
            <li key={`${e.t}-${e.title}`} className={e.kind + (i === 0 ? ' new' : '')} style={e.room !== undefined && sim.rooms[e.room] ? ({ ['--c' as string]: sim.rooms[e.room].color } as CSSProperties) : undefined}>
              <i><I size={13} /></i>
              <span><b>{e.title}</b>{e.detail && <small>{e.detail}</small>}</span>
              <time>{mmss(e.t)}</time>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** LiDAR-Radar: die letzte Umdrehung, Fahrtrichtung oben. */
export function RadarCard({ live, phase }: { live: Live; phase: Phase }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const c = ref.current; if (!c) return
      const dpr = Math.min(2, window.devicePixelRatio || 1), w = c.clientWidth, hgt = c.clientHeight
      if (!w || !hgt) return
      if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(hgt * dpr) }
      const g = c.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hgt)
      const cx = w / 2, cy = hgt / 2, R = Math.min(w, hgt) / 2 - 6, scale = R / 5
      g.strokeStyle = 'rgba(111,243,255,.14)'; g.lineWidth = 1
      for (const m of [1, 2.5, 5]) { g.beginPath(); g.arc(cx, cy, m * scale, 0, Math.PI * 2); g.stroke() }
      g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke()
      const sweep = live.lidarA - live.heading - Math.PI / 2
      const gr = g.createConicGradient ? g.createConicGradient(sweep - 1.1, cx, cy) : null
      if (gr) { gr.addColorStop(0, 'rgba(111,243,255,0)'); gr.addColorStop(0.175, 'rgba(111,243,255,.28)'); gr.addColorStop(0.176, 'rgba(111,243,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill() }
      const head = live.radarHead
      for (let q = 0; q < RADAR_N; q++) {
        const i = (head - 1 - q + RADAR_N) % RADAR_N
        const d = live.radar[i * 2 + 1]; if (d <= 0 || d > 5) continue
        const a = live.radar[i * 2] - Math.PI / 2
        const age = q / RADAR_N
        g.fillStyle = `rgba(${age < 0.08 ? '255,255,255' : '111,243,255'},${(1 - age) * 0.9})`
        g.fillRect(cx + Math.cos(a) * d * scale - 1, cy + Math.sin(a) * d * scale - 1, 2, 2)
      }
      g.fillStyle = '#eef6ff'; g.beginPath(); g.moveTo(cx, cy - 7); g.lineTo(cx + 5, cy + 5); g.lineTo(cx - 5, cy + 5); g.closePath(); g.fill()
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [live])
  return (
    <section className="rm-panel rm-radar">
      <h3><span>LiDAR</span><small>{phase === 'map' || phase === 'clean' || phase === 'return' ? '360° · 1,6 U/s · 5 m' : 'Ruhe'}</small></h3>
      <canvas ref={ref} />
    </section>
  )
}

function MobileStrip({ pct, battery, t, status, phase, area }: { pct: number; battery: number; t: number; status: string; phase: Phase; area?: number }) {
  return (
    <div className="rm-mobile">
      <span className={'rm-status ' + phase}><i />{status}</span>
      <div><b>{area !== undefined ? de0(area) + ' m²' : Math.round(pct * 100) + ' %'}</b><small>gereinigt</small></div>
      <div><b>{Math.round(battery)} %</b><small>Akku</small></div>
      <div><b>{mmss(t)}</b><small>min</small></div>
    </div>
  )
}
