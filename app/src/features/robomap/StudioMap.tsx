import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Box, Focus, Minus, Plus, RotateCw, Route, Tag } from 'lucide-react'
import type { HrVectorMap } from './homerun'
import type { RoboSim, V2 } from './model'
import { cameraFor, demoTrail, deviceTrail, outline, wallsFor, type Camera } from './studioGeometry'
import { Miniatures } from './StudioFurniture'

const PALETTE = ['#d7c2a8', '#b9c9b0', '#c4b8aa', '#acc2c1', '#ddcba9', '#acc9c9', '#a8b8c5', '#d2ada0', '#b5c3af']
export const swatch = (i: number) => PALETTE[i % PALETTE.length]

interface Props {
  sim: RoboSim
  map?: HrVectorMap
  selection: string[]
  choose?: (id: string) => void
  position: V2 | null
  heading?: number
  metres?: number
  active: boolean
}

const Materials = memo(function Materials() {
  return <defs>
    <linearGradient id="rs-linen" x2="0" y2="1"><stop stopColor="#fffcf6"/><stop offset="1" stopColor="#d7ccbc"/></linearGradient>
    <linearGradient id="rs-oak" x2=".3" y2="1"><stop stopColor="#b58b66"/><stop offset="1" stopColor="#8e6443"/></linearGradient>
    <linearGradient id="rs-light" x2=".45" y2="1"><stop stopColor="white" stopOpacity=".33"/><stop offset="1" stopColor="#574336" stopOpacity=".1"/></linearGradient>
    <linearGradient id="rs-porcelain" x2=".9" y2=".45"><stop stopColor="white"/><stop offset="1" stopColor="#ded9cc"/></linearGradient>
    <pattern id="rs-wood" patternUnits="userSpaceOnUse" width="168" height="48">
      <path d="M0 0H168M0 24H168M0 48H168M48 0V24M114 24V48" stroke="#58402b" strokeOpacity=".13" strokeWidth="1.25" fill="none"/>
      <rect width="168" height="24" fill="#ffffec" opacity=".055"/>
    </pattern>
    <pattern id="rs-stone" patternUnits="userSpaceOnUse" width="55" height="55">
      <path d="M0 55V0H55" stroke="white" strokeOpacity=".32" strokeWidth="3" fill="none"/>
    </pattern>
    <pattern id="rs-restricted" patternUnits="userSpaceOnUse" width="20" height="20" patternTransform="rotate(45)">
      <rect width="10" height="20" fill="#b23827" opacity=".4"/>
    </pattern>
    <filter id="rs-shadow" x="-35%" y="-35%" width="170%" height="170%"><feGaussianBlur stdDeviation="25"/></filter>
    <filter id="rs-occlusion" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="8"/></filter>
  </defs>
})

type StaticProps = Pick<Props, 'sim' | 'map' | 'selection' | 'choose'> & { camera: Camera }
const Floor = memo(function Floor({ sim, map, camera, selection, choose }: StaticProps) {
  const rooms = useMemo(() => sim.rooms.map(r => {
    const source = map?.rooms.find(room => String(room.id) === r.id)
    const res = map?.resolution_cm || 5
    const d = source ? source.rings.map(ring => outline(ring.map(([x, y]) => ({ x: x * res, y: y * res })))).join('') : outline(r.poly)
    return { ...r, d }
  }), [sim, map])
  const base = rooms.map(r => r.d).join('')
  return <>
    <g pointerEvents="none">
      <path d={base} transform={'translate(0 46) ' + camera.plane} filter="url(#rs-shadow)" fill="#000" opacity=".65"/>
      <path d={base} transform={`translate(0 ${camera.rise*22}) ${camera.plane}`} strokeWidth="8" strokeLinejoin="round" fill="#726b61" stroke="#726b61"/>
    </g>
    <g transform={camera.plane}>
      {rooms.map(r => {
        const picked = selection.includes(r.id)
        return <g key={r.id} fillRule="evenodd">
          <path d={r.d} className={choose ? 'rs-room' : undefined} fill={picked ? '#fac56f' : swatch(r.idx)}
            role={choose ? 'button' : undefined} tabIndex={choose ? 0 : undefined}
            aria-label={choose ? r.name + ' auf der Karte' : undefined} aria-pressed={choose ? picked : undefined}
            onClick={choose && (() => choose(r.id))}
            onKeyDown={choose && (e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(r.id) } })}>
            <title>{r.name + ' · ' + Math.round(r.area) + ' m²'}</title>
          </path>
          <g pointerEvents="none">
            <path d={r.d} fill={/bad|wc|küche|dusch/i.test(r.name) ? 'url(#rs-stone)' : 'url(#rs-wood)'} />
            <path d={r.d} fill="url(#rs-light)" stroke={picked ? '#e2982b' : '#fff7de'} strokeWidth={picked ? 9 : 2} />
            {selection.length > 0 && !picked && <path d={r.d} fill="#362d20" opacity=".26"/>}
          </g>
        </g>
      })}
      <g pointerEvents="none">
        {sim.carpets.map(item => <path key={item.id} d={outline(item.corners)} fill="#f3ead9" stroke="#c9bb9f" strokeWidth="6" opacity=".8"/>)}
        {(sim.zones ?? sim.live?.nogos ?? []).map((z,i) => <path key={i} d={outline(z.poly)} fill="url(#rs-restricted)" stroke="#b0422d" strokeWidth="4"/>)}
        {sim.live?.vwalls.map((line,i) => <path key={i} d={outline(line)} stroke="#b0422d" strokeWidth="6" />)}
      </g>
    </g>
  </>
})

