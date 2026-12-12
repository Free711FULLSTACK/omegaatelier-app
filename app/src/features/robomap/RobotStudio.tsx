import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Battery, Map as MapIcon, Check, Clock3, Droplets, House, Layers, MapPin, Pause, Play, PlugZap, RotateCcw, SlidersHorizontal, Square, TriangleAlert, Wind, X } from 'lucide-react'
import type { Floor } from '@/types'
import type { CleaningStep } from '@/services/universalIntentRouter'
import { computeRoboSim } from './compute'
import { canTargetRooms, STATE_DE, type HrCaps, type HrState, type HrVectorMap } from './homerun'
import { newState, sampleSim, type RoboSim, type Work } from './model'
import { StudioMap, swatch } from './StudioMap'
import { devicePosition, previewPlan } from './studioGeometry'
import './robotStudio.css'

const decimal = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 })
const area = (m2: number) => decimal.format(m2) + ' m²'
const minutes = (s: number) => Math.floor(s/60) + ':' + String(Math.floor(s%60)).padStart(2, '0')
const message = (e: unknown) => e instanceof Error ? e.message : 'Die Karte konnte nicht geladen werden.'
const programs = [['sweep', 'Saugen', Wind], ['mop', 'Wischen', Droplets], ['both', 'Beides', Layers]] as const

interface Navigation {
  onClose?: () => void
  onDetails: () => void
  onSwitch?: () => void
}

function Shell({ title, source, live = false, onClose, onSwitch, onDetails, children }: Navigation & {
  title: string; source: string; live?: boolean; children: ReactNode
}) {
  return <main className="rs-studio" aria-label="Roboterkarte">
    <header className="rs-header">
      {onClose && <button className="rs-icon" onClick={onClose} aria-label="Karte schließen" title="Zurück"><ArrowLeft/></button>}
      <span className="rs-wordmark">Ω</span>
      <h1>Roboterkarte</h1>
      <span className="rs-badge" data-device={live}>{live ? 'Philips' : 'Simulation'}</span>
      <div className="rs-actions">
        <button onClick={onDetails} aria-label={live ? 'Gerätesteuerung' : 'Detailansicht'} title={live ? 'Gerätesteuerung' : 'Detailansicht mit Kamera und Reinigungsplan'}>
          <SlidersHorizontal/><span>{live ? 'Gerätesteuerung' : 'Detailansicht'}</span>
        </button>
        {onSwitch && <button className="rs-connect" onClick={onSwitch} aria-label={live ? 'Zur Simulation' : 'Philips verbinden'}>
          {live ? <House/> : <PlugZap/>}<span>{live ? 'Simulation' : 'Philips verbinden'}</span>
        </button>}
      </div>
    </header>
    <div className="rs-layout">
      <div className="rs-location"><MapPin/><strong>{title}</strong><span>{source}</span></div>
      {children}
    </div>
  </main>
}

function Stats({ battery, duration, floorArea }: { battery: number | null; duration: string; floorArea: string }) {
  return <div className="rs-stats">
    <div><small><Battery/>Akku</small><strong>{battery == null ? '—' : Math.round(battery) + ' %'}</strong></div>
    <div><small><Clock3/>Zeit</small><strong>{duration}</strong></div>
    <div><small><Layers/>Gereinigt</small><strong>{floorArea}</strong></div>
  </div>
}

function Rooms({ sim, selection, choose, clear, done = [] }: {
  sim: RoboSim; selection: string[]; choose?: (id: string) => void; clear: () => void; done?: string[]
}) {
  return <div className="rs-rooms">
    <div className="rs-subhead"><h3>{selection.length ? `${selection.length} von ${sim.rooms.length} Räumen` : 'Räume'}</h3>
      {selection.length > 0 && choose && <button onClick={clear}>Auswahl löschen</button>}
    </div>
    <div role="group" aria-label="Räume wählen">
      {sim.rooms.map(r => {
        const index = selection.indexOf(r.id), finished = done.includes(r.id)
        return <button key={r.id} aria-pressed={index >= 0} disabled={!choose} onClick={() => choose?.(r.id)}
          title={r.name + ' · ' + area(r.area)} data-done={finished || undefined}>
          <i style={{ background: index >= 0 ? undefined : swatch(r.idx) }}>{index >= 0 ? index + 1 : finished ? <Check aria-hidden/> : ''}</i>
          <span>{r.name}</span>{finished && <small className="rs-sr">, gereinigt</small>}</button>
      })}
    </div>
  </div>
}

function useSelection() {
  const [selection, select] = useState<string[]>([])
  const choose = useCallback((id: string) => select(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]), [])
  const clear = useCallback(() => select([]), [])
  return { selection, choose, clear }
}

