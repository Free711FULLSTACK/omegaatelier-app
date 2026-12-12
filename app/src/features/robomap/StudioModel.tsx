import { memo, useMemo, type CSSProperties, type ReactNode } from 'react'
import type { HrVectorMap } from './homerun'
import type { MapFurniture, RoboSim, V2 } from './model'
import { outline, wallFootprint, wallShape, type Camera, type WallChunk } from './studioGeometry'
import { FurniturePiece, FurnitureShadows } from './StudioFurniture'

const PALETTE = ['#e1ba91', '#86b4ad', '#bb9f86', '#96bcd0', '#edd2a4', '#91babe', '#b0bace', '#c89c87', '#a9bd9b']
export const swatch = (i: number) => PALETTE[i % PALETTE.length]

export const Materials = memo(function Materials() {
  return <defs>
    <linearGradient id="rs-linen" x2="0" y2="1"><stop stopColor="#fffcf6"/><stop offset="1" stopColor="#d7ccbc"/></linearGradient>
    <linearGradient id="rs-oak" x2=".3" y2="1"><stop stopColor="#b58b66"/><stop offset="1" stopColor="#8e6443"/></linearGradient>
    <linearGradient id="rs-light" x2=".45" y2="1"><stop stopColor="white" stopOpacity=".47"/><stop offset="1" stopColor="#261d15" stopOpacity=".18"/></linearGradient>
    <linearGradient id="rs-sun" x1="0" y1="0" x2="1" y2="1">
      <stop stopColor="#fff6dc" stopOpacity=".16"/><stop offset=".55" stopColor="#fff6dc" stopOpacity="0"/><stop offset="1" stopColor="#0d0a06" stopOpacity=".2"/>
    </linearGradient>
    <linearGradient id="rs-porcelain" x2=".9" y2=".45"><stop stopColor="white"/><stop offset="1" stopColor="#ded9cc"/></linearGradient>
    <linearGradient id="rs-brass" x2=".95" y2=".2">
      <stop stopColor="#b2976a"/><stop offset=".35" stopColor="#ffe6aa"/><stop offset=".78" stopColor="#957859"/><stop offset="1" stopColor="#ead4a6"/>
    </linearGradient>
    <linearGradient id="rs-gold" x2="0" y2="1"><stop stopColor="#f8e2ad"/><stop offset="1" stopColor="#d9b572"/></linearGradient>
    <linearGradient id="rs-plinth" x2="1" y2=".3">
      <stop stopColor="#525550"/><stop offset=".5" stopColor="#27312d"/><stop offset="1" stopColor="#151f1c"/>
    </linearGradient>
    <linearGradient id="rs-face" x2=".18" y2="1">
      <stop stopColor="#e2d8c9"/><stop offset=".54" stopColor="#b7a999"/><stop offset="1" stopColor="#8a7f73"/>
    </linearGradient>
    <linearGradient id="rs-end" x2=".5" y2="1">
      <stop stopColor="#ab9e91"/><stop offset="1" stopColor="#5a5450"/>
    </linearGradient>
    <linearGradient id="rs-graphite" x2=".4" y2="1"><stop stopColor="#4a4f4a"/><stop offset="1" stopColor="#1f2421"/></linearGradient>
    <linearGradient id="rs-upholstery" x2="0" y2="1">
      <stop stopColor="#a1c9bd"/><stop offset=".42" stopColor="#80aea6"/><stop offset="1" stopColor="#457970"/>
    </linearGradient>
    <radialGradient id="rs-ceramic" cx=".35" cy=".2" r=".8">
      <stop stopColor="#fff"/><stop offset=".6" stopColor="#faf8ef"/><stop offset="1" stopColor="#bdbab1"/>
    </radialGradient>
    <radialGradient id="rs-contact"><stop stopColor="#0b0806" stopOpacity=".55"/><stop offset=".62" stopColor="#0b0806" stopOpacity=".28"/><stop offset="1" stopColor="#0b0806" stopOpacity="0"/></radialGradient>
    <radialGradient id="rs-halo"><stop stopColor="#8be3c8" stopOpacity=".32"/><stop offset="1" stopColor="#8be3c8" stopOpacity="0"/></radialGradient>
    <pattern id="rs-pane" patternUnits="userSpaceOnUse" width="93" height="93" patternTransform="rotate(32)">
      <rect width="93" height="93" fill="#699493"/>
      <path d="M4 0v93M48 0v93" stroke="#bce2db" strokeOpacity=".54" strokeWidth="21"/>
      <path d="M66 0v93" stroke="#e9fff9" strokeOpacity=".48" strokeWidth="5"/>
    </pattern>
    <pattern id="rs-weave" patternUnits="userSpaceOnUse" width="12" height="12">
      <rect width="12" height="12" fill="#f3e7d3"/>
      <path d="M0 0L6 6 12 0M0 6L6 12 12 6" fill="none" stroke="#987555" strokeWidth="2" opacity=".35"/>
    </pattern>
    <pattern id="rs-wood" patternUnits="userSpaceOnUse" width="168" height="48">
      <path d="M0 0H168M0 24H168M0 48H168M48 0V24M114 24V48" stroke="#58402b" strokeOpacity=".22" strokeWidth="1.5" fill="none"/>
      <rect width="168" height="24" fill="#ffffec" opacity=".055"/>
    </pattern>
    <pattern id="rs-stone" patternUnits="userSpaceOnUse" width="55" height="55">
      <path d="M0 55V0H55" stroke="white" strokeOpacity=".32" strokeWidth="3" fill="none"/>
    </pattern>
    <pattern id="rs-dry" patternUnits="userSpaceOnUse" width="26" height="26">
      <rect width="26" height="26" fill="#2f7fa6" fillOpacity=".16"/>
      <path d="M13 6c3 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.5 2-5 5-9z" fill="#2f7fa6" fillOpacity=".5"/>
    </pattern>
    <pattern id="rs-restricted" patternUnits="userSpaceOnUse" width="18" height="18" patternTransform="rotate(45)">
      <rect width="18" height="18" fill="#c4432c" fillOpacity=".14"/>
      <rect width="7" height="18" fill="#c4432c" fillOpacity=".42"/>
    </pattern>
    <filter id="rs-shadow" x="-35%" y="-35%" width="170%" height="170%"><feGaussianBlur stdDeviation="25"/></filter>
    <filter id="rs-occlusion" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="8"/></filter>
  </defs>
})