const Structure = memo(function Structure({ sim, camera, dock }: { sim: RoboSim; camera: Camera; dock: boolean }) {
  const w = wallsFor(sim.walls, camera)
  return <g pointerEvents="none">
    <path d={w.shade} fill="#3c3028" opacity=".43" stroke="#3c3028" strokeWidth="15" filter="url(#rs-occlusion)" transform="translate(6 7)" />
    <Miniatures camera={camera} items={sim.furniture}/>
    <path d={w.left} fill="#7d7771"/>
    <path d={w.right} fill="#aca69b"/>
    <path d={w.caps} fill="url(#rs-porcelain)" stroke="#fff9ee" strokeWidth="1.25" strokeLinejoin="round"/>
    <path d={w.glass} fill="#9dbcc0" stroke="#ddf3ef" strokeWidth="2"/>
    {dock && <g transform={camera.matrix(sim.dock.c, Math.atan2(sim.dock.n.y, sim.dock.n.x) - Math.PI / 2, 20)}>
      <title>Ladestation</title>
      <rect x="-32" y="-25" width="64" height="50" rx="9" fill="#292927" stroke="#eee2c9" strokeWidth="3"/>
      <path d="M-21 7H21" stroke="#0f1210" strokeWidth="12"/>
      <path d="M-10 -10H10" stroke="#82e6c6" strokeWidth="4" strokeLinecap="round"/>
    </g>}
  </g>
})

const Names = memo(function Names({ camera, sim, selection, px }: Omit<StaticProps, 'choose' | 'map'> & { px: number }) {
  const used: { x: number; y: number; half: number }[] = []
  const ranked = sim.rooms.slice().sort((a,b) => Number(selection.includes(b.id)) - Number(selection.includes(a.id)) || b.area - a.area)
  return <g pointerEvents="none" textAnchor="middle" fontWeight="580" fontSize="12">
    {ranked.map(room => {
      const { x: anchor, y } = camera.at(room.label, 14)
      const n = selection.indexOf(room.id), chosen = n >= 0
      const label = (chosen ? (n + 1) + ' · ' : '') + (room.name.length > 19 ? room.name.slice(0, 17) + '…' : room.name)
      const half = label.length * 3.65 + 10
      const limit = camera.width/2 - (half+4)*px
      const x = Math.min(limit, Math.max(-limit, anchor))
      if (used.some(tag => Math.abs(tag.x - x) < (tag.half + half + 2)*px && Math.abs(tag.y - y) < 27*px)) return null
      used.push({ x, y, half })
      return <g key={room.id} transform={`translate(${x} ${y}) scale(${px})`}>
        <rect x={-half} y="-12" width={2*half} height="24" rx="8" fill={chosen ? '#3d2c19' : '#242622'} fillOpacity={chosen ? .97 : .85} stroke={chosen ? '#ffd78e' : '#ffeccf77'}/>
        <text y="4" fill={chosen ? '#ffda94' : '#fffdf7'}>{label}</text>
      </g>
    })}
  </g>
})

