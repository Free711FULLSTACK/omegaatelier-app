import { useSelectionMotion } from '@/ui/useSelectionMotion'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Battery, BellRing, Cloud, LockKeyhole, Wifi, WifiOff, Map as MapIcon, Check, Clock3, Droplets, House, Layers, MapPin, Pause, Play, PlugZap, RotateCcw, SlidersHorizontal, Square, TriangleAlert, Wind, X } from 'lucide-react'
import type { Floor } from '@/types'
import { useAuthStore } from '@/store/useAuthStore'
import type { CleaningCommand, CleaningStep } from '@/services/universalIntentRouter'
import { computeRoboSim } from './compute'
import { canTargetRooms, isHostedStudio, isMacBridge, supports, STATE_DE, type HrCaps, type HrState, type HrVectorMap } from './homerun'
import { newState, sampleSim, type RoboSim, type Work } from './model'
import { StudioMap, swatch } from './StudioMap'
import { devicePosition, previewPlan } from './studioGeometry'
import './robotStudio.css'

const decimal = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 })
const area = (m2: number) => decimal.format(m2) + ' m²'
const minutes = (s: number) => Math.floor(s/60) + ':' + String(Math.floor(s%60)).padStart(2, '0')
const message = (e: unknown) => e instanceof Error ? e.message : 'Die Karte konnte nicht geladen werden.'
const countRooms = (n: number) => n === 1 ? '1 Raum' : n + ' Räume'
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
    <div className="rs-battery">
      {battery != null && <svg viewBox="0 0 42 42" aria-hidden="true">
        <circle cx="21" cy="21" r="18" stroke="#ffffff1c"/>
        <circle className="rs-level" cx="21" cy="21" r="18" pathLength="100" strokeDasharray="100"
          strokeDashoffset={100-Math.max(0,Math.min(100,battery))} stroke={battery < 20 ? '#ffb28c' : '#9addb5'} />
      </svg>}
      <small><Battery aria-hidden/>Akku</small><strong>{battery == null ? '—' : Math.round(battery) + ' %'}</strong>
    </div>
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
  const program = useSelectionMotion<HTMLDivElement>(sim && !running && !finished ? work : '')
  const charging = frame?.phase === 'charge' || !running
  const start = () => {
    if (!sim || loading) return
    if (running) { setPlaying(!playing); return }
    setTime(0)
    void calculate(previewPlan(sim.rooms, selection, work), true)
  }
  const reset = () => { setPlaying(false); setTime(0); setError('') }
  return <Shell {...nav} title={title} source={sim ? countRooms(sim.rooms.length) + (/m²/.test(title) ? '' : ' · ' + area(sim.totalArea)) : 'Grundriss'}>
    {sim && frame ? <>
      <StudioMap sim={sim} selection={selection} choose={edit} position={frame} active={playing} heading={frame.h} metres={frame.s}
        charging={charging} done={done} busy={loading ? 'Route wird berechnet …' : undefined}/>
      <section className="rs-panel" aria-label="Reinigung planen">
        <div className="rs-scroll">
          <div className="rs-eyebrow"><i/>{running ? 'Simulierte Fahrt' : finished ? 'Demo beendet' : 'Saug- & Wischroboter'}</div>
          <h2><span key={status}>{status}</span></h2>
          <Stats battery={frame.battery} duration={minutes(time)} floorArea={area(frame.area)}/>
          {running || finished ? <div className="rs-progress">
            <label htmlFor="rs-time"><span>Fahrt</span><strong>{Math.round(time / Math.max(1,duration)*100)} %</strong></label>
            <input id="rs-time" type="range" min="0" max={duration} value={time} onChange={e => setTime(Number(e.target.value))}/>
            <small>{area(frame.area)} gereinigt · {Math.ceil((duration-time)/60)} min bis zur Station</small>
          </div> : <div className="rs-programs">
            <h3>Reinigungsart</h3>
            <div ref={program} className="rs-options ui-selection" role="group" aria-label="Reinigungsart">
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
  sim?: RoboSim
  map?: HrVectorMap
  state: HrState | null
  caps: HrCaps | null
  robotUrl: string
  cached?: boolean
  now: number
  connection?: 'connecting' | 'online' | 'offline'
  status?: 'idle' | 'loading' | 'none' | 'error' | 'ok'
  message?: string
  onReload?: () => void
}

const commands = [
  ['start', 'Start', Play], ['pause', 'Pause', Pause], ['locate', 'Finden', BellRing],
  ['home', 'Zur Station', House], ['stop', 'Stopp', Square],
] as const

function EmptyMap({ status, message, onReload, connection }: Pick<Connected, 'status' | 'message' | 'onReload' | 'connection'>) {
  const loading = connection === 'connecting' || status === 'loading' || status === 'idle'
  const missing = status === 'none'
  return <div className="rs-empty" role="status">
    {loading ? <div className="rs-skeleton" aria-hidden><i/><i/><i/></div> : <MapIcon aria-hidden/>}
    <strong>{loading ? 'Karte wird geladen' : missing ? 'Noch keine Karte' : 'Karte nicht verfügbar'}</strong>
    <p>{loading ? 'Die Bridge lädt Räume, Wände und die letzte Fahrt. Das kann einige Sekunden dauern.'
      : message || (missing ? 'Nach der ersten vollständigen Kartierfahrt erscheint die Etage hier.' : 'Prüfe die Verbindung zur HomeRun-Bridge.')}</p>
    {!loading && onReload && <button className="rs-primary" onClick={onReload}><RotateCcw/>Neu laden</button>}
  </div>
}

export function LiveStudio({ sim, map, state, caps, robotUrl, cached, now, connection = 'online', status, message: mapError, onReload, ...nav }: Connected) {
  const { selection, choose, clear } = useSelection()
  const owner = useAuthStore(s => !!s.ownerId && s.ownerId === s.session?.user.id)
  const hosted = isHostedStudio()
  const access = !hosted || (owner && isMacBridge(robotUrl))
  const [pending, setPending] = useState<CleaningStep | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean; reload?: boolean } | null>(null)
  const lock = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const moving = state?.state === 'cleaning' || state?.state === 'returning'
  const ready = !!state && ['idle','docked','charging'].includes(state.state)
  const online = connection === 'online'
  const current = online && !!map && !cached && map.map_source !== 'cached'
  const docked = !!state && ['charging','docked','emptying'].includes(state.state)
  const position = current && state ? devicePosition(map, docked, now) : null
  const source = !map ? 'HomeRun' : !current ? 'Gespeicherte Kopie' : map.map_source === 'stored' ? 'Gespeicherte Etage' : map.map_source === 'realtime' ? 'Gerätekarte' : 'Laserscan'
  const liveTrail = current && map.route_info?.live && map.fetched_at != null && now/1000 - map.fetched_at < 45
  const trail = map?.path?.length ? liveTrail ? ' · Gemeldete Spur' : ' · Letzte Fahrt' : ''
  const canChoose = access && current && ready && canTargetRooms(map) && caps?.profile === 'cloud' && caps.features?.includes('room_target')
  const edit = canChoose && !busy ? choose : undefined
  function allowed(action: CleaningCommand) {
    if (!online || !state || !access || !supports(caps, action)) return false
    switch (action) {
      case 'start': return (ready || state.state === 'paused') && !selection.length
      case 'pause': return state.state === 'cleaning'
      case 'stop': return moving || state.state === 'paused'
      case 'home': return state.state === 'idle' || state.state === 'cleaning' || state.state === 'paused'
      case 'locate': return true
    }
  }
  function ask(step: CleaningStep) {
    setFeedback(null); setPending(step); setConfirmed(false)
    dialog.current?.showModal()
  }
  function review() {
    if (!edit || !map || !selection.length) return
    const rooms = selection.map(id => map.rooms.find(r => String(r.id) === id))
    if (rooms.some(r => !r || !Number.isInteger(r.id) || r.id < 0 || r.id > 255)) {
      setFeedback({ text: 'Bitte nur Räume der aktuellen Gerätekarte auswählen.', error: true }); return
    }
    ask({ kind: 'rooms', map, roomIds: rooms.map(r => r!.id), roomNames: rooms.map(r => r!.name), passes: 1 })
  }
  const enabled = pending && !busy && (pending.kind === 'command' ? allowed(pending.action)
    : canChoose && (pending.map.map_source !== 'stored' || confirmed))
  async function send() {
    if (!pending || !enabled || lock.current) return
    lock.current = true
    setBusy(true); setPending(null); dialog.current?.close()
    try {
      const { executeCleaningChain } = await import('@/services/omegaAssistantActions')
      const result = await executeCleaningChain({ robotUrl, steps: [pending] }, confirmed)
      if (pending.kind === 'rooms') clear()
      setFeedback({ text: result })
    } catch (e) { setFeedback({ text: message(e), error: true, reload: pending.kind === 'rooms' }) }
    finally { lock.current = false; setBusy(false) }
  }

  const cloud = state?.source === 'cloud' || caps?.profile === 'cloud'
  const channel = !online ? connection === 'offline' ? 'Bridge nicht erreichbar' : 'Verbinde …'
    : cloud ? caps?.fallback === 'lan_unreachable' ? 'Cloud · unterwegs' : 'Tuya Cloud' : state ? 'Im Heimnetz' : 'Warte auf Status'
  const Network = !online ? WifiOff : cloud ? Cloud : Wifi
  const hint = !access ? !owner ? 'Nur das bestätigte Eigentümerkonto kann Staubi steuern. Du kannst die Karte ansehen oder die Simulation ausprobieren.'
    : 'Zum Steuern verbinde die HomeRun-Bridge auf diesem Mac.'
    : connection === 'connecting' ? 'Verbindung zur HomeRun-Bridge wird aufgebaut.'
    : !online ? 'Prüfe, ob die HomeRun-Bridge auf dem Mac läuft.' : !state ? 'Die Steuerung wartet auf einen aktuellen Gerätestatus.'
    : !caps ? 'Verfügbare Befehle werden geprüft.' : !commands.some(([action]) => supports(caps, action)) && !canChoose
      ? 'Die Bridge meldet nur Leserechte. Prüfe die Freigabe für die Steuerung in der Einrichtung.'
    : !map ? 'Raumauswahl erst verfügbar, wenn die Gerätekarte geladen ist.'
    : !current ? 'Die gespeicherte Kopie dient nur zur Ansicht. Für Raumaufträge brauchst du die aktuelle Etage.'
    : !ready ? 'Du kannst wieder Räume wählen, sobald Staubi bereit ist.'
    : !canChoose ? 'Die Bridge bietet für diese Karte keine bestätigten Raumaufträge an.'
    : selection.length ? 'Ein Durchgang in den gewählten Räumen.' : 'Wähle Räume auf der Karte oder in der Liste.'
  const description: Record<CleaningCommand, string> = {
    start: state?.state === 'paused' ? 'Reinigung fortsetzen' : 'Die ganze Wohnung reinigen',
    pause: 'Reinigung pausieren', home: 'Zur Ladestation zurückfahren', locate: 'Signalton zum Finden abspielen', stop: 'Die aktuelle Fahrt beenden',
  }
  return <Shell {...nav} live title={map?.floor || (sim ? countRooms(sim.rooms.length) : 'Roboterkarte')} source={source + trail}>
    {sim && map ? <StudioMap sim={sim} map={map} selection={selection} choose={edit} position={position} active={moving}
      liveTrail={!!liveTrail} charging={state?.state === 'charging'}/> : <EmptyMap {...{ status, message: mapError, connection, onReload }}/>}
    <section className="rs-panel rs-device" aria-label="Gerätestatus">
      <div className="rs-scroll">
        <div className="rs-connection">
          <span>{caps?.name || (caps?.model ? 'Philips ' + caps.model : 'Philips HomeRun')}</span>
          <span data-online={!!state && online}><Network size={14} aria-hidden/>{channel}</span>
        </div>
        <h2 aria-live="polite">{state ? STATE_DE[state.state] ?? 'Status unbekannt' : online ? 'Kein aktueller Status' : 'Nicht verbunden'}</h2>
        <Stats battery={state?.battery ?? null} duration={state?.clean_time == null ? '—' : state.clean_time+' min'} floorArea={state?.clean_area == null ? '—' : area(state.clean_area)}/>
        {moving && !position && <p>Das Gerät meldet aktuell keine Position.</p>}
        <div className="rs-commands" role="group" aria-label="Staubi steuern">
          {commands.map(([action, label, Icon]) => {
            if (action === 'stop' && !allowed(action)) return null
            return <button key={action} disabled={busy || !allowed(action)} onClick={() => ask({ kind: 'command', action })}>
              <Icon aria-hidden/>{action === 'start' && state?.state === 'paused' ? 'Weiter' : label}
            </button>
          })}
        </div>
        {sim && <Rooms sim={sim} selection={selection} choose={edit} clear={clear}/>}
      </div>
      <div className="rs-bottom">
        {busy ? <p className="rs-notice" role="status">Sende Auftrag …</p> : feedback &&
          <p className="rs-notice" role={feedback.error ? 'alert' : 'status'}>{!feedback.error && <Check size={15} aria-hidden/>} {feedback.text}</p>}
        {canChoose && <button className="rs-primary" onClick={review} disabled={busy || !selection.length}><Check/>Raumauftrag prüfen</button>}
        {map && onReload && (!current || feedback?.reload) && <button className="rs-reload" onClick={() => {
          clear(); setFeedback(null); onReload()
        }}><RotateCcw/>{online ? 'Karte aktualisieren' : 'Neu verbinden'}</button>}
        <p>{!access && <LockKeyhole size={13} aria-hidden/>} {hint}</p>
      </div>
    </section>
    <dialog className="rs-confirm" ref={dialog} onClose={() => setPending(null)} aria-label="Philips-Auftrag bestätigen" aria-describedby="rs-request">
      <button className="rs-icon" onClick={() => dialog.current?.close()} aria-label="Abbrechen"><X/></button>
      <h2>Philips-Auftrag prüfen</h2>
      {pending && <>
        <p id="rs-request">{pending.kind === 'rooms' ? 'Einmal reinigen · ' + pending.roomNames.join(', ') : description[pending.action]}</p>
        {pending.kind === 'rooms' && pending.map.map_source === 'stored' &&
          <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>Der Roboter steht auf der angezeigten Etage „{map?.floor ?? map?.floor_id ?? 'letzte Fahrt'}“.</label>}
        <button className="rs-primary" disabled={!enabled} onClick={() => void send()}>Am Gerät ausführen</button>
      </>}
    </dialog>
  </Shell>
}
