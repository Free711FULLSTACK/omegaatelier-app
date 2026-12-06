/**
 * KI-Saugzentrale für Staubi (Claude, Runde 15). Zeigt die Auswertung aus `insights.ts`
 * und setzt einen Auftrag in Alltagssprache in echte Einstellungen um (Saugstufe, Wasser, Start).
 */
import { useMemo, useState } from 'react'
import { KI_PRESETS, kiPlan, type KiRoom } from '@/features/robomap/ai'
import { FAN_DE, WATER_DE, normPlan, type Fan, type Water, type RoboFloor } from '@/features/robomap/model'
import type { ScanTwin } from '@/features/robomap/scanTwin'
import type { RobotInsights } from '@/features/robomap/insights'
import { api } from './privateApi'

const pct = (v: number | null) => (v === null ? '–' : Math.round(v * 100) + ' %')
const heat = (v: number | null) => v === null ? '#5b6b78' : `hsl(${Math.round(Math.max(0, Math.min(1, v)) * 120)} 62% 46%)`

function KiMap({ floor, twin, ins }: { floor: RoboFloor; twin: ScanTwin; ins: RobotInsights }) {
  const pts = floor.rooms.flatMap((r) => r.polygon)
  const x0 = Math.min(...pts.map((p) => p.x)) - 20, y0 = Math.min(...pts.map((p) => p.y)) - 20
  const x1 = Math.max(...pts.map((p) => p.x)) + 20, y1 = Math.max(...pts.map((p) => p.y)) + 20
  const cov = new Map(ins.rooms.map((r) => [r.idx, r.covered]))
  const dock = twin.charger
  return <svg className="ai-map" viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} role="img" aria-label="KI-Karte mit Abdeckung, Route und Engstellen">
    {floor.rooms.map((r, idx) => r.polygon.length >= 3 && <g key={r.id}>
      <polygon points={r.polygon.map((p) => p.x + ',' + p.y).join(' ')} fill={heat(cov.get(idx) ?? null)} fillOpacity=".38" stroke="#dfe9ee" strokeOpacity=".5" strokeWidth="2" />
    </g>)}
    {twin.path.length > 1 && <polyline points={twin.path.map((p) => p.x + ',' + p.y).join(' ')} fill="none" stroke="#ffffff" strokeOpacity=".55" strokeWidth="3" strokeDasharray="8 6" />}
    {ins.route.length > 1 && <polyline points={[...(dock ? [dock] : []), ...ins.route.map((s) => s.c)].map((p) => p.x + ',' + p.y).join(' ')} fill="none" stroke="#7ce0d0" strokeWidth="5" strokeLinejoin="round" markerEnd="url(#ai-arrow)" />}
    <defs><marker id="ai-arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="#7ce0d0" /></marker></defs>
    {ins.route.map((s, i) => <g key={s.id} transform={`translate(${s.c.x} ${s.c.y})`}>
      <circle r="19" fill="#0e2a31" stroke="#7ce0d0" strokeWidth="3" /><text y="7" textAnchor="middle" fontSize="20" fontWeight="700" fill="#e9fffb">{i + 1}</text>
      <text y="44" textAnchor="middle" fontSize="22" fontWeight="650" fill="#eaf3f6" stroke="#122029" strokeWidth="5" paintOrder="stroke">{s.name}</text>
    </g>)}
    {ins.pinches.map((p, i) => <g key={i} transform={`translate(${p.c.x} ${p.c.y})`}>
      <circle r="16" fill={p.blocked ? '#e0485a' : '#f0a33c'} fillOpacity=".85" stroke="white" strokeWidth="2.5" />
      <text y="6" textAnchor="middle" fontSize="17" fontWeight="800" fill="white">!</text>
    </g>)}
    {dock && <g transform={`translate(${dock.x} ${dock.y})`}><rect x="-14" y="-10" width="28" height="20" rx="5" fill="#123e37" stroke="#b7ffdc" strokeWidth="2.5" /><title>Ladestation</title></g>}
  </svg>
}