const origin = { x: 0, y: 0 }
export function StudioMap({ sim, map, selection, choose, position, heading = 0, metres, active }: Props) {
  const [turn, setTurn] = useState(0)
  const [flat, setFlat] = useState(false)
  const [labels, setLabels] = useState(true)
  const [route, setRoute] = useState(true)
  const [zoom, setZoom] = useState(1)
  const [center, setCenter] = useState(origin)
  const svg = useRef<SVGSVGElement>(null)
  const pan = useRef<{ start: V2; center: V2 } | null>(null)
  const moved = useRef(false)
  const [size, setSize] = useState({ width: 900, height: 640 })
  useEffect(() => {
    if (!svg.current) return
    const observer = new ResizeObserver(([{ contentRect }]) => setSize(contentRect))
    observer.observe(svg.current)
    return () => observer.disconnect()
  }, [])
  const camera = useMemo(() => cameraFor(sim.grid, turn, flat), [sim.grid, turn, flat])
  const path = useMemo(() => map ? deviceTrail(map) : demoTrail(sim), [map, sim])
  const width = camera.width / zoom, height = camera.height / zoom
  const px = Math.max(width / Math.max(1,size.width), height / Math.max(1,size.height))
  const clamp = (n: number, max: number) => Math.min(max, Math.max(-max, n))
  const fix = (p: V2, z: number) => ({ x: clamp(p.x, camera.width*(1-1/z)/2), y: clamp(p.y, camera.height*(1-1/z)/2) })
  function move(e: PointerEvent<SVGSVGElement>) {
    if (!pan.current || zoom <= 1) return
    const dx = e.clientX - pan.current.start.x, dy = e.clientY - pan.current.start.y
    if (!moved.current && Math.hypot(dx, dy) < 5) return
    moved.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    setCenter(fix({ x: pan.current.center.x - dx * px, y: pan.current.center.y - dy * px }, zoom))
  }
  function magnify(z: number) { setZoom(z); setCenter(fix(center,z)) }
  const pos = position ? camera.at(position, 12) : null
  const labelScale = Math.min(px, camera.width/460)
  const dash = metres === undefined ? undefined : `${metres} ${sim.pathLen + 1}`
  return <div className="rs-model">
    <svg ref={svg} aria-label={flat ? 'Roboterkarte in Draufsicht' : 'Räumliche Roboterkarte'} role="group"
      viewBox={`${center.x-width/2} ${center.y-height/2-camera.rise*10} ${width} ${height}`}
      style={{ touchAction: zoom > 1 ? 'none' : 'manipulation', cursor: zoom > 1 ? 'grab' : undefined }}
      onPointerDown={e => { moved.current = false; pan.current = { start: { x: e.clientX, y: e.clientY }, center } }}
      onPointerMove={move} onPointerUp={() => { pan.current = null }} onPointerCancel={() => { pan.current = null }}
      onClickCapture={e => { if (moved.current && e.detail > 0) e.stopPropagation() }}>
      <Materials />
      <Floor sim={sim} map={map} camera={camera} selection={selection} choose={choose}/>
      {route && path && <g transform={camera.plane} pointerEvents="none" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {metres !== undefined && metres > 0 && <path d={path} pathLength={sim.pathLen} strokeDasharray={dash} stroke="#fff8d5" strokeWidth="16" opacity=".64"/>}
        {(metres === undefined || metres > 0) && <path d={path} pathLength={map ? undefined : sim.pathLen} strokeDasharray={map && !map.route_info?.live ? '9 6' : dash} stroke="#206e67" strokeWidth="4.3" />}
      </g>}
      <Structure sim={sim} camera={camera} dock={!map || !!map.charger_px}/>
      {labels && <Names sim={sim} camera={camera} selection={selection} px={labelScale}/>}
      {pos && <g transform={`translate(${pos.x} ${pos.y}) scale(${Math.max(1, labelScale*.48)})`} pointerEvents="none">
        <title>{map ? 'Gemeldete Roboterposition' : 'Simulierte Position'}</title>
        <circle r="39" fill="#277c71" opacity=".18"/>
        <circle className={active ? 'rs-pulse' : ''} r="32" fill="none" stroke="#226f61" strokeWidth="2"/>
        <ellipse rx="23" ry="20" cy="5" fill="#423839" opacity=".52"/>
        <circle r="22" fill="url(#rs-porcelain)" stroke="#1b3939" strokeWidth="3"/>
        <circle r="12" fill="#243d3c" stroke="#b0a694" strokeWidth="2"/>
        <circle r="6.5" fill="#75d9bc" />
        {!map && <path d="M16 -5L18 0L16 5" transform={`rotate(${(camera.bearing+heading)*180/Math.PI})`} fill="none" stroke="#344945" strokeWidth="3"/>}
      </g>}
    </svg>
    <div className="rs-tools" role="group" aria-label="Kartenansicht">
      <button title="Räumliche Karte" aria-pressed={!flat} onClick={() => { setFlat(false); setCenter(origin) }}><Box size={15}/>3D</button>
      <button title="Draufsicht" aria-pressed={flat} onClick={() => { setFlat(true); setCenter(origin) }}>2D</button>
      <i />
      <button title="Karte drehen" aria-label="Karte drehen" onClick={() => { setTurn((turn+1)%4); setCenter(origin) }}><RotateCw/></button>
      <button title="Raumnamen" aria-label="Raumnamen" aria-pressed={labels} onClick={() => setLabels(!labels)}><Tag/></button>
      <button title="Fahrspur" aria-label="Fahrspur" aria-pressed={route} onClick={() => setRoute(!route)}><Route/></button>
      <i />
      <button title="Verkleinern" aria-label="Karte verkleinern" disabled={zoom === 1} onClick={() => magnify(zoom-.5)}><Minus/></button>
      <button title="Karte einpassen" aria-label="Karte einpassen" onClick={() => { magnify(1); setTurn(0) }}><Focus/></button>
      <button title="Vergrößern" aria-label="Karte vergrößern" disabled={zoom >= 4} onClick={() => magnify(zoom+.5)}><Plus/></button>
    </div>
  </div>
}
