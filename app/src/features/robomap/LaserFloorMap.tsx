import { useMemo, useRef, useState, type MouseEvent } from 'react'
import { canTargetRooms, type HrState, type HrVectorMap } from './homerun'
import { useRobo } from './store'
import { cleanStretches, JUMP_CM } from './pathKind'

const colors = ['#f7cea1', '#eba8b3', '#d694bd', '#b7a2df', '#94b7e5']

export function LaserFloorMap({ map, cleanZone, cleanRoom, state }: {
  map: HrVectorMap
  cleanZone?: (rect: number[], revision: string) => Promise<unknown>
  cleanRoom?: (id: number, confirmedFloor: boolean) => Promise<unknown>
  state: HrState | null
}) {
  const layers = useRobo(s => s.layers)
  const [contour, setContour] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [center, setCenter] = useState([map.width / 2, map.height / 2])
  const [drawing, setDrawing] = useState(() => new URLSearchParams(location.search).has('zone'))
  const [points, setPoints] = useState<number[][]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [roomId, setRoomId] = useState<number | null>(null)
  const [confirmedFloor, setConfirmedFloor] = useState(false)
  const [sent, setSent] = useState<{name: string; at: number} | null>(null)
  const sending = useRef(false)
  const room = map.rooms.find(r => r.id === roomId)
  const saved = map.map_source === 'stored'
  const roomButtons = !!cleanRoom && canTargetRooms(map) && !drawing
  function selectRoom(id: number) {
    if (sending.current) return
    setRoomId(id); setConfirmedFloor(false); setMessage(''); setSent(null)
  }
  async function submitRoom() {
    if (!room || !roomButtons || !cleanRoom || (saved && !confirmedFloor) || sending.current) return
    sending.current = true
    setBusy(true); setMessage('')
    try {
      const at = Date.now() / 1000
      await cleanRoom(room.id, confirmedFloor)
      setSent({name: room.name, at}); setRoomId(null); setConfirmedFloor(false)
    } catch (e) { setMessage((e as Error).message) }
    finally { sending.current = false; setBusy(false) }
  }
  const roomActive = sent && state?.state === 'cleaning' && (state.last_update ?? 0) >= sent.at &&
    (state.mode === 'select_room' || state.raw?.status === 'select_room')
  const area = map.rooms.reduce((sum, room) => sum + (room.area_m2 || 0), 0)
  const scalePx = map.resolution_cm > 0 ? 200 / map.resolution_cm : 0
  const width = (map.width + 4) / zoom, height = (map.height + 4) / zoom
  const left = Math.max(-2, Math.min(map.width + 2 - width, center[0] - width / 2))
  const top = Math.max(-2, Math.min(map.height + 2 - height, center[1] - height / 2))
  const rect = points.length === 2 ? [Math.min(points[0][0], points[1][0]), Math.min(points[0][1], points[1][1]),
    Math.max(points[0][0], points[1][0]), Math.max(points[0][1], points[1][1])] : null
  function choose(event: MouseEvent<SVGSVGElement>) {
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix || busy) return
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    const x = Math.round(p.x), y = Math.round(p.y)
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return
    if (drawing && cleanZone) {
      setPoints(points.length === 1 ? [points[0], [x,y]] : [[x,y]])
      setMessage('')
    } else setCenter([x,y])
  }
  async function submit() {
    if (!cleanZone || !rect || !map.layout_revision || busy) return
    setBusy(true)
    try {
      await cleanZone(rect, map.layout_revision)
      setDrawing(false); setPoints([]); setMessage('Tuya hat den Zonenauftrag angenommen.')
    } catch (e) { setMessage((e as Error).message) }
    finally { setBusy(false) }
  }
  const walls = useMemo(() => map.walls.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join(''), [map.walls])
  // nur Saugstrecken zeichnen: Transferfahrten und Sprünge trennen die Linie
  const route = useMemo(() => cleanStretches(map.path ?? [], map.origin, JUMP_CM / (map.resolution_cm || 5)), [map.path, map.origin, map.resolution_cm])
  const live = !!map.route_info?.live
  return <figure className="rm-floor">
    <div className="rm-floor-head"><span className="rm-floor-kicker">OMEGA · WOHNUNGSPLAN</span><strong>{map.rooms.length} Räume <i /> {area.toLocaleString('de-DE', { maximumFractionDigits: 1 })} m²</strong><small>{map.map_source === 'realtime' ? 'Aktuelle Roboterkarte' : map.map_source === 'cached' ? 'Zuletzt geladene Karte' : 'Gespeicherte Etage · Tuya Cloud'}</small></div>
    <svg aria-label={`Wohnungskarte mit ${map.rooms.length} Räumen`} role={roomButtons ? "group" : "img"} onClick={choose} style={{cursor: drawing && cleanZone ? 'crosshair' : zoom > 1 ? 'pointer' : undefined}} viewBox={`${left} ${top} ${width} ${height}`}>
      <title>Roboterkarte mit {map.rooms.length} Räumen</title>
      <defs>
        <pattern id="rm-floor-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#9ab1c5" strokeOpacity=".10" strokeWidth=".16" /></pattern>
        <filter id="rm-floor-shadow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.3" /></filter>
        {colors.map((color, index) => <linearGradient key={color} id={`rm-floor-room-${index}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={color} /><stop offset="1" stopColor={color} stopOpacity=".68" /></linearGradient>)}
      </defs>
      <rect x={left} y={top} width={width} height={height} fill="url(#rm-floor-grid)" />
      <g fill="#000" opacity=".3" filter="url(#rm-floor-shadow)" transform="translate(0 1.7)">
        {map.rooms.map(room => <path key={room.id} fillRule="evenodd" d={room.rings.filter(r => r.length).map(r => 'M' + r.map(p => p.join(',')).join('L') + 'Z').join('')} />)}
      </g>
      {map.rooms.map((room, index) => <path key={room.id}
        role={roomButtons ? 'button' : undefined} tabIndex={roomButtons ? 0 : undefined}
        aria-label={roomButtons ? room.name + ' · ' + room.area_m2.toLocaleString('de-DE') + ' m² wählen' : undefined}
        aria-pressed={roomButtons ? roomId === room.id : undefined}
        onClick={roomButtons ? e => { e.stopPropagation(); selectRoom(room.id) } : undefined}
        onKeyDown={roomButtons ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectRoom(room.id) } } : undefined}
        fill={roomButtons && roomId === room.id ? '#61e6d4' : contour ? '#142738' : `url(#rm-floor-room-${index % colors.length})`} fillRule="evenodd" stroke="#e8f4f7" strokeOpacity=".48" strokeWidth=".35" strokeLinejoin="round"
        d={room.rings.filter(r => r.length).map(r => 'M' + r.map(p => p.join(',')).join('L') + 'Z').join('')} />)}
      <g pointerEvents="none">
      {layers.lidar && <path d={walls} fill={contour ? '#8fcbd5' : '#263d4f'} opacity=".93" />}
      {map.no_go_zones?.map((zone, i) => <polygon key={i} points={zone.px.map(p => p.join(',')).join(' ')} fill="#e85869" fillOpacity=".23" stroke="#dd4b61" strokeWidth=".9" strokeDasharray="2 1" />)}
      {map.virtual_walls?.map((wall, i) => <line key={i} x1={wall.px[0]} y1={wall.px[1]} x2={wall.px[2]} y2={wall.px[3]} stroke="#e85869" strokeWidth="1.4" strokeDasharray="2 1" />)}
      {layers.path && route.map((r, i) => <polyline key={i} points={r.map(p => p.join(',')).join(' ')}
        fill="none" stroke={live ? '#fff' : '#685875'} strokeWidth={live ? 1.1 : 0.8} strokeDasharray={live ? undefined : '1.8 1'} strokeLinejoin="round" />)}
      {map.charger_px && <g transform={`translate(${map.charger_px.join(' ')})`}><title>Ladestation</title>
        <circle r="3.4" fill="#123e37" stroke="#b7ffdc" strokeWidth=".7" /><path d="M.35-1.7l-1.45 2h.98l-.27 1.4L1.15-.48H.18z" fill="#b7ffdc" /></g>}
      {layers.labels && map.rooms.map(room => room.centroid && <g key={room.id} transform={`translate(${room.centroid.join(' ')})`} className="rm-floor-label">
        <text y="-.9" textAnchor="middle" fontSize="4" fontWeight="750" fill="#182d3b" stroke="#f3f7f7" strokeWidth="1.2" strokeLinejoin="round" paintOrder="stroke">{room.name}</text>
        <text y="3.6" textAnchor="middle" fontSize="2.7" fontWeight="650" fill="#254c5c" stroke="#f3f7f7" strokeWidth=".7" paintOrder="stroke">{room.area_m2.toLocaleString('de-DE', { maximumFractionDigits: 1 })} m²</text>
      </g>)}
      {live && map.robot_px && <circle cx={map.robot_px[0]} cy={map.robot_px[1]} r="2.3" fill="#148fa2" stroke="white" strokeWidth=".8"><title>Letzte gemeldete Position</title></circle>}
      {scalePx > 0 && scalePx <= width / 2 && <g transform={`translate(${left + 5} ${top + height - 5})`} className="rm-floor-scale"><path d={`M0 0V-1.2M0 0H${scalePx}M${scalePx} 0V-1.2`} fill="none" stroke="#bad7df" strokeWidth=".45" /><text x={scalePx / 2} y="-1.9" textAnchor="middle" fontSize="2.8" fill="#d9ecf0">2 m</text></g>}
      {points.length === 1 && <circle cx={points[0][0]} cy={points[0][1]} r="1.3" fill="white" stroke="#007987" strokeWidth=".6" />}
      {rect && <rect x={rect[0]} y={rect[1]} width={rect[2]-rect[0]} height={rect[3]-rect[1]} fill="#44eceb" fillOpacity=".28" stroke="#007987" strokeWidth="1" />}
      </g>
    </svg>
    <figcaption>{layers.path && !!map.path?.length ? live ? 'Aktuelle Fahrspur' : 'Gestrichelte Route: letzte Fahrt' : 'Grundriss aus dem Laserscan'}</figcaption>
    {roomButtons && <div className="rm-room-order">
      {room ? <>
        {saved && <label><input type="checkbox" checked={confirmedFloor} disabled={busy}
          onChange={e=>setConfirmedFloor(e.target.checked)}/> Staubi steht auf dieser Etage der letzten Fahrt.</label>}
        <button disabled={busy || (saved && !confirmedFloor)} onClick={submitRoom}>{busy ? 'Auftrag wird gesendet …' : room.name + ' reinigen'}</button>
      </> : !sent && <span>Raum auf der Karte antippen</span>}
    </div>}
    {sent && <small role="status">{roomActive ? 'Staubi meldet Raumreinigung.' : 'Raumauftrag an Tuya gesendet.'} Gewählt: {sent.name}.</small>}
    <div className="rm-map-tools">
      <button aria-pressed={contour} onClick={() => setContour(!contour)}>Kontur</button>
      <button aria-label="Karte verkleinern" disabled={zoom === 1} onClick={() => setZoom(zoom - 1)}>−</button>
      <button title="Gesamte Karte" onClick={() => setZoom(1)}>{zoom}×</button>
      <button aria-label="Karte vergrößern" disabled={zoom >= 4} onClick={() => setZoom(zoom + 1)}>+</button>
      {cleanZone && <button disabled={busy} aria-pressed={drawing} onClick={() => {setDrawing(!drawing);setPoints([]);setMessage('')}}>{drawing ? 'Abbrechen' : 'Zone wählen'}</button>}
      {cleanZone && drawing && rect && <button disabled={busy || rect[0] === rect[2] || rect[1] === rect[3]} onClick={submit}>Zone reinigen</button>}
    </div>
    {(message || drawing && cleanZone || zoom > 1) && <small role="status">{message || (drawing && cleanZone ? points.length === 0 ? 'Erste Ecke auf der Karte antippen.' : points.length === 1 ? 'Gegenüberliegende Ecke antippen.' : 'Ausgewählte Zone vor dem Start prüfen.' : 'Antippen verschiebt den Kartenausschnitt.')}</small>}
  </figure>
}