/** Restricted areas from the demo plan or the device. */
export interface Zone { kind: 'nogo' | 'nomop'; poly: V2[] }
export function zonesOf(sim: RoboSim): { areas: Zone[]; fences: [V2, V2][] } {
  const areas: Zone[] = [], fences: [V2, V2][] = []
  for (const z of sim.zones ?? []) {
    if (z.kind === 'vwall') { if (z.a && z.b) fences.push([z.a, z.b]) }
    else if (z.poly.length > 2) areas.push({ kind: z.kind, poly: z.poly })
  }
  if (!sim.zones) for (const z of sim.live?.nogos ?? []) if (z.poly.length > 2) areas.push({ kind: z.mop ? 'nomop' : 'nogo', poly: z.poly })
  for (const line of sim.live?.vwalls ?? []) fences.push(line)
  return { areas, fences }
}

interface StaticProps {
  sim: RoboSim
  map?: HrVectorMap
  camera: Camera
  selection: string[]
  choose?: (id: string) => void
}
export const Floor = memo(function Floor({ sim, map, camera, selection, choose }: StaticProps) {
  const rooms = useMemo(() => sim.rooms.map(r => {
    const source = map?.rooms.find(room => String(room.id) === r.id)
    const res = map?.resolution_cm || 5
    const d = source ? source.rings.map(ring => outline(ring.map(([x, y]) => ({ x: x * res, y: y * res })))).join('') : outline(r.poly)
    return { ...r, d }
  }), [sim, map])
  const { areas, fences } = useMemo(() => zonesOf(sim), [sim])
  const base = rooms.map(r => r.d).join('')
  const any = selection.length > 0
  return <>
    <g pointerEvents="none" strokeLinejoin="round" fillRule="evenodd">
      <path d={base} transform={`translate(0 ${camera.rise*72}) ${camera.plane}`} filter="url(#rs-shadow)" fill="#000" stroke="#000" strokeWidth="26" opacity=".74"/>
      {camera.rise > .01 && [[46, 'rs-plinth'], [28, 'rs-brass'], [23, 'rs-plinth'], [8, 'rs-end']].map(([z, material]) =>
        <path key={z} d={base} transform={`translate(0 ${camera.rise * Number(z)}) ${camera.plane}`}
          strokeWidth="30" fill={`url(#${material})`} stroke={`url(#${material})`}/>)}
    </g>
    <g transform={camera.plane}>
      {rooms.map(r => {
        const picked = selection.includes(r.id)
        const color = swatch(r.idx)
        return <g key={r.id} fillRule="evenodd">
          <path d={r.d} className={choose ? 'rs-room' : undefined} fill={color} style={{ '--rs-c': color } as CSSProperties}
            role={choose ? 'button' : undefined} tabIndex={choose ? 0 : undefined}
            aria-label={choose ? r.name + ' auf der Karte' : undefined} aria-pressed={choose ? picked : undefined}
            onClick={choose && (() => choose(r.id))}
            onKeyDown={choose && (e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(r.id) } })}>
            <title>{r.name + ' · ' + Math.round(r.area) + ' m²'}</title>
          </path>
          <g pointerEvents="none">
            <path d={r.d} fill={/bad|wc|küche|dusch/i.test(r.name) ? 'url(#rs-stone)' : 'url(#rs-wood)'} />
            <path d={r.d} fill="url(#rs-light)" stroke="#fff7de" strokeOpacity=".8" strokeWidth="2" strokeLinejoin="round" />
            {any && !picked && <path d={r.d} fill="#151815" opacity=".5"/>}
            {picked && <>
              <clipPath id={'rs-clip-' + r.id}><path d={r.d}/></clipPath>
              <path d={r.d} fill="#f6c76c" opacity=".26"/>
              <path d={r.d} clipPath={`url(#rs-clip-${r.id})`} fill="none" stroke="#f3c46a" strokeWidth="44" opacity=".34"/>
              <path d={r.d} clipPath={`url(#rs-clip-${r.id})`} fill="none" stroke="#ffe2a2" strokeWidth="11"/>
            </>}
          </g>
        </g>
      })}
      <path d={base} fill="url(#rs-sun)" pointerEvents="none"/>
      <g pointerEvents="none">
        {sim.carpets.map(item => <path key={item.id} d={outline(item.corners)} fill="url(#rs-weave)" stroke="#f8efdf" strokeWidth="6" opacity=".87"/>)}
        {areas.map((z, i) => <path key={i} d={outline(z.poly)} fill={z.kind === 'nomop' ? 'url(#rs-dry)' : 'url(#rs-restricted)'}
          stroke={z.kind === 'nomop' ? '#5aa9d1' : '#e2694d'} strokeWidth="4" strokeDasharray="16 9" strokeLinejoin="round"/>)}
        {fences.map(([a, b], i) => <path key={i} d={outline([a, b]).slice(0, -1)} stroke="#e2694d" strokeWidth="5" strokeLinecap="round" opacity=".75"/>)}
      </g>
    </g>
  </>
})