export function RobotAI({ owner, floor, twin, ins, onRename }: {
  owner: string; floor: RoboFloor; twin: ScanTwin; ins: RobotInsights; onRename?: (names: Record<number, string>) => void
}) {
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false), [note, setNote] = useState('')
  const rooms: KiRoom[] = useMemo(() => floor.rooms.filter((r) => r.zoneType !== 'outdoor').map((r) => ({
    id: r.id, name: r.name, area: ins.rooms.find((x) => x.id === r.id)?.area ?? 0,
    carpet: floor.furniture.some((f) => f.roomId === r.id && /rug|teppich/i.test(f.furnitureId)),
  })), [floor, ins])
  const ki = useMemo(() => kiPlan(prompt || ins.prompt, rooms, normPlan(floor.robo?.plan)), [prompt, rooms, floor, ins.prompt])
  const active = rooms.filter((r) => !ki.plan.rooms[r.id]?.skip)
  const rank: Fan[] = ['gentle', 'normal', 'strong', 'max']
  const fan = active.reduce<Fan>((m, r) => { const f = ki.plan.rooms[r.id]?.fan ?? ki.plan.global.fan; return rank.indexOf(f) > rank.indexOf(m) ? f : m }, 'gentle')
  const wrank: Water[] = ['closed', 'low', 'middle', 'high']
  const water = active.reduce<Water>((m, r) => { const w = ki.plan.rooms[r.id]?.water ?? ki.plan.global.water; return wrank.indexOf(w) > wrank.indexOf(m) ? w : m }, 'closed')
  const robotFan = fan === 'max' ? 'strong' : fan
  const robotWater = water === 'closed' ? 'low' : water

  async function start() {
    if (busy) return
    setBusy(true); setNote('')
    const c = new AbortController()
    try {
      await api('bridge-command', owner, c.signal, '/api/fan', undefined, { level: robotFan })
      if (ki.plan.work !== 'sweep') await api('bridge-command', owner, c.signal, '/api/water', undefined, { level: robotWater })
      await api('start', owner, c.signal)
      setNote(`Staubi startet: Saugkraft ${FAN_DE[robotFan as Fan]}${ki.plan.work !== 'sweep' ? ', Wasser ' + WATER_DE[robotWater as Water] : ''}.`)
    } catch (e) { setNote(e instanceof Error ? e.message : 'Staubi hat den Auftrag nicht bestätigt.') }
    finally { setBusy(false) }
  }

  const recognized = ins.names.filter((n) => n.confidence > 0)
  return <section className="at-panel ai-panel" aria-labelledby="ai-title">
    <h2 id="ai-title">KI-Saugzentrale</h2>
    <p className="ai-sub">{ins.summary.join(' · ') || 'Auswertung der gespeicherten Fahrt'}</p>
    <KiMap floor={floor} twin={twin} ins={ins} />
    <p className="ai-legend"><span style={{ background: heat(0.15) }} /> kaum erreicht <span style={{ background: heat(0.9) }} /> gut abgedeckt <span className="ai-dot" /> empfohlene Route <b>!</b> Engstelle</p>

    <div className="ai-grid">
      <article><h3>Heute dran</h3><ol className="ai-rank">{ins.rooms.slice(0, 6).map((r) => <li key={r.id}>
        <div><strong>{r.name}</strong><span>{r.priority}</span></div>
        <i style={{ width: r.priority + '%' }} /><small>{r.reasons.join(' · ')}</small></li>)}</ol></article>

      <article><h3>Beste Reihenfolge</h3>
        <p className="ai-route">{ins.route.map((s) => s.name).join(' → ')}</p>
        <p>≈ <strong>{ins.minutes} min</strong> · {ins.travel.toLocaleString('de-DE', { maximumFractionDigits: 1 })} m Fahrweg zwischen den Räumen</p>
        <h3>Abdeckung letzte Fahrt</h3>
        <ul className="ai-cov">{[...ins.rooms].sort((a, b) => a.name.localeCompare(b.name)).map((r) => <li key={r.id}><span>{r.name}</span><b style={{ color: heat(r.covered) }}>{pct(r.covered)}</b>{r.missed !== null && r.missed > 0.3 && <small>{r.missed.toLocaleString('de-DE', { maximumFractionDigits: 1 })} m² ausgelassen</small>}</li>)}</ul>
      </article>

      <article><h3>KI-Raumerkennung</h3>
        {recognized.length ? <ul className="ai-names">{ins.names.map((n) => <li key={n.id}><span>{n.original}</span> → <strong>{n.name}</strong>{n.confidence > 0 && <small>{Math.round(n.confidence * 100)} %</small>}</li>)}</ul>
          : <p>Die Karte passt noch nicht sicher auf den Grundriss. Sobald Staubi eine vollständige Fahrt aufzeichnet, ordnet die KI die Räume zu.</p>}
        {recognized.length > 0 && onRename && <button className="at-pill alt" onClick={() => onRename(Object.fromEntries(ins.names.map((n) => [n.id, n.name])))}>Namen in der Roboterkarte verwenden</button>}
        <h3>Spalten-Radar</h3>
        {ins.pinches.length ? <ul className="ai-pinch">{ins.pinches.map((p, i) => <li key={i} className={p.blocked ? 'bad' : ''}>
          <strong>{p.width} cm</strong> {p.room}{p.near ? ' · bei ' + p.near : ''}<small>{p.blocked ? 'Zu schmal für Staubi (35 cm): Hier bleibt Staub liegen. Mit dem Handsauger nachziehen oder das Möbel ein Stück abrücken.' : 'Sehr knapp: Staubi kann hier hängen bleiben.'}</small></li>)}</ul>
          : <p>Keine Spalten gefunden, die Staubi nicht erreicht.</p>}
        {twin.issues.length > 0 && <><h3>Grundriss-Check</h3><p className="ai-sub">Hier ist Staubi laut Laserscan gefahren, obwohl im Entwurf etwas steht. Der Entwurf weicht dort von der Wohnung ab.</p>
          <ul className="ai-pinch">{twin.issues.slice(0, 5).map((x) => <li key={x.id}><strong>{x.name}</strong><small>{Math.round(x.share * 100)} % davon befahren</small></li>)}</ul></>}
      </article>
    </div>

    <article className="ai-order"><h3>Auftrag in Alltagssprache</h3>
      <div className="ai-presets">{KI_PRESETS.filter((p, i, all) => p.prompt && all.findIndex((q) => q.id === p.id) === i).map((p) => <button key={p.id} className="at-pill alt" aria-pressed={prompt === p.prompt} onClick={() => setPrompt(p.prompt)}>{p.label}</button>)}</div>
      <textarea className="at-input" rows={2} value={prompt} placeholder={ins.prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Auftrag an Staubi" />
      <ul className="ai-plan">{ki.summary.map((s, i) => <li key={i}>{s}</li>)}</ul>
      <p>Staubi bekommt: <strong>Saugkraft {FAN_DE[robotFan as Fan]}</strong>{ki.plan.work !== 'sweep' && <> · <strong>Wasser {WATER_DE[robotWater as Water]}</strong></>}. Einzelne Räume steuert die Philips-Cloud noch nicht zuverlässig, deshalb gilt die stärkste nötige Stufe für die ganze Fahrt.</p>
      <button className="at-pill" disabled={busy} onClick={() => void start()}>{busy ? 'Wird gesendet …' : 'Mit diesen Einstellungen starten'}</button>
      {note && <p role="status">{note}</p>}
    </article>
  </section>
}
