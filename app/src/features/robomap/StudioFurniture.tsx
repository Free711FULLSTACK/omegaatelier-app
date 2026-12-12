import { memo } from 'react'
import type { MapFurniture } from './model'
import { outline, type Camera } from './studioGeometry'

/** Details live in each piece's local coordinates, regardless of rotation or camera angle. */
function Inlay({ item }: { item: MapFurniture }) {
  const { w, d, fid } = item
  if (/^bed/.test(fid)) return <>
    <rect width={w} height={d} rx="10" fill="#c4aa8e" />
    <rect x="4" y="12" width={w-8} height={d-16} rx="10" fill="url(#rs-linen)" />
    {[0, 1].map(i => <rect key={i} x={w*i/2+9} width={w/2-18} height={d*.2} y="17" rx="8" fill="#fffdf5" stroke="#d7ccbd" strokeWidth="2"/>)}
    <rect x="3" y={d*.36} width={w-6} height={d*.63} rx="7" fill="#91aca7"/>
    <rect x="2" y={d*.32} width={w-4} height={d*.1} rx="6" fill="#d9e3da"/>
    <path d={`M5 ${d*.81} H${w-5}`} stroke="#b6d2c4" strokeWidth="4"/>
  </>
  if (/^(sofa|armchair|lounge)/.test(fid)) {
    const seats = w > 180 ? 3 : 1, seat = (w-22)/seats
    return <>
      <rect width={w} height={d} rx="15" fill="#887866"/>
      {Array.from({ length: seats }, (_, i) =>
        <rect key={i} x={12 + i*seat} width={seat-2} y="5" height={d-18} rx="10" fill="url(#rs-linen)"/>)}
      <rect width="14" height={d} rx="7" fill="#d8c6ab"/>
      <rect x={w-14} width="14" height={d} rx="7" fill="#d8c6ab"/>
      <rect y={d-20} width={w} height="20" rx="9" fill="#ede2ce" stroke="#ad9883" strokeWidth="2"/>
      <rect x="14" y={d-46} width="30" height="28" rx="7" transform={`rotate(-15 29 ${d-32})`} fill="#97715a"/>
      {seats > 1 && <rect x={w-52} y={d-57} width="40" height="40" rx="9" transform={`rotate(12 ${w-30} ${d-37})`} fill="#738f86"/>}
    </>
  }
  if (/^plant/.test(fid)) return <g transform={`translate(${w/2} ${d/2})`}>
    <circle r={w*.32} fill="#796654" stroke="#fff4e1" strokeWidth="4"/>
    {Array.from({length: 8}, (_, i) => <ellipse key={i} rx={w*.16} ry={d*.36} cy={-d*.28} transform={`rotate(${i*45})`} fill={['#536f5d','#7a9678','#9bb488'][i%3]}/>)}
    <circle r={w*.16} fill="#b9c898"/>
  </g>
  if (/^(bathtub|shower|toilet)/.test(fid)) return <>
    <rect width={w} height={d} rx={fid === 'shower' ? 3 : d*.3} fill="#fffcf3"/>
    <rect x={w*.09} y={d*.12} width={w*.82} height={d*.76} rx={d*.2} fill="#b3c9c6" stroke="#8ca4a5" strokeWidth="2"/>
    <circle cx={w*.27} cy={d*.5} r="4" fill="#486461"/>
  </>
  if (/^kitchen/.test(fid)) return <>
    <rect width={w} height={d} rx="5" fill="#69665d" />
    <rect x={w*.18} width={w*.16} y={d*.12} height={d*.76} rx="7" fill="#9da5a2" stroke="#eee9dc" strokeWidth="2"/>
    <rect x={w*.66} width={w*.15} y={d*.08} height={d*.84} rx="4" fill="#25252a"/>
    {[0,1,2,3].map(i => <circle key={i} cx={w*(.7+.07*(i%2))} cy={d*(.32+.36*Math.floor(i/2))} r={d*.14} fill="none" stroke="#92908c" strokeWidth="2" />)}
  </>
  if (/chair/.test(fid)) return <>
    <rect width={w} height={d} rx={w*.27} fill="#e1d6be" />
    <rect y={d*.81} width={w} height={d*.19} rx="4" fill="#816346" />
  </>
  return <>
    <rect width={w} height={d} rx={Math.min(9, d*.1)} fill={/^table|^desk/.test(fid) ? 'url(#rs-oak)' : '#a2896f'} />
    {/^table/.test(fid) && <><circle cx={w*.5} cy={d*.5} r={d*.18} fill="#e4d7bf" /><circle cx={w*.5} cy={d*.5} r={d*.12} fill="#7f9a80" /></>}
    {/^desk/.test(fid) && <rect x={w*.26} y={d*.32} width={w*.51} height={d*.4} rx="5" fill="#4a5351"/>}
    {/^wardrobe|^dresser/.test(fid) && [1,2].map(i => <path key={i} d={`M${w*i/3} 0v${d}`} stroke="#715945" strokeWidth="2" />)}
  </>
}

export const Miniatures = memo(function Miniatures({ items, camera }: { items: MapFurniture[]; camera: Camera }) {
  const sorted = items.slice().sort((a,b) => camera.at(a.c).y - camera.at(b.c).y)
  return <g pointerEvents="none">
    <g opacity=".23" transform="translate(4 9)" fill="#423529">
      {sorted.map(item => <path key={item.id} d={outline(item.corners.map(p => camera.at(p)))} />)}
    </g>
    {sorted.map(item => {
      const h = Math.min(42, Math.max(12, item.h * .55))
      const transform = camera.matrix(item.c, item.rot, h)
      const sides = item.corners.map((pt, i) => {
        const next = item.corners[(i+1) % item.corners.length]
        if (camera.at(pt).x < camera.at(next).x) return ''
        return outline([camera.at(pt), camera.at(next), camera.at(next, h), camera.at(pt, h)])
      }).join('')
      return <g key={item.id}>
        {camera.rise > .01 && !/^plant/.test(item.fid) && <path d={sides} fill="#756454"/>}
        <g transform={transform}>
          <g transform={`translate(${-item.w/2} ${-item.d/2})`}><Inlay item={item}/></g>
        </g>
      </g>
    })}
  </g>
})