export function DemoStudio({ floor, title, ...nav }: Navigation & { floor: Floor; title: string }) {
  const [sim, setSim] = useState<RoboSim | null>(null)
  const [error, setError] = useState('')
  const [work, setWork] = useState<Work>('both')
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(30)
  const [time, setTime] = useState(0)
  const [loading, setLoading] = useState(true)
  const { selection, choose, clear } = useSelection()
  const cancel = useRef<AbortController | null>(null)
  const duration = sim?.T.returnEnd ?? 0

  const calculate = useCallback(async (plan: ReturnType<typeof previewPlan>, start: boolean) => {
    cancel.current?.abort()
    const ac = new AbortController()
    cancel.current = ac
    setLoading(true); setError('')
    try {
      const result = await computeRoboSim(floor, title, plan, ac.signal)
      if (ac.signal.aborted) return
      setSim(result)
      const missed = result.rooms.filter(room => plan.order.includes(room.id) && !room.order)
      if (missed.length) setError('Nicht erreichbar: ' + missed.map(r => r.name).join(', '))
      else if (!result.stats.rooms) setError('In diesem Plan gibt es keine erreichbaren Räume.')
      else if (start) { setTime(0); setPlaying(true) }
    } catch (e) { if (!ac.signal.aborted) setError(message(e)) }
    finally { if (!ac.signal.aborted) setLoading(false) }
  }, [floor, title])

  useEffect(() => {
    void calculate(previewPlan([], [], 'both'), false)
    return () => cancel.current?.abort()
  }, [calculate])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) nav.onClose?.()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [nav.onClose])
  // At rest the vector scene has no render loop. The timeline samples the worker's route at most 30 times/s.
  useEffect(() => {
    if (!playing) return
    let frame = 0, last = performance.now()
    const advance = (now: number) => {
      if (now - last >= 1000/30) {
        const delta = Math.min(120, now - last) * speed / 1000
        setTime(t => Math.min(duration, t + delta))
        last = now
      }
      frame = requestAnimationFrame(advance)
    }
    frame = requestAnimationFrame(advance)
    return () => cancelAnimationFrame(frame)
  }, [playing, speed, duration])
  const finished = duration > 0 && time >= duration
  useEffect(() => { if (finished) setPlaying(false) }, [finished])
  const running = !finished && (playing || time > 0)
  const edit = running || loading ? undefined : choose
  const frame = sim && sampleSim(sim, time, newState())
  const room = sim?.rooms[frame?.room ?? -1]
  const status = finished ? 'Wieder an der Station' : !running ? 'Reinigung planen' : !playing ? 'Pausiert'
    : frame?.phase === 'return' ? 'Rückfahrt' : frame?.phase === 'charge' ? 'Ladepause' : room?.name ?? 'Unterwegs'
  const done = running || finished ? sim?.rooms.filter(r => r.order > 0 && r.tEnd > 0 && time >= r.tEnd).map(r => r.id) ?? [] : []
  const charging = frame?.phase === 'charge' || !running
  const start = () => {
    if (!sim || loading) return
    if (running) { setPlaying(!playing); return }
    setTime(0)
    void calculate(previewPlan(sim.rooms, selection, work), true)
  }
  const reset = () => { setPlaying(false); setTime(0); setError('') }
  return <Shell {...nav} title={title} source={sim ? sim.rooms.length + ' Räume' + (/m²/.test(title) ? '' : ' · ' + area(sim.totalArea)) : 'Grundriss'}>
    {sim && frame ? <>
      <StudioMap sim={sim} selection={selection} choose={edit} position={frame} active={playing} heading={frame.h} metres={frame.s}
        charging={charging} done={done} busy={loading ? 'Route wird berechnet …' : undefined}/>
      <section className="rs-panel" aria-label="Reinigung planen">
        <div className="rs-scroll">
          <div className="rs-eyebrow"><i/>{running ? 'Simulierte Fahrt' : finished ? 'Demo beendet' : 'Saug- & Wischroboter'}</div>
          <h2>{status}</h2>
          <Stats battery={frame.battery} duration={minutes(time)} floorArea={area(frame.area)}/>
          {running || finished ? <div className="rs-progress">
            <label htmlFor="rs-time"><span>Fahrt</span><strong>{Math.round(time / Math.max(1,duration)*100)} %</strong></label>
            <input id="rs-time" type="range" min="0" max={duration} value={time} onChange={e => setTime(Number(e.target.value))}/>
            <small>{area(frame.area)} gereinigt · {Math.ceil((duration-time)/60)} min bis zur Station</small>
          </div> : <div className="rs-programs">
            <h3>Reinigungsart</h3>
            <div className="rs-options" role="group" aria-label="Reinigungsart">
              {programs.map(([id,label,Icon]) => <button key={id} disabled={loading} aria-pressed={work === id} onClick={() => setWork(id)}><Icon/>{label}</button>)}
            </div>
          </div>}
          <Rooms sim={sim} selection={selection} choose={edit} clear={clear} done={done}/>
        </div>
        <div className="rs-bottom">
          {error && <p role="alert">{error}</p>}
          <div className="rs-summary">
            <span>{selection.length ? area(sim.rooms.filter(r => selection.includes(r.id)).reduce((sum,r) => sum + r.area, 0)) + ' gewählt' : 'Ganze Wohnung'}</span>
            <select aria-label="Tempo der Simulation" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
              {[1,10,30,60,120].map(v => <option value={v} key={v}>{v}× Tempo</option>)}
            </select>
          </div>
          <div className="rs-line">
            {(running || finished) && <button className="rs-icon" onClick={reset} title="Zurücksetzen" aria-label="Zurücksetzen"><RotateCcw/></button>}
            <button className="rs-primary" onClick={start} disabled={loading}>
              {playing ? <Pause/> : <Play/>}
              {loading ? 'Berechne Route …' : playing ? 'Pause' : running ? 'Fortsetzen' : finished ? 'Noch einmal' : 'Simulation starten'}
            </button>
          </div>
          <p>Die Simulation steuert kein Gerät.</p>
        </div>
      </section>
    </> : <div className="rs-empty" role={error ? 'alert' : 'status'}>
      {error ? <>
        <TriangleAlert aria-hidden/>
        <strong>Die Karte lässt sich nicht berechnen</strong>
        <p>{error}</p>
        <button className="rs-primary" onClick={() => void calculate(previewPlan([], [], 'both'), false)}><RotateCcw/>Erneut versuchen</button>
      </> : <>
        <div className="rs-skeleton" aria-hidden><i/><i/><i/></div>
        <strong>Karte wird vorbereitet</strong>
        <p>Grundriss, Möbel und Route werden berechnet …</p>
      </>}
    </div>}
  </Shell>
}

