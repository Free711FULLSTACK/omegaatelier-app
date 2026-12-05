/**
 * TwinPanel — Bedienfeld der Laserkarte im Wohnungsgrundriss: Güte der Ausrichtung,
 * Abweichungen vom Plan, letzte Fahrt (abspielen) und überstrichene Fläche je Raum.
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Pause, Play, RotateCcw, ScanLine, Route, Layers, ChevronDown, ChevronUp, TriangleAlert, ShieldAlert, Shapes, Flame, CircleDashed } from 'lucide-react'
import type { HistoryHeat, ScanBlob, ScanTwin } from './scanTwin'
import type { HrRun } from './homerun'
import { DEV_FAR, DEV_OK } from './TwinLayers'

const pct = (v: number) => Math.round(v * 100) + ' %'
const m2 = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' m²'
const day = (s: number) => new Date(s * 1000).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })
const span = (a: number | null, b: number | null) => !a || !b ? '' : day(a) === day(b) ? day(a) : `${day(a)} – ${day(b)}`
/** „heute“, „gestern“, „vor 3 Tagen“ – Tage nach Kalender, nicht nach 24 h */
const ago = (s: number) => {
  const d0 = new Date(), d1 = new Date(s * 1000)
  const days = Math.round((new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()).getTime() - new Date(d1.getFullYear(), d1.getMonth(), d1.getDate()).getTime()) / 86400000)
  return days <= 0 ? 'heute' : days === 1 ? 'gestern' : `vor ${days} Tagen`
}
const when = (s: number | null) => s ? new Date(s * 1000).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null

export interface TwinPanelProps {
  twin: ScanTwin
  scanOn: boolean; routeOn: boolean; coverOn: boolean; checkOn: boolean; roomsOn: boolean; onRooms: () => void
  onScan: () => void; onRoute: () => void; onCover: () => void; onCheck: () => void
  playing: boolean; progress: number; speed: number
  onPlay: () => void; onRestart: () => void; onSpeed: (v: number) => void
  alignHref?: string
  runs?: HrRun[]; runId?: string | null; onRun?: (id: string | null) => void; resCm?: number
  heat?: HistoryHeat | null; heatOn?: boolean; onHeat?: () => void; spotsOn?: boolean; onSpots?: () => void
  onTab?: (t: TwinTab) => void
  /** Laserkanten ohne Gegenstück im Plan */
  blobs?: ScanBlob[]
  /** Zeitraffer: gerade gezeigte Fahrt (1 …), null = aus */
  heatStep?: number | null; onHeatPlay?: () => void
  /** Kamera an eine Stelle heranfahren */
  onFocusSpot?: (c: { x: number; y: number }) => void; focused?: boolean; onUnfocus?: () => void
  /** geplante Raumfolge (Namen) aus dem Reinigungsplan */
  plannedOrder?: string[]
  /** nie gesaugte Stelle nachreinigen lassen (zweimal tippen) */
  onCleanSpot?: (box: { x0: number; y0: number; x1: number; y1: number }) => void; busy?: boolean
}
export type TwinTab = 'scan' | 'run' | 'hist'

