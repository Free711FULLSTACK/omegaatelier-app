import { memo, useMemo } from 'react'
import type { HrVectorMap } from './homerun'
import type { RoboSim } from './model'
import { outline, wallsFor, type Camera } from './studioGeometry'
import { Miniatures } from './StudioFurniture'

const PALETTE = ['#e1ba91', '#86b4ad', '#bb9f86', '#96bcd0', '#edd2a4', '#91babe', '#b0bace', '#c89c87', '#a9bd9b']
export const swatch = (i: number) => PALETTE[i % PALETTE.length]

export const Materials = memo(function Materials() {
  return <defs>
    <linearGradient id="rs-linen" x2="0" y2="1"><stop stopColor="#fffcf6"/><stop offset="1" stopColor="#d7ccbc"/></linearGradient>
    <linearGradient id="rs-oak" x2=".3" y2="1"><stop stopColor="#b58b66"/><stop offset="1" stopColor="#8e6443"/></linearGradient>
    <linearGradient id="rs-light" x2=".45" y2="1"><stop stopColor="white" stopOpacity=".47"/><stop offset="1" stopColor="#261d15" stopOpacity=".18"/></linearGradient>
    <linearGradient id="rs-porcelain" x2=".9" y2=".45"><stop stopColor="white"/><stop offset="1" stopColor="#ded9cc"/></linearGradient>
    <linearGradient id="rs-brass" x2=".95" y2=".2">
      <stop stopColor="#b2976a"/><stop offset=".35" stopColor="#ffe6aa"/><stop offset=".78" stopColor="#957859"/><stop offset="1" stopColor="#ead4a6"/>
    </linearGradient>
    <linearGradient id="rs-plinth" x2="1" y2=".3">
      <stop stopColor="#525550"/><stop offset=".5" stopColor="#27312d"/><stop offset="1" stopColor="#151f1c"/>
    </linearGradient>
    <linearGradient id="rs-face" x2=".18" y2="1">
      <stop stopColor="#d7ccbd"/><stop offset=".54" stopColor="#afa091"/><stop offset="1" stopColor="#81766b"/>
    </linearGradient>
    <linearGradient id="rs-end" x2=".5" y2="1">
      <stop stopColor="#a79a8d"/><stop offset="1" stopColor="#524d4a"/>
    </linearGradient>
    <linearGradient id="rs-upholstery" x2="0" y2="1">
      <stop stopColor="#a1c9bd"/><stop offset=".42" stopColor="#80aea6"/><stop offset="1" stopColor="#457970"/>
    </linearGradient>
    <radialGradient id="rs-ceramic" cx=".35" cy=".2" r=".8">
      <stop stopColor="#fff"/><stop offset=".6" stopColor="#faf8ef"/><stop offset="1" stopColor="#bdbab1"/>
    </radialGradient>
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
    <pattern id="rs-dry" patternUnits="userSpaceOnUse" width="24" height="24">
      <circle cx="12" cy="12" r="6" fill="#1d5e7a" fillOpacity=".53"/>
    </pattern>
    <pattern id="rs-restricted" patternUnits="userSpaceOnUse" width="20" height="20" patternTransform="rotate(45)">
      <rect width="10" height="20" fill="#b23827" opacity=".4"/>
    </pattern>
    <filter id="rs-shadow" x="-35%" y="-35%" width="170%" height="170%"><feGaussianBlur stdDeviation="25"/></filter>
    <filter id="rs-occlusion" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="8"/></filter>
  </defs>
})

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
  const base = rooms.map(r => r.d).join('')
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
            <path d={r.d} fill="url(#rs-light)" stroke={picked ? '#e2982b' : '#fff7de'} strokeWidth={picked ? 12 : 2} strokeLinejoin="round" />
            {selection.length > 0 && !picked && <path d={r.d} fill="#263331" opacity=".38"/>}
          </g>
        </g>
      })}
      <g pointerEvents="none">
        {sim.carpets.map(item => <path key={item.id} d={outline(item.corners)} fill="url(#rs-weave)" stroke="#f8efdf" strokeWidth="6" opacity=".87"/>)}
        {(sim.zones ?? sim.live?.nogos ?? []).map((z,i) => {
          const dryOnly = 'kind' in z ? z.kind === 'nomop' : z.mop
          return <path key={i} d={outline(z.poly)} fill={dryOnly ? 'url(#rs-dry)' : 'url(#rs-restricted)'}
            stroke={dryOnly ? '#1d5e7a' : '#b0422d'} strokeWidth="5"/>
        })}
        {sim.live?.vwalls.map((line,i) => <path key={i} d={outline(line)} stroke="#b0422d" strokeWidth="6" />)}
      </g>
    </g>
  </>
})

export const Structure = memo(function Structure({ sim, camera, dock }: { sim: RoboSim; camera: Camera; dock: boolean }) {
  const w = wallsFor(sim.walls, camera)
  return <g pointerEvents="none">
    <path d={w.shade} fill="#3c3028" opacity=".43" stroke="#3c3028" strokeWidth="15" filter="url(#rs-occlusion)" transform="translate(6 7)" />
    <Miniatures camera={camera} items={sim.furniture}/>
    <path d={w.left} fill="url(#rs-face)"/>
    <path d={w.right} fill="url(#rs-end)"/>
    <path d={w.panes} fill="url(#rs-pane)"/>
    <path d={w.glass} fill="#b9d8d4" stroke="#ddf3ef" strokeWidth="2"/>
    <path d={w.frames} stroke="#fff8eb" strokeWidth="3.5"/>
    <path d={w.caps} fill="url(#rs-porcelain)" stroke="#fff9ee" strokeWidth="1.75" strokeLinejoin="round"/>
    {dock && <g transform={camera.matrix(sim.dock.c, Math.atan2(sim.dock.n.y, sim.dock.n.x) - Math.PI / 2, 20)}>
      <title>Ladestation</title>
      <rect x="-34" y="-24" width="68" height="64" rx="11" fill="#272c2a" stroke="#d7c2a2" strokeWidth="3"/>
      <rect x="-31" y="-26" width="62" height="36" rx="9" fill="url(#rs-plinth)" stroke="#fff8ed" strokeWidth="4"/>
      <path d="M-24 13H24" stroke="#0f1210" strokeWidth="9"/>
      <path d="M-11 -7H11" stroke="#89f5d2" strokeWidth="5" strokeLinecap="round"/>
    </g>}
  </g>
})