/** The charging station as a small graphite tower against the wall with a ramp in front. */
function Dock({ sim, camera, charging, scale }: { sim: RoboSim; camera: Camera; charging: boolean; scale: number }) {
  const { c, n } = sim.dock
  const u = { x: n.y, y: -n.x }
  const at = (a: number, b: number) => ({ x: c.x + u.x * a + n.x * b, y: c.y + u.y * a + n.y * b })
  const ring = [at(-17, -10), at(17, -10), at(17, 4), at(-17, 4)]
  const h = 26
  const top = ring.map(p => camera.at(p, h)), base = ring.map(p => camera.at(p))
  const faces: ReactNode[] = []
  if (camera.rise > .01) for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    if (base[i].x <= base[j].x) continue
    faces.push(<path key={i} d={outline([top[i], top[j], base[j], base[i]])} fill={top[i].y < top[j].y ? '#4c514b' : '#272b27'}/>)
    if (i === 2) {
      const l = (p: V2, q: V2) => camera.at({ x: p.x * .7 + q.x * .3, y: p.y * .7 + q.y * .3 }, h * .55)
      faces.push(<path key="led" d={outline([l(ring[2], ring[3]), l(ring[3], ring[2])]).slice(0, -1)}
        stroke={charging ? '#ffd88a' : '#8fe6c9'} strokeWidth="3" strokeLinecap="round"/>)
    }
  }
  const o = camera.at(c)
  return <g transform={`translate(${o.x} ${o.y}) scale(${scale}) translate(${-o.x} ${-o.y})`}>
    <title>Ladestation</title>
    <path d={outline([at(-16, 4), at(16, 4), at(15, 24), at(-15, 24)].map(p => camera.at(p, 1.5)))} fill="#5b5f59" stroke="#8d8f86" strokeWidth="1.2"/>
    <path d={outline([at(-6, 8), at(-3, 8), at(-3, 13), at(-6, 13)].map(p => camera.at(p, 1.6)))} fill="url(#rs-brass)"/>
    <path d={outline([at(3, 8), at(6, 8), at(6, 13), at(3, 13)].map(p => camera.at(p, 1.6)))} fill="url(#rs-brass)"/>
    {faces}
    <path d={outline(top)} fill="url(#rs-graphite)" stroke="#e8c782" strokeOpacity=".85" strokeWidth="1.4"/>
  </g>
}

