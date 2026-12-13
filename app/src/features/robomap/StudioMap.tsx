import { useSelectionMotion } from '@/ui/useSelectionMotion'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Focus, Minus, Plus, RotateCw, Route, Tag } from 'lucide-react'
import type { HrVectorMap } from './homerun'
import { ROBOT_R, type RoboSim, type V2 } from './model'
import { cameraAt, demoRuns, deviceTrail, viewFor, wallChunks, type Camera, type TrailRun } from './studioGeometry'
import { useMapZoom } from './useMapZoom'
import { labelAnchors, scanChunks } from './studioScan'
import { Materials, Floor, Structure, zonesOf } from './StudioModel'
export { swatch } from './StudioModel'

interface Props {
  sim: RoboSim
  map?: HrVectorMap
  selection: string[]
  choose?: (id: string) => void
  position: V2 | null
  heading?: number
  metres?: number
  active: boolean
  liveTrail?: boolean
  /** The robot sits on its charging contacts. */
  charging?: boolean
  /** Rooms whose cleaning is complete in the current run. */
  done?: string[]
  /** Short notice while the map is recalculated. */
  busy?: string
}

const area = (m2: number) => Math.round(m2) + ' m²'
const centred = [[0, 0]]
const compactOffsets = [...centred, [-8, 0], [8, 0], [0, -6], [0, 6], [-10,-6], [10,-6], [-10,6], [10,6]]
type Spot = { x: number; y: number; half: number }

