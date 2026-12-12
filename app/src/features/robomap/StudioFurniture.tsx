import { memo } from 'react'
import type { MapFurniture } from './model'
import { outline, type Camera } from './studioGeometry'

/** Details live in each piece's local coordinates, regardless of rotation or camera angle. */
function Inlay({ item }: { item: MapFurniture }) {
  const { w, d, fid } = item
  if (w < 40 || d < 24) return <rect width={w} height={d} rx="4" fill="url(#rs-oak)"/>
  if (/^grand-piano/.test(fid)) return <g transform={`scale(${w/155} ${d/200})`}>
    <path d="M2 194V46Q4 2 50 4C119 6 80 82 133 102Q153 110 153 126V194Z" fill="#222925" stroke="#1b201d" strokeWidth="5"/>
    <path d="M12 146V46Q16 10 50 15C113 18 67 86 130 111Q141 116 141 146Z" fill="url(#rs-plinth)" stroke="#ae9668" strokeWidth="3"/>
    <rect x="7" y="160" width="141" height="28" fill="#fffdf3"/>
    <path d="M8 167h138" stroke="#2b312b" strokeWidth="18" strokeDasharray="4 5 4 9 4 5 4 5 4 9"/>
  </g>
  if (/^bed/.test(fid) && d > 40) return <>
    <rect width={w} height={d} rx="10" fill="#c4aa8e" />
    <rect x="4" y="12" width={w-8} height={d-16} rx="10" fill="url(#rs-linen)" />
    {[0, 1].map(i => <rect key={i} x={w*i/2+9} width={w/2-18} height={d*.2} y="17" rx="8" fill="#fffdf5" stroke="#d7ccbd" strokeWidth="2"/>)}
    <rect x="3" y={d*.36} width={w-6} height={d*.63} rx="7" fill="url(#rs-upholstery)"/>
    <rect x="2" y={d*.32} width={w-4} height={d*.1} rx="6" fill="#d9e3da"/>
    <path d={`M5 ${d*.81} H${w-5}`} stroke="#e8c19c" strokeWidth="13"/>
  </>
  if (/^(sofa|armchair|lounge)/.test(fid) && d >= 50) {
    const seats = w > 180 ? 3 : 1, seat = (w-22)/seats
    return <>
      <rect width={w} height={d} rx="15" fill="#927f65"/>
      {Array.from({ length: seats }, (_, i) =>
        <rect key={i} x={12 + i*seat} width={seat-2} y="5" height={d-18} rx="10" fill="url(#rs-linen)"/>)}
      <rect width="14" height={d} rx="7" fill="url(#rs-ceramic)"/>
      <rect x={w-14} width="14" height={d} rx="7" fill="url(#rs-ceramic)"/>
      {Array.from({ length: seats }, (_, i) =>
        <rect key={i} x={12 + i*seat} width={seat-2} y={d*.65} height={d*.27} rx="12" fill="url(#rs-ceramic)"/>)}
      <rect y={d-20} width={w} height="20" rx="9" fill="#ede2ce" stroke="#ad9883" strokeWidth="2"/>
      <rect x="14" y={d-46} width="30" height="28" rx="7" transform={`rotate(-15 29 ${d-32})`} fill="#bc6c43"/>
      {seats > 1 && <rect x={w-52} y={d-57} width="40" height="40" rx="9" transform={`rotate(12 ${w-30} ${d-37})`} fill="url(#rs-upholstery)"/>}
    </>
  }
  if (/^plant/.test(fid)) return <g transform={`translate(${w/2} ${d/2})`}>
    <circle r={w*.32} fill="#796654" stroke="#fff4e1" strokeWidth="4"/>
    {Array.from({length: 8}, (_, i) => <ellipse key={i} rx={w*.16} ry={d*.36} cy={-d*.28} transform={`rotate(${i*45})`} fill={['#284b3d','#508458','#8eb684'][i%3]}/>)}
    <circle r={w*.16} fill="#b9c898"/>
  </g>
  if (/^(bathtub|shower|toilet)/.test(fid)) return <>
    <rect width={w} height={d} rx={fid === 'shower' ? 3 : d*.3} fill="url(#rs-ceramic)"/>
    <rect x={w*.09} y={d*.12} width={w*.82} height={d*.76} rx={d*.2} fill="#8ec4c4" stroke="#8ca4a5" strokeWidth="2"/>
    <circle cx={w*.27} cy={d*.5} r="4" fill="#486461"/>
  </>
  if (/^kitchen/.test(fid)) return <>
    <rect width={w} height={d} rx="5" fill="url(#rs-plinth)" />
    <rect x={w*.18} width={w*.16} y={d*.12} height={d*.76} rx="7" fill="#9da5a2" stroke="#eee9dc" strokeWidth="2"/>
    <rect x={w*.66} width={w*.15} y={d*.08} height={d*.84} rx="4" fill="#25252a"/>
    {[0,1,2,3].map(i => <circle key={i} cx={w*(.7+.07*(i%2))} cy={d*(.32+.36*Math.floor(i/2))} r={d*.14} fill="none" stroke="#92908c" strokeWidth="2" />)}
  </>
  if (/^tv-/.test(fid)) return <>
    <rect width={w} height={d} rx="5" fill="url(#rs-oak)"/>
    <rect x={w*.4} y={d*.25} width={w*.2} height={d*.5} rx="6" fill="#424643"/>
    <rect x={w*.03} y={d*.41} width={w*.94} height={d*.18} rx="2" fill="#1e201f" stroke="#111513" strokeWidth="2"/>
  </>
  if (/chair/.test(fid)) return <>
    <rect width={w} height={d} rx={w*.27} fill="url(#rs-linen)" />
    <rect y={d*.81} width={w} height={d*.19} rx="4" fill="#816346" />
  </>
  return <>
    <rect width={w} height={d} rx={Math.min(9, d*.1)} fill="url(#rs-oak)" />
    {/^table-dining/.test(fid) && Array.from({ length: w > 150 ? 6 : 4 }, (_, i) =>
      <circle key={i} cx={w*(Math.floor(i/2)+.5)/(w > 150 ? 3 : 2)} cy={d*(i%2 ? .77 : .23)} r={Math.min(14, d*.18)} fill="url(#rs-ceramic)" stroke="#fff9ee" strokeWidth="2"/>)}
    {/^table/.test(fid) && <><circle cx={w*.5} cy={d*.5} r={d*.18} fill="#e4d7bf" /><circle cx={w*.5} cy={d*.5} r={d*.12} fill="#7f9a80" /></>}
    {/^desk/.test(fid) && <>
      <rect x={w*.26} y={d*.35} width={w*.51} height={d*.53} rx="5" fill="#b9bdbb"/>
      <rect x={w*.26} y={d*.22} width={w*.51} height={d*.33} rx="4" fill="#26353b"/>
      <rect x={w*.3} y={d*.59} width={w*.43} height={d*.15} rx="2" fill="#616664"/>
    </>}
    {/^bookshelf/.test(fid) && Array.from({ length: 18 }, (_, i) =>
      <rect key={i} x={w*(i+1)/20} y={d*.14} width={w/21} height={d*.7} rx="1" fill={['#943','#44514a','#c8ae81','#f6e8cd'][i%4]}/>)}
    {/^wardrobe|^dresser/.test(fid) && [1,2].map(i => <path key={i} d={`M${w*i/3} 0v${d}`} stroke="#715945" strokeWidth="2" />)}
  </>
}

