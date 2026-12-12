import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Box, Focus, Minus, Plus, RotateCw, Route, Tag } from 'lucide-react'
import type { HrVectorMap } from './homerun'
import type { RoboSim, V2 } from './model'
import { cameraFor, demoTrail, deviceTrail, type Camera } from './studioGeometry'
import { Materials, Floor, Structure } from './StudioModel'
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
}

const Names = memo(function Names({ camera, sim, selection, px }: Pick<Props, 'sim' | 'selection'> & { camera: Camera; px: number }) {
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