export function TwinPanel(p: TwinPanelProps) {
  const { twin } = p
  // Einfach zuerst: eingeklappt (Reiter bleiben sichtbar); die Wahl wird gemerkt
  const [open, setOpenRaw] = useState(() => { try { return localStorage.getItem('omega.robomap.twinOpen') === '1' } catch { return false } })
  const setOpen = (f: (v: boolean) => boolean) => setOpenRaw((v) => { const n = f(v); try { localStorage.setItem('omega.robomap.twinOpen', n ? '1' : '0') } catch { /* egal */ } return n })
  const q = twin.quality
  const dev = useMemo(() => {
    let ok = 0, mid = 0, far = 0
    for (let i = 0; i < twin.dev.length; i++) { const d = twin.dev[i]; if (d <= DEV_OK) ok++; else if (d <= DEV_FAR) mid++; else far++ }
    const n = Math.max(1, twin.dev.length)
    return { ok: ok / n, mid: mid / n, far: far / n }
  }, [twin])
  const meters = twin.cleanLen / 100
  const rooms = useMemo(() => twin.coverage.filter((r) => r.area >= 0.5 && r.covered >= 0.005).sort((a, b) => b.covered - a.covered), [twin])
  const tone = !q.trusted ? 'bad' : q.score >= 0.8 ? 'ok' : 'mid'
  const route = twin.path.length > 1
  const tabs: Array<{ id: TwinTab; label: string; icon: JSX.Element; badge?: string | number }> = [
    { id: 'scan', label: 'Plan', icon: <ScanLine size={13} />, badge: q.trusted && twin.issues.length ? twin.issues.length : undefined },
    { id: 'run', label: 'Letzte Fahrt', icon: <Route size={13} /> },
    ...(p.heat ? [{ id: 'hist' as const, label: 'Verlauf', icon: <Flame size={13} />, badge: p.heat.forgotten.length || undefined }] : []),
  ]
  const [tabRaw, setTab] = useState<TwinTab>('run')
  const tab = tabs.some((t) => t.id === tabRaw) ? tabRaw : 'run'
  const pick = (t: TwinTab) => { setTab(t); p.onTab?.(t) }
  const tip = useMemo(() => forgotTip(p.heat), [p.heat])
  // Nachreinigen braucht einen zweiten Tipp innerhalb von 4 s
  const [armed, setArmed] = useState<number | null>(null)
  useEffect(() => { if (armed == null) return; const t = setTimeout(() => setArmed(null), 4000); return () => clearTimeout(t) }, [armed])
  // Kennzahl für den Verlauf: flächengewichtet über die Räume, dazu die Summe der nie gesaugten Stellen
  const kpi = useMemo(() => {
    if (!p.heat?.rooms.length) return null
    let a = 0, c = 0
    for (const r of p.heat.rooms) { a += r.area; c += r.area * r.any }
    return a > 0 ? { share: c / a, never: p.heat.forgotten.reduce((x, f) => x + f.area, 0) } : null
  }, [p.heat])
  const total = twin.pathLen[twin.pathLen.length - 1] || 1
  // Reihenfolge nach dem Hauptteil je Raum (Mitte seines Saugwegs), Räume ab 3 m Weg; kurze Durchfahrten zählen so nicht
  const order = useMemo(() => {
    const tot = new Map<number, { name: string; len: number }>()
    for (const sg of twin.roomSeq) { const t = tot.get(sg.room); if (t) t.len += sg.to - sg.from; else tot.set(sg.room, { name: sg.name, len: sg.to - sg.from }) }
    const acc = new Map<number, number>(), mid = new Map<number, number>()
    for (const sg of twin.roomSeq) {
      const t = tot.get(sg.room)!, before = acc.get(sg.room) ?? 0, half = t.len / 2
      if (!mid.has(sg.room) && before + (sg.to - sg.from) >= half) mid.set(sg.room, sg.from + (half - before))
      acc.set(sg.room, before + (sg.to - sg.from))
    }
    return [...tot.entries()].filter(([, t]) => t.len >= 300).map(([room, t]) => ({ room, name: t.name, at: mid.get(room) ?? 0 })).sort((a, b) => a.at - b.at)
  }, [twin])
  const planCmp = useMemo(() => {
    if (!p.plannedOrder?.length || order.length < 2) return null
    const done = order.map((o) => o.name).filter((n) => p.plannedOrder!.includes(n))
    const planned = p.plannedOrder.filter((n) => done.includes(n))
    if (done.length < 2) return null
    return { same: done.join('|') === planned.join('|'), planned }
  }, [order, p.plannedOrder])
  const nowRoom = useMemo(() => {
    const d = p.progress * total
    return twin.roomSeq.find((sg) => d >= sg.from && d <= sg.to)?.room ?? null
  }, [p.progress, total, twin])
  return <section className={'rm-twin' + (open ? ' open' : '')} aria-label="Laserscan des Roboters">
    <header>
      <button className="rm-twin-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <ScanLine size={15} /><span>Karte</span>
        <b className={'rm-twin-score ' + tone} title={`Die Roboterkarte passt zu ${pct(q.score)} zum Grundriss`}>{q.trusted ? 'passt' : 'unsicher'}</b>
        {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
      </button>
    </header>
    {/* Reiter auch eingeklappt erreichbar: ein Tipp öffnet das Feld direkt im gewählten Reiter */}
    <div className="rm-twin-tabs" role="tablist" aria-label="Ansicht">
      {tabs.map((t) => <button key={t.id} role="tab" aria-selected={open && tab === t.id} onClick={() => { if (!open) setOpen(() => true); pick(t.id) }}>{t.icon}{t.label}{t.badge ? <em>{t.badge}</em> : null}</button>)}
    </div>
    {open && <>
      {!q.trusted && <p className="rm-twin-warn"><TriangleAlert size={14} />Karte und Grundriss passen nicht eindeutig zusammen.{p.alignHref && <> <a href={p.alignHref}>Von Hand ausrichten</a></>}</p>}
      {tab === 'scan' && <div className="rm-twin-pane" role="tabpanel">
        <div className="rm-twin-sub">
          <span>{q.dockErr != null ? <>Station ±{Math.max(1, Math.round(q.dockErr))} cm</> : 'ohne Stationsanker'}</span>
          <i /><span>Fläche {pct(q.inside)} im Plan</span>
        </div>
        <div className="rm-twin-toggles" role="group" aria-label="Ebenen">
          <button aria-pressed={p.scanOn} onClick={p.onScan}><ScanLine size={14} />Scan</button>
          <button aria-pressed={p.roomsOn} disabled={!twin.rooms.length} onClick={p.onRooms} title="Räume, wie der Roboter sie vermessen hat"><Shapes size={14} />Räume</button>
        </div>
        <ul className="rm-twin-legend" aria-label="Abgleich mit dem Grundriss">
          <li><i className="ok" />deckt sich<b>{pct(dev.ok)}</b></li>
          <li><i className="mid" />weicht ab<b>{pct(dev.mid)}</b></li>
          <li><i className="far" />nicht im Plan<b>{pct(dev.far)}</b></li>
        </ul>
        {q.trusted && p.blobs && p.blobs.length > 0 && <div className="rm-twin-blobs">
          <small>Im Scan, aber nicht im Plan{p.scanOn ? ' (im Plan beschriftet)' : ''}:</small>
          <ul>{p.blobs.slice(0, 4).map((b, i) => <li key={i}><i /><span>{b.room ? `Kante in ${b.room}` : 'Kante außerhalb der Räume'}</span><b>{(b.len / 100).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m</b></li>)}</ul>
        </div>}
        {q.trusted && twin.issues.length > 0 ? <div className="rm-twin-check">
          <div className="rm-twin-checkhead"><ShieldAlert size={14} /><strong>Grundriss-Check</strong>
            <button aria-pressed={p.checkOn} onClick={p.onCheck}>{p.checkOn ? 'Ausblenden' : 'Im Plan zeigen'}</button></div>
          <small>{twin.issues.length === 1 ? 'Eine Stelle ist' : `${twin.issues.length} Stellen sind`} im Plan belegt, obwohl der Roboter laut Scan dort gefahren ist:</small>
          <ul>{twin.issues.slice(0, 4).map((i) => <li key={i.kind + i.id}><i className={i.kind} /><span>{i.name}</span><b>{pct(i.share)}</b></li>)}</ul>
          {twin.issues.length > 4 && <small className="rm-twin-more">und {twin.issues.length - 4} weitere – im Plan markiert</small>}
        </div> : q.trusted && <p className="rm-twin-none">Grundriss-Check: keine Widersprüche zwischen Plan und Scan.</p>}
      </div>}
      {tab === 'run' && <div className="rm-twin-pane" role="tabpanel">
        {route ? <div className="rm-twin-run">
          <div className="rm-twin-runhead">
            <strong>{twin.routeLive ? 'Laufende Fahrt' : p.runId ? 'Fahrt' : 'Letzte Fahrt'}</strong>
            <small>{[when(twin.routeAt), meters >= 1 ? meters.toLocaleString('de-DE', { maximumFractionDigits: 0 }) + ' m gesaugt' : null].filter(Boolean).join(' · ')}</small>
          </div>
          {p.runs && p.runs.length > 1 && p.onRun && <label className="rm-twin-runs"><span>Fahrt</span>
            <select value={p.runId ?? ''} onChange={(e) => p.onRun!(e.target.value || null)}>
              <option value="">Neueste Fahrt</option>
              {p.runs.map((r) => <option key={r.id} value={r.id}>{when(r.at) ?? r.id} · {Math.round((r.length_px * (p.resCm ?? 5)) / 100).toLocaleString('de-DE')} m</option>)}
            </select></label>}
          <div className="rm-twin-player">
            <button className="rm-twin-play" onClick={p.onPlay} aria-label={p.playing ? 'Anhalten' : 'Fahrt abspielen'}>{p.playing ? <Pause size={16} /> : <Play size={16} />}</button>
            <div className={'rm-twin-bar' + (twin.roomSeq.length ? ' seg' : '')} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.progress * 100)}>
              {twin.roomSeq.map((sg, i) => <i key={i} title={sg.name} style={{ left: `${(sg.from / total) * 100}%`, width: `${((sg.to - sg.from) / total) * 100}%`, background: roomColor(sg.room) }} />)}
              <span style={{ width: `${p.progress * 100}%` }} /></div>
            <button aria-label="Von vorn" onClick={p.onRestart}><RotateCcw size={14} /></button>
          </div>
          <div className="rm-twin-speed" role="group" aria-label="Tempo">
            {[10, 20, 60].map((v) => <button key={v} aria-pressed={p.speed === v} onClick={() => p.onSpeed(v)}>{v}×</button>)}
          </div>
          {order.length > 1 && <div className="rm-twin-order">
            <small>Reihenfolge</small>
            <ol>{order.map((o, i) => <li key={i} className={nowRoom === o.room ? 'now' : undefined}><i style={{ background: roomColor(o.room) }} />{o.name}</li>)}</ol>
            {planCmp && <small className={planCmp.same ? 'ok' : 'off'}>{planCmp.same ? 'wie in der Simulation geplant' : `Geplant (Simulation): ${planCmp.planned.join(' → ')}`}</small>}
          </div>}
          <div className="rm-twin-toggles" role="group" aria-label="Ebenen der Fahrt">
            <button aria-pressed={p.routeOn} onClick={p.onRoute}><Route size={14} />Fahrspur</button>
            <button aria-pressed={p.coverOn} disabled={!twin.cover} onClick={p.onCover}><Layers size={14} />Fläche</button>
          </div>
        </div> : <p className="rm-twin-none">Noch keine aufgezeichnete Fahrt zu dieser Karte.</p>}
        {route && rooms.length > 0 && <div className="rm-twin-cover">
          <small>Gesaugt in dieser Fahrt</small>
          {rooms.map((r) => <div key={r.id} className="rm-twin-room"><span>{r.name}</span><i><em style={{ width: `${Math.round(r.covered * 100)}%` }} /></i><b>{pct(r.covered)}</b></div>)}
        </div>}
      </div>}
      {tab === 'hist' && p.heat && <div className="rm-twin-pane rm-twin-hist" role="tabpanel">
        {kpi && <div className="rm-twin-kpi">
          <b>{pct(kpi.share)}</b>
          <span>der erreichbaren Fläche wurde mindestens einmal gesaugt{kpi.never > 0 ? <>, <em>{m2(kpi.never)} nie</em></> : ''}.</span>
        </div>}
        <div className="rm-twin-checkhead"><Flame size={14} /><strong>{p.heat.runs} Fahrten übereinander</strong>
          <small>{span(p.heat.from, p.heat.to)}</small></div>
        {p.heat.order.length > 1 && p.onHeatPlay && <div className="rm-twin-lapse">
          <button className="rm-twin-play" onClick={p.onHeatPlay} aria-label={p.heatStep != null ? 'Zeitraffer anhalten' : 'Zeitraffer abspielen'}>{p.heatStep != null ? <Pause size={15} /> : <Play size={15} />}</button>
          {p.heatStep != null ? <span><b>Fahrt {Math.min(p.heatStep, p.heat.order.length)} von {p.heat.order.length}</b>{when(p.heat.order[Math.min(p.heatStep, p.heat.order.length) - 1]?.at ?? null) ?? ''}</span>
            : <span><b>Zeitraffer</b>Fahrt für Fahrt aufbauen</span>}
        </div>}
        <div className="rm-twin-toggles" role="group" aria-label="Verlauf">
          <button aria-pressed={!!p.heatOn} onClick={p.onHeat}><Flame size={14} />Wärmebild</button>
          <button aria-pressed={!!p.spotsOn} disabled={!p.heat.forgotten.length} onClick={p.onSpots}><CircleDashed size={14} />Vergessen</button>
        </div>
        {p.heatOn && <div className="rm-twin-scale" aria-hidden><span>selten</span><i /><span>bei jeder Fahrt</span></div>}
        <small>Mindestens einmal gesaugt, je Raum:</small>
        {p.heat.rooms.filter((r) => r.any > 0 || r.area >= 1).sort((a, b) => b.any - a.any).map((r) => {
          const days = r.last ? Math.floor((Date.now() / 1000 - r.last) / 86400) : null
          return <div key={r.name} className="rm-twin-room" title={`im Mittel ${Math.round(r.avg * 100)} % je Fahrt${r.last ? ' · zuletzt gesaugt ' + when(r.last) : ''}`}>
            <span><span className="rm-twin-rname">{r.name}</span><small className={days != null && days >= 3 ? 'old' : undefined}>{r.last ? ago(r.last) : 'nie'}</small></span><i><em style={{ width: `${Math.round(r.any * 100)}%` }} /></i><b>{pct(r.any)}</b></div>
        })}
        {p.heat.order.length > 1 && <div className="rm-twin-matrix" role="table" aria-label="Gesaugt je Raum und Fahrt" style={{ '--cols': p.heat.order.length } as CSSProperties}>
          <div role="row" className="rm-twin-mhead"><span role="columnheader">Je Fahrt</span>
            {p.heat.order.map((r) => <span key={r.id} role="columnheader"><button title={`${when(r.at) ?? r.id} · in „Fahrt“ öffnen`} aria-label={`Fahrt vom ${when(r.at) ?? r.id} öffnen`} onClick={() => { p.onRun?.(r.id); pick('run') }}>{r.at ? new Date(r.at * 1000).getDate() + '.' : '·'}</button></span>)}</div>
          {p.heat.rooms.filter((r) => r.any > 0 || r.area >= 1).map((r) => <div key={r.name} role="row"><span role="rowheader">{r.name}</span>
            {r.perRun.map((v, i) => <i key={i} role="cell" className={p.heatStep === i + 1 ? 'on' : undefined} title={`${r.name} · ${when(p.heat!.order[i].at) ?? ''} · ${pct(v)}`} style={{ '--v': Math.min(1, v * 1.15).toFixed(2) } as CSSProperties} />)}</div>)}
        </div>}
        {tip && <p className="rm-twin-tip">{tip}</p>}
        {p.heat.forgotten.length > 0 ? <ul className="rm-twin-forgot" aria-label="Nie erreichte Stellen">
          {p.heat.forgotten.map((f, i) => <li key={i} className={p.onCleanSpot ? 'act' : undefined}>
            <button onClick={() => p.onFocusSpot?.(f.c)} title="Im Plan heranfahren"><i /><span>{f.room}{f.under && <small> · unter {f.under}</small>}</span><b>{m2(f.area)}</b></button>
            {p.onCleanSpot && <button className={'rm-twin-clean' + (armed === i ? ' armed' : '')} disabled={p.busy}
              title="Staubi fährt los und reinigt nur diese Stelle" onClick={() => { if (armed === i) { setArmed(null); p.onCleanSpot!(f.box) } else { setArmed(i); p.onFocusSpot?.(f.c) } }}>
              {armed === i ? 'Wirklich?' : 'Nachreinigen'}</button>}
          </li>)}
          {p.focused && <li><button className="rm-twin-unfocus" onClick={p.onUnfocus}>Ganze Wohnung zeigen</button></li>}
        </ul> : <small className="rm-twin-more">Jede erreichbare Stelle wurde mindestens einmal überfahren.</small>}
      </div>}
    </>}
  </section>
}

