import { memo, useId } from 'react'
import type { Floor } from '@/types'

/** Lightweight print of the current floor. No editor, model downloads or GL context. */
export const PlanStudy = memo(function PlanStudy({ floor }: { floor: Floor }) {
  const id = useId()
  const { width, height } = floor.extent
  const pad = Math.max(width, height) * .065
  const timber = id + '-wood'
  const floorboards = `url(#${timber})`
  return <svg className="at-study" aria-hidden="true" viewBox={`${-pad} ${-pad} ${width+2*pad} ${height+2*pad}`}>
    <defs>
      <pattern id={timber} patternUnits="userSpaceOnUse" width="154" height="46">
        <rect width="154" height="46" fill="#e5cdaa"/>
        <path d="M0 0H154 M0 23H154 M48 0V23 M116 23V46" stroke="#ae916c" opacity=".5" strokeWidth="2"/>
        <rect width="154" height="23" fill="white" opacity=".12"/>
      </pattern>
    </defs>
    {floor.rooms.map(r => <polygon key={r.id} points={r.polygon.map(p => p.x+','+p.y).join(' ')}
      fill={r.zoneType === 'outdoor' ? '#b1c1a8' : /bad|wc/i.test(r.name) ? '#c1d3cd' : floorboards}/>)}
    <g className="at-study-interior" stroke="#857862" strokeWidth="2.5">
      {floor.furniture.filter(f => f.size && !/wall-|rug|pendant/.test(f.furnitureId)).map(f => {
        const [w,h] = f.size!
        const plant = /plant|tree|bush/.test(f.furnitureId)
        const bed = f.furnitureId.startsWith('bed-')
        const sofa = /sofa|armchair/.test(f.furnitureId)
        return <g key={f.id} transform={`translate(${f.position.x} ${f.position.y}) rotate(${f.rotation ?? 0})`}>
          {plant ? <g fill="#608469" stroke="#425f49">
            {[0,60,120].map(a => <ellipse key={a} rx={w*.23} ry={h*.57} transform={`rotate(${a})`}/>)}
          </g> : <>
            <rect x={-w/2+6} y={-h/2+9} width={w} height={h} rx="8" fill="#453e3633" stroke="none"/>
            <rect x={-w/2} y={-h/2} width={w} height={h} rx={sofa ? 15 : 6} fill={sofa ? '#89aca0' : /table|dresser|wardrobe/.test(f.furnitureId) ? '#bf986f' : '#f9f5e9'}/>
            {bed && <>
              {[-.45,.04].map(x => <rect key={x} x={x*w} y={-h*.45} width={.41*w} height={h*.19} rx="8" fill="white"/>)}
              <rect x={-w*.49} y={-h*.2} width={.98*w} height={h*.68} rx="9" fill="#afc7be"/>
              <path d={`M${-w/2} ${-h*.05}h${w}`} stroke="#eff4ee" strokeWidth="10"/>
            </>}
            {sofa && <path d={`M${-w*.38} ${h*.46}v${-h*.76}h${w*.76}v${h*.76}M0 ${-h*.3}v${h*.76}`} fill="none" stroke="#557267"/>}
          </>}
        </g>
      })}
    </g>
    <g className="at-study-walls">{floor.walls.map(w => {
      const dx = w.b.x-w.a.x, dy = w.b.y-w.a.y
      const length = Math.hypot(dx,dy), opening = Math.min(length, w.openingWidth ?? 0)
      return <g key={w.id} transform={`translate(${w.a.x} ${w.a.y}) rotate(${Math.atan2(dy,dx)*180/Math.PI})`}>
        <path d={`M0 0H${length}`} stroke="#34453e" strokeWidth={w.thickness} strokeLinecap="square"/>
        {opening > 0 && <path d={`M${(length-opening)/2} 0h${opening}`} stroke={w.subtype === 'window' ? '#abd1cd' : '#eee0c7'} strokeWidth={w.thickness+1}/>}
        {w.subtype === 'window' && <path d={`M${(length-opening)/2} 0h${opening}`} stroke="#f8ffff" strokeWidth="4"/>}
      </g>
    })}</g>
  </svg>
})