export const Miniatures = memo(function Miniatures({ items, camera }: { items: MapFurniture[]; camera: Camera }) {
  const sorted = items.slice().sort((a,b) => camera.at(a.c).y - camera.at(b.c).y)
  return <g pointerEvents="none">
    <g opacity=".38" transform="translate(9 11)" fill="#362018" filter="url(#rs-occlusion)">
      {sorted.map(item => <path key={item.id} d={outline(item.corners.map(p => camera.at(p)))} />)}
    </g>
    {sorted.map(item => {
      const h = Math.min(56, Math.max(12, item.h * .63))
      const transform = camera.matrix(item.c, item.rot, h)
      const legs = /^(table|desk|chair|grand-piano|office-chair)/.test(item.fid)
      const bottom = legs ? h - 9 : 0
      const dark = /^(kitchen|grand-piano)/.test(item.fid)
      const soft = /^(bed|armchair|sofa|lounge|shower|toilet|bathtub)/.test(item.fid)
      const piano = item.fid === 'grand-piano'
      return <g key={item.id}>
        {camera.rise > .01 && !/^plant/.test(item.fid) && item.corners.map((pt, i) => {
          const next = item.corners[(i+1) % item.corners.length]
          const a = camera.at(pt, h), b = camera.at(next, h)
          const light = a.y < b.y
          const leg = camera.at({ x: pt.x*.8 + item.c.x*.2, y: pt.y*.8 + item.c.y*.2 })
          const color = dark ? (light ? '#4b524f' : '#212321') : soft ? (light ? '#cabcaa' : '#928575') : (light ? '#8a6346' : '#61402c')
          return <g key={i}>
            {legs && <path d={`M${leg.x},${leg.y} v${-h*camera.rise}`} stroke={dark ? '#282824' : '#684636'} strokeWidth="7" strokeLinecap="round"/>}
            {a.x > b.x && !piano && <path d={outline([a, b, camera.at(next, bottom), camera.at(pt, bottom)])} fill={color}/>}
          </g>
        })}
        <g transform={transform}>
          <g transform={`translate(${-item.w/2} ${-item.d/2})`}><Inlay item={item}/></g>
        </g>
      </g>
    })}
  </g>
})