/** Ein konkreter Hinweis zur größten nie erreichten Stelle. */
function forgotTip(heat: HistoryHeat | null | undefined): string | null {
  const f = heat?.forgotten.find((x) => x.under) ?? null
  if (!f?.under) return null
  const a = f.area.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' m²'
  if (/stühle|esstisch|tisch|schreibtisch/i.test(f.under)) return `Tipp: Vor der Fahrt die Stühle hochstellen – unter dem ${f.under === 'Stühlen' ? 'Tisch' : f.under} bleiben sonst ${a} liegen.`
  if (/sofa|bett|sessel|kommode|tv-möbel|schrank|regal/i.test(f.under)) return `Unter ${/^(Sofa|Bett|Regal)$/.test(f.under) ? 'dem' : 'der'} ${f.under} kommt der Roboter nie hin (${a}). Zu niedrig? Dann als Sperrzone eintragen, damit er es nicht weiter versucht.`
  return null
}

const ROOM_COLORS = ['#a18bbd', '#83a9bf', '#c8b46a', '#79af9f', '#c78f9b', '#d39a62', '#8fb7d8', '#9fcf7c']
const roomColor = (i: number) => ROOM_COLORS[((i % ROOM_COLORS.length) + ROOM_COLORS.length) % ROOM_COLORS.length]