/** A virtual wall stands as a translucent red fence, so it reads as a barrier in 3D. */
function Fence({ a, b, camera }: { a: V2; b: V2; camera: Camera }) {
  const h = 22
  return <g>
    <title>Virtuelle Wand</title>
    <path d={outline([camera.at(a), camera.at(b), camera.at(b, h), camera.at(a, h)])} fill="#e2694d" opacity=".24"/>
    <path d={outline([camera.at(a, h), camera.at(b, h)]).slice(0, -1)} stroke="#ff9a7c" strokeWidth="2.4" strokeLinecap="round"/>
    {[a, b].map((p, i) => <path key={i} d={outline([camera.at(p), camera.at(p, h)]).slice(0, -1)} stroke="#ff9a7c" strokeWidth="3" strokeLinecap="round"/>)}
  </g>
}

interface StructureProps { sim: RoboSim; chunks: WallChunk[]; camera: Camera; dock: boolean; charging: boolean; scale: number }
/** Walls, furniture, station and fences, painted far to near so nothing in front is hidden. */
export const Structure = memo(function Structure({ sim, chunks, camera, dock, charging, scale }: StructureProps) {
  const { fences } = useMemo(() => zonesOf(sim), [sim])
  const items: { depth: number; node: ReactNode }[] = []
  for (const [i, w] of chunks.entries()) {
    const s = wallShape(w, camera)
    items.push({ depth: s.depth, node: <g key={'w' + i}>
      {s.faces.map((f, j) => <path key={j} d={f.d} fill={s.win ? 'url(#rs-pane)' : f.light ? '#cfc3b3' : '#8c8277'} stroke={s.win ? undefined : f.light ? '#cfc3b3' : '#8c8277'} strokeWidth=".6"/>)}
      <path d={s.top} fill={s.win ? '#b9d8d4' : 'url(#rs-porcelain)'} stroke={s.win ? '#ddf3ef' : '#fff9ee'} strokeWidth="1.4" strokeLinejoin="round"/>
      {s.frame && <path d={s.frame} stroke="#fff8eb" strokeWidth="3"/>}
    </g> })
  }
  sim.furniture.forEach((item: MapFurniture) => items.push({ depth: camera.at(item.c).y, node: <FurniturePiece key={'f' + item.id} item={item} camera={camera}/> }))
  if (dock) items.push({ depth: camera.at(sim.dock.c).y, node: <Dock key="dock" sim={sim} camera={camera} charging={charging} scale={scale}/> })
  if (camera.rise > .01) fences.forEach(([a, b], i) => items.push({ depth: camera.at({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }).y, node: <Fence key={'v' + i} a={a} b={b} camera={camera}/> }))
  items.sort((p, q) => p.depth - q.depth)
  return <g pointerEvents="none">
    <path d={wallFootprint(chunks, camera)} fill="#3c3028" opacity=".4" stroke="#3c3028" strokeWidth="14" filter="url(#rs-occlusion)" transform="translate(5 6)" />
    <FurnitureShadows camera={camera} items={sim.furniture}/>
    {items.map(i => i.node)}
  </g>
})