const Names = memo(function Names({ camera, sim, selection, done, px, zones, compact, station }: Pick<Props, 'sim' | 'selection'> & {
  station: V2 | null
  camera: Camera; px: number; done: string[]; zones: { label: string; c: V2; kind: 'nogo' | 'nomop'; span: number }[]; compact: boolean
}) {
  const anchors = useMemo(() => labelAnchors(sim), [sim])
  const used: Spot[] = station ? [{ ...station, half: 22 }, { ...dockMarker(station, px), half: 13 }] : []
  const free = (x: number, y: number, half: number) => !used.some(t => Math.abs(t.x - x) < (t.half + half + 4) * px && Math.abs(t.y - y) < 30 * px)
  const ranked = sim.rooms.slice().sort((a,b) => Number(selection.includes(b.id)) - Number(selection.includes(a.id)) || b.area - a.area)
  const rooms = ranked.map(room => {
    const n = selection.indexOf(room.id), chosen = n >= 0, finished = done.includes(room.id)
    const name = room.name.length > 19 ? room.name.slice(0, 17) + '…' : room.name
    const lead = chosen || finished ? 22 : 0
    const place = (size: string) => {
      const half = (name.length * 7.1 + size.length * 5.6 + (size ? 30 : 22) + lead) / 2
      const limit = Math.max(0, camera.width/2 - (half+4)*px)
      // Only after trying every centred position may a compact tag shift
      // slightly. Its original room point stays inside the label.
      for (const [dx, dy] of compact ? compactOffsets : centred) {
        for (const point of anchors[room.idx]) {
          const anchor = camera.at(point, 10)
          const x = Math.min(limit, Math.max(-limit, anchor.x + dx * px)), y = anchor.y + dy * px
          if (free(x, y, half)) return { x, y, half, size }
        }
      }
    }
    const spot = (!compact && place(area(room.area))) || place('')
    if (!spot) return null
    const { x, y, half, size } = spot
    used.push(spot)
    const left = -half + 12 + lead
    return <g key={room.id} transform={`translate(${x} ${y}) scale(${px})`} className="rs-tag" data-chosen={chosen}
      data-room={room.id}>
      <rect x={-half} y="-14" width={2*half} height="28" rx="14" fill={chosen ? 'url(#rs-gold)' : '#1c1e1b'} fillOpacity={chosen ? 1 : .9}
        stroke={chosen ? '#fff1cc' : '#ffffff'} strokeOpacity={chosen ? .9 : .16}/>
      {chosen && <><circle cx={-half + 15} r="9.5" fill="#2a251b"/><text x={-half + 15} y="4" textAnchor="middle" fontSize="11" fontWeight="700" fill="#f6dfa7">{n + 1}</text></>}
      {!chosen && finished && <><circle cx={-half + 15} r="9" fill="#9fd8b4"/><path d={`M${-half + 10.5} 0.5l3 3 6-6.5`} stroke="#183326" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round"/></>}
      <text x={left} y="4.5" fontSize="12.5" fontWeight="620" letterSpacing="-.1" fill={chosen ? '#2a251b' : '#fbf7ec'}>{name}
        {size && <tspan dx="6" fontSize="10.5" fontWeight="520" fill={chosen ? '#5a4a2c' : '#b8b3a6'}>{size}</tspan>}</text>
    </g>
  })
  const chips = zones.map((z, i) => {
    const { x, y } = camera.at(z.c, 4)
    const half = z.label.length * 3.2 + 16
    if (z.span / px < 2 * half + 12 || !free(x, y, half)) return null
    used.push({ x, y, half })
    const tone = z.kind === 'nomop' ? '#5aa9d1' : '#e2694d'
    return <g key={'z' + i} transform={`translate(${x} ${y}) scale(${px})`}>
      <rect x={-half} y="-10" width={2*half} height="20" rx="10" fill="#1c1e1b" fillOpacity=".86" stroke={tone} strokeOpacity=".7"/>
      <circle cx={-half + 10} r="3.5" fill={tone}/>
      <text x={-half + 18} y="3.5" fontSize="10" fontWeight="600" fill="#f4ede0">{z.label}</text>
    </g>
  })
  return <g pointerEvents="none" fontFamily="inherit">{rooms}{chips}</g>
})

// The measured parking point can sit directly under the puck. Keep a linked
// marker above the model, even when the tower faces away from the viewer.
function dockMarker(p: V2, px: number) {
  return { x: p.x + 28 * px, y: p.y + (p.y > 0 ? 23 : -27) * px }
}

function StationPin({ at, px }: { at: V2; px: number }) {
  const marker = dockMarker(at, px)
  return <g className="rs-station-pin" transform={`translate(${marker.x} ${marker.y}) scale(${px})`}>
    <path d={`M0 0L${(at.x-marker.x)/px} ${(at.y-marker.y)/px}`} stroke="#ffe2a2" strokeWidth="1.6"/>
    <rect x="-11" y="-11" width="22" height="22" rx="7" stroke="#ffe2a2" strokeWidth="1.6" fill="#222520"/>
    <path d="M1 -7L-5 1H-1L-2 7L5 -1H1Z" fill="#ffe2a2" stroke="#ffe2a2" strokeLinejoin="round"/>
  </g>
}

/** The XU7100 as a small porcelain puck: contact shadow, body, LiDAR turret, heading and a status halo. */
function Robot({ camera, at, heading, active, live, scale }: { camera: Camera; at: V2; heading?: number; active: boolean; live: boolean; scale: number }) {
  const p = camera.at(at)
  const rot = heading ?? 0
  const known = heading !== undefined
  const lift = (z: number) => camera.matrix(at, rot, z)
  return <g transform={`translate(${p.x} ${p.y}) scale(${scale}) translate(${-p.x} ${-p.y})`} pointerEvents="none" className="rs-robot">
    <title>{live ? 'Gemeldete Roboterposition' : 'Simulierte Position'}</title>
    <g transform={lift(0)}>
      <circle r="34" fill="url(#rs-halo)"/>
      <circle className={active ? 'rs-pulse' : undefined} r="27" fill="none" stroke="#8be3c8" strokeOpacity=".7" strokeWidth="1.6"/>
      <circle r={ROBOT_R + 4} cy="2" fill="url(#rs-contact)"/>
      <circle r={ROBOT_R} fill="#2f3330"/>
    </g>
    <g transform={lift(9)}>
      <circle r={ROBOT_R} fill="url(#rs-porcelain)" stroke="#cdc4b2" strokeWidth="1.2"/>
      {known && <path d={`M${ROBOT_R * .55} ${-ROBOT_R * .84}A${ROBOT_R} ${ROBOT_R} 0 0 1 ${ROBOT_R * .55} ${ROBOT_R * .84}`} fill="none" stroke="#8f8778" strokeWidth="2.6"/>}
      <circle r={ROBOT_R * .62} fill="none" stroke="#e6dece" strokeWidth=".8"/>
    </g>
    <g transform={lift(14)}>
      <circle cx={known ? -2.5 : 0} r="6.6" fill="#262b29" stroke="url(#rs-brass)" strokeWidth="1.6"/>
      <circle cx={known ? -2.5 : 0} r="2" fill={active ? '#8be3c8' : '#f1cf86'}/>
      {known && <path d="M10 -3.2L13.4 0L10 3.2" fill="none" stroke="#c79a4f" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>}
    </g>
  </g>
}

function Trail({ runs, metres, faded, plan }: { runs: TrailRun[]; metres?: number; faded: boolean; plan: boolean }) {
  // Everything before the current run is complete; only the current one is cut with a dash.
  const reached = metres === undefined ? runs.length : runs.findIndex(r => r.s1 > metres)
  const k = reached < 0 ? runs.length : reached
  const doneClean = useMemo(() => runs.slice(0, k).filter(r => r.clean).map(r => r.d).join(''), [runs, k])
  const doneMove = useMemo(() => runs.slice(0, k).filter(r => !r.clean).map(r => r.d).join(''), [runs, k])
  const planned = useMemo(() => plan ? runs.filter(r => r.clean).map(r => r.d).join('') : '', [runs, plan])
  const now = metres !== undefined && k < runs.length && metres > runs[k].s0 ? runs[k] : null
  const cut = now && metres !== undefined ? { pathLength: Math.max(1, now.s1 - now.s0), strokeDasharray: `${metres - now.s0} ${now.s1 - now.s0 + 1}` } : {}
  return <g fill="none" strokeLinecap="round" strokeLinejoin="round">
    {planned && <path d={planned} stroke="#f0d9a6" strokeWidth="1.5" opacity=".42" className="rs-plan"/>}
    <g opacity={faded ? .76 : 1}>
      <path d={doneClean} stroke="#fff3d6" strokeWidth="20" opacity=".3"/>
      {now?.clean && <path d={now.d} {...cut} stroke="#fff3d6" strokeWidth="20" opacity=".3"/>}
      <path d={doneMove} stroke="#f7f3e8" strokeWidth="2.2" strokeDasharray="0.1 8" opacity=".6"/>
      {now && !now.clean && <path d={now.d} pathLength={cut.pathLength} strokeDasharray={metres !== undefined ? `${Math.max(0, metres - now.s0)} ${now.s1 - now.s0 + 1}` : undefined} stroke="#f7f3e8" strokeWidth="2.2" opacity=".6"/>}
      {faded && <path d={doneClean} stroke="#70542a" opacity=".52" strokeWidth="3.6" strokeDasharray="9 6"/>}
      <path d={doneClean} stroke={faded ? '#ffde94' : '#dcb56b'} strokeWidth="2.2" strokeDasharray={faded ? '9 6' : undefined}/>
      {now?.clean && <path d={now.d} {...cut} stroke="#dcb56b" strokeWidth="2.2"/>}
    </g>
  </g>
}

/** Respect the system setting and skip animation during server rendering. */
const still = () => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches

function useView(turn: number, flat: boolean) {
  const target = viewFor(turn, flat)
  const [view, setView] = useState(target)
  const live = useRef(view)
  useEffect(() => {
    const from = live.current, to = viewFor(turn, flat)
    if (still() || (from.bearing === to.bearing && from.elevation === to.elevation)) { live.current = to; setView(to); return }
    let frame = 0
    const start = performance.now(), ms = 720
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms), e = t < .5 ? 4*t*t*t : 1 - (-2*t + 2) ** 3 / 2
      const v = { bearing: from.bearing + (to.bearing - from.bearing) * e, elevation: from.elevation + (to.elevation - from.elevation) * e }
      live.current = v; setView(v)
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [turn, flat])
  return view
}

export function StudioMap({ sim, map, selection, choose, position, heading, metres, active, liveTrail = false, charging = false, done = [], busy }: Props) {
  const [turn, setTurn] = useState(0)
  const [flat, setFlat] = useState(false)
  const projection = useSelectionMotion<HTMLDivElement>(flat)
  const [labels, setLabels] = useState(true)
  const [route, setRoute] = useState(true)
  const stage = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 900, height: 640 })
  useEffect(() => {
    if (!stage.current) return
    const observer = new ResizeObserver(([{ contentRect }]) => setSize(contentRect))
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [])
  const view = useView(turn, flat)
  const camera = useMemo(() => cameraAt(sim.grid, view.bearing, view.elevation), [sim.grid, view])
  const chunks = useMemo(() => map ? scanChunks(map, sim.rooms) : wallChunks(sim.walls, sim.rooms), [map, sim])
  const runs = useMemo<TrailRun[]>(() => {
    if (!map) return demoRuns(sim)
    const d = deviceTrail(map)
    return d ? [{ clean: true, s0: 0, s1: 0, d }] : []
  }, [map, sim])
  const zones = useMemo(() => zonesOf(sim).areas.map(z => {
    const xs = z.poly.map(p => p.x), ys = z.poly.map(p => p.y)
    const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
    return { kind: z.kind, c, span: Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)), label: z.kind === 'nomop' ? 'Kein Wischen' : 'Sperrzone' }
  }), [sim])
  const fences = useMemo(() => zonesOf(sim).fences.length, [sim])
  // The route is only a plan while it still matches the rooms the user picked.
  const order = sim.plan?.custom ? sim.plan.order : []
  const matches = order.length === selection.length && order.every((id, i) => id === selection[i])
  const planned = !map && matches && (metres === undefined || metres <= 0 || metres < sim.pathLen) && runs.some(r => r.clean)
  const { zoom, px, box, zoomBy, reset, recenter, moved, events } = useMapZoom(camera, size)
  const labelScale = Math.min(px, camera.width / (map ? 355 : 410))
  const travelled = metres === undefined || metres > 0
  const dock = !map || !!map.charger_px
  const station = useMemo(() => dock ? camera.at(sim.dock.robot) : null, [camera, sim, dock])
  const legend = [
    route && travelled && runs.length > 0 && ['clean', map && !liveTrail ? 'Letzte Fahrt' : 'Gereinigt'],
    route && planned && ['plan', 'Geplante Bahnen'],
    zones.some(z => z.kind === 'nogo') && ['nogo', 'Sperrzone'],
    zones.some(z => z.kind === 'nomop') && ['nomop', 'Kein Wischen'],
    fences > 0 && ['fence', 'Virtuelle Wand'],
    dock && ['dock', 'Station'],
  ].filter(Boolean) as [string, string][]
  return <div className="rs-model">
    <div ref={stage} className="rs-stage" role="group" aria-label={flat ? 'Roboterkarte in Draufsicht' : 'Räumliche Roboterkarte'}
      tabIndex={0} aria-describedby="rs-instructions" style={{ cursor: zoom > 1 ? 'grab' : undefined }}
      {...events} onClickCapture={e => {
        if (!e.detail) return
        if (moved.current) { e.stopPropagation(); return }
        // A label can straddle two rooms or a hole. Honour its identity on tap.
        if (choose && labels) for (const tag of e.currentTarget.querySelectorAll<SVGGElement>('.rs-tag')) {
          const r = tag.getBoundingClientRect()
          if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
            e.stopPropagation()
            choose(tag.dataset.room!)
            break
          }
        }
      }}>
      <span className="rs-sr" id="rs-instructions">Mit Plus und Minus zoomen, mit Pfeiltasten verschieben. Null passt die Karte ein.</span>
      {/* Static layers are painted once; only the trail and robot layers change while the robot drives. */}
      <svg viewBox={box} className="rs-layer" aria-hidden={choose ? undefined : true}>
        <Materials />
        <Floor sim={sim} map={map} camera={camera} selection={selection} choose={choose}/>
      </svg>
      {route && <svg viewBox={box} className="rs-layer rs-over" aria-hidden="true">
        <g transform={camera.plane}><Trail runs={runs} metres={map ? undefined : metres} faded={!!map && !liveTrail} plan={planned}/></g>
      </svg>}
      <svg viewBox={box} className="rs-layer rs-over" aria-hidden="true">
        <Structure sim={sim} chunks={chunks} camera={camera} dock={dock} charging={charging} scale={Math.max(1, 13 * labelScale / 17)}/>
      </svg>
      <svg viewBox={box} className="rs-layer rs-over" aria-hidden="true">
        {labels && <Names sim={sim} camera={camera} selection={selection} done={done} px={labelScale} zones={zones} compact={size.width < 560} station={station}/>}
        {station && map && <StationPin at={station} px={labelScale}/>}
        {position && <Robot camera={camera} at={position} heading={map ? undefined : heading} active={active} live={!!map}
          scale={Math.max(1, 16 * labelScale / ROBOT_R)}/>}
      </svg>
    </div>
    {busy && <p className="rs-busy" role="status">{busy}</p>}
    {legend.length > 0 && <ul className="rs-legend" aria-label="Legende">
      {legend.map(([kind, text]) => <li key={kind}><i data-kind={kind} aria-hidden>{kind === 'dock' && map ? 'ϟ' : null}</i>{text}</li>)}
    </ul>}
    <div ref={projection} className="rs-tools ui-selection" role="group" aria-label="Kartenansicht">
      <button title="Räumliche Karte" aria-pressed={!flat} onClick={() => { setFlat(false); recenter() }}><Box size={15}/>3D</button>
      <button title="Draufsicht" aria-pressed={flat} onClick={() => { setFlat(true); recenter() }}>2D</button>
      <i />
      <button title="Karte drehen" aria-label="Karte drehen" onClick={() => { setTurn(turn+1); recenter() }}><RotateCw/></button>
      <button title="Raumnamen" aria-label="Raumnamen" aria-pressed={labels} onClick={() => setLabels(!labels)}><Tag/></button>
      <button title="Fahrspur" aria-label="Fahrspur" aria-pressed={route} onClick={() => setRoute(!route)}><Route/></button>
      <i />
      <button title="Verkleinern" aria-label="Karte verkleinern" disabled={zoom === 1} onClick={() => zoomBy(-.5)}><Minus/></button>
      <button title="Karte einpassen" aria-label="Karte einpassen" onClick={() => { reset(); setTurn(Math.round(turn / 4) * 4) }}><Focus/></button>
      <button title="Vergrößern" aria-label="Karte vergrößern" disabled={zoom >= 4} onClick={() => zoomBy(.5)}><Plus/></button>
    </div>
  </div>
}