interface Connected extends Navigation {
  sim: RoboSim; map: HrVectorMap; state: HrState | null; caps: HrCaps | null
  robotUrl: string; cached: boolean; now: number
}

export function LiveStudio({ sim, map, state, caps, robotUrl, cached, now, ...nav }: Connected) {
  const { selection, choose, clear } = useSelection()
  const [pending, setPending] = useState<CleaningStep | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const lock = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const moving = state?.state === 'cleaning' || state?.state === 'returning'
  const ready = !!state && ['idle','docked','charging'].includes(state.state)
  const current = !cached && map.map_source !== 'cached'
  const docked = !!state && ['charging','docked','emptying'].includes(state.state)
  const position = current && state ? devicePosition(map, docked, now) : null
  const source = !current ? 'Gespeicherte Kopie' : map.map_source === 'stored' ? 'Gespeicherte Etage' : map.map_source === 'realtime' ? 'Gerätekarte' : 'Laserscan'
  const trail = map.path?.length ? map.route_info?.live && current ? ' · Gemeldete Spur' : ' · Letzte Fahrt' : ''
  const canChoose = current && ready && canTargetRooms(map) && caps?.profile === 'cloud' && caps.features?.includes('room_target')
  const edit = canChoose && !busy ? choose : undefined
  const ask = (step: CleaningStep) => {
    setFeedback(''); setPending(step); setConfirmed(false)
    dialog.current?.showModal()
  }
  function review() {
    if (!edit || !selection.length) return
    const rooms = selection.map(id => map.rooms.find(r => String(r.id) === id))
    if (rooms.some(r => !r || !Number.isInteger(r.id) || r.id < 0 || r.id > 255)) {
      setFeedback('Bitte nur Räume der aktuellen Gerätekarte auswählen.'); return
    }
    ask({ kind: 'rooms', map, roomIds: rooms.map(r => r!.id), roomNames: rooms.map(r => r!.name), passes: 1 })
  }
  async function send() {
    if (!pending || !state || lock.current || (pending.kind === 'rooms' && (!canChoose || (pending.map.map_source === 'stored' && !confirmed)))) return
    lock.current = true
    setBusy(true); setPending(null); dialog.current?.close()
    try {
      const { executeCleaningChain } = await import('@/services/omegaAssistantActions')
      const result = await executeCleaningChain({ robotUrl, steps: [pending] }, confirmed)
      clear(); setFeedback(result)
    } catch (e) { setFeedback(message(e)) }
    finally { lock.current = false; setBusy(false) }
  }
  const actions = (['pause','stop','home'] as const).filter(a => state && caps?.features?.includes(a) &&
    (a === 'home' ? !docked : a === 'pause' ? state.state === 'cleaning' : moving || state.state === 'paused'))
  const names = { start: 'Starten', stop: 'Stoppen', pause: 'Pausieren', home: 'Zur Station', locate: 'Finden' }
  return <Shell {...nav} live title={map.floor || 'Roboterkarte'} source={source + trail}>
    <StudioMap sim={sim} map={map} selection={selection} choose={edit} position={position} active={moving}
      charging={state?.state === 'charging'}/>
    <section className="rs-panel" aria-label="Gerätestatus">
      <div className="rs-scroll">
        <div className="rs-eyebrow"><i/>{caps?.name || caps?.model || 'Philips HomeRun'}</div>
        <h2>{state ? STATE_DE[state.state] ?? 'Status unbekannt' : 'Kein aktueller Status'}</h2>
        <Stats battery={state?.battery ?? null} duration={state?.clean_time == null ? '—' : state.clean_time+' min'} floorArea={state?.clean_area == null ? '—' : area(state.clean_area)}/>
        {moving && !position && <p>Das Gerät meldet aktuell keine Position.</p>}
        <Rooms sim={sim} selection={selection} choose={edit} clear={clear}/>
        {actions.length > 0 && <div className="rs-options">{actions.map(action => <button key={action} disabled={busy} onClick={() => ask({ kind: 'command', action })}>
          {action === 'pause' ? <Pause/> : action === 'stop' ? <Square/> : <House/>}{names[action]}</button>)}</div>}
      </div>
      <div className="rs-bottom">
        {feedback && <p role="status">{feedback}</p>}
        {canChoose ? <>
          <button className="rs-primary" onClick={review} disabled={busy || !selection.length}><Check/>{busy ? 'Sende …' : 'Raumauftrag prüfen'}</button>
          <p>Räume auf der Karte oder in der Liste auswählen.</p>
        </> : <p>{!current ? 'Diese Karte ist nur zur Ansicht.' : 'Raumaufträge sind gerade nicht verfügbar. Weitere Funktionen findest du in der Gerätesteuerung.'}</p>}
      </div>
    </section>
    <dialog className="rs-confirm" ref={dialog} onClose={() => setPending(null)} aria-label="Philips-Auftrag bestätigen">
      <button className="rs-icon" onClick={() => dialog.current?.close()} aria-label="Abbrechen"><X/></button>
      <h2>Philips-Auftrag prüfen</h2>
      {pending && <>
        <p>{pending.kind === 'rooms' ? 'Einmal reinigen · ' + pending.roomNames.join(', ') : names[pending.action]}</p>
        {pending.kind === 'rooms' && pending.map.map_source === 'stored' &&
          <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>Der Roboter steht auf der angezeigten Etage „{map.floor ?? map.floor_id ?? 'letzte Fahrt'}“.</label>}
        <button className="rs-primary" disabled={busy || !state || (pending.kind === 'rooms' && (!canChoose || (pending.map.map_source === 'stored' && !confirmed)))} onClick={() => void send()}>Am Gerät ausführen</button>
      </>}
    </dialog>
  </Shell>
}

/** Connected, but the bridge has no map yet (or is still fetching it). Same studio, no invented rooms. */
export function LiveStudioEmpty({ state, caps, status, message, onReload, ...nav }: Navigation & {
  state: HrState | null; caps: HrCaps | null; status: 'idle' | 'loading' | 'none' | 'error'; message?: string; onReload: () => void
}) {
  const loading = status === 'loading' || status === 'idle'
  return <Shell {...nav} live title="Roboterkarte" source={loading ? 'Karte wird geladen' : 'Noch keine Karte'}>
    <div className="rs-empty" role={loading ? 'status' : undefined}>
      {loading ? <div className="rs-skeleton" aria-hidden><i/><i/><i/></div> : <MapIcon aria-hidden/>}
      <strong>{loading ? 'Karte wird geladen' : 'Noch keine Karte'}</strong>
      <p>{loading ? 'Räume, Wände und die letzte Fahrt kommen von der Bridge. Das dauert meist 10–20 Sekunden.'
        : (message || 'Die Bridge hat noch keine gespeicherte Karte.') + ' Nach einer vollständigen Kartierfahrt erscheint sie hier.'}</p>
      {!loading && <button className="rs-primary" onClick={onReload}><RotateCcw/>Neu laden</button>}
    </div>
    <section className="rs-panel" aria-label="Gerätestatus">
      <div className="rs-scroll">
        <div className="rs-eyebrow"><i/>{caps?.name || caps?.model || 'Philips HomeRun'}</div>
        <h2>{state ? STATE_DE[state.state] ?? 'Status unbekannt' : 'Kein aktueller Status'}</h2>
        <Stats battery={state?.battery ?? null} duration={state?.clean_time == null ? '—' : state.clean_time+' min'} floorArea={state?.clean_area == null ? '—' : area(state.clean_area)}/>
      </div>
      <div className="rs-bottom"><p>Bedienung ohne Karte findest du in der Gerätesteuerung.</p></div>
    </section>
  </Shell>
}
