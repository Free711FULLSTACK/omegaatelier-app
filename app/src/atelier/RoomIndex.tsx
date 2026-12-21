import { useMemo, useState } from 'react'
import { usePlanStore } from '@/store/usePlanStore'
import type { Floor } from '@/types'
import { FURNITURE } from '@/data/furniture'
import { areaM2 } from './RoomInspector'
import { AtelierDialog } from './Dialog'

const dimensions=new Map(FURNITURE.map(f=>[f.id,f.size]))
const number = new Intl.NumberFormat('de-DE',{maximumFractionDigits:1})
const index = (i:number) => String(i + 1).padStart(2,'0')

/** Both views navigate the same measured polygons. Never add outdoor area to the interior. */
export function RoomIndex({floor,desktop,current,visit,model,inactive}:{
  floor:Floor; desktop:boolean; current?:string; visit:(id?:string)=>void; model:boolean; inactive:boolean
}){
  const [open,setOpen]=useState(false)
  const [preview,setPreview]=useState('')
  const floors=usePlanStore(s=>s.doc!.floors)
  const setFloor=usePlanStore(s=>s.setActiveFloor)
  const plan=useMemo(()=>{
    const rooms=floor.rooms.filter(r=>r.polygon.length>2).map(room=>({
      ...room, area:areaM2(room.polygon), points:room.polygon.map(p=>p.x+','+p.y).join(' ')
    }))
    const points=rooms.flatMap(r=>r.polygon)
    const xs=points.map(p=>p.x), ys=points.map(p=>p.y)
    const x=Math.min(...xs),y=Math.min(...ys)
    const box=[x-15,y-15,Math.max(...xs)-x+30,Math.max(...ys)-y+30].join(' ')
    const sum=(outside:boolean)=>rooms.reduce((v,r)=>v+((r.zoneType==='outdoor')===outside?r.area:0),0)
    return {rooms,box,inside:sum(false),outside:sum(true)}
  },[floor.rooms])
  const fixtures=useMemo(()=><g pointerEvents="none">
    {floor.layers.furniture&&floor.furniture.filter(f=>!f.hidden).map(f=>{
      const [w,h]=f.size??dimensions.get(f.furnitureId)??[60,60]
      return <rect key={f.id} x={-w/2} y={-h/2} width={w} height={h} rx={6} fill="#efdfca42" stroke="#fdf1dd99"
        strokeWidth={2} transform={'translate('+f.position.x+' '+f.position.y+') rotate('+(f.rotation??0)+')'}/>
    })}
    {floor.walls.map(w=><line key={w.id} x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y}
      stroke={w.subtype==='window'?'#ffc297':w.subtype==='door'?'#1a1c20':'#f3efdf'} strokeWidth={w.thickness}/>)}
  </g>,[floor.layers.furniture,floor.furniture,floor.walls])
  function move(id?:string){
    visit(id)
    setOpen(false)
    setPreview('')
  }
  const active=preview||current
  const content=<>
    <div className="index-floor">
      {floors.length>1?<select aria-label="Etage wechseln" value={floor.id} onChange={e=>{
        move()
        setFloor(e.target.value)
      }}>{floors.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select>:<strong>{floor.name}</strong>}
      <span>{index(floors.indexOf(floor))} / {index(floors.length-1)}</span>
    </div>
    {plan.rooms.length ? <>
      <button className="index-map" aria-label="Ganze Etage zeigen" onClick={()=>move()}>
        <svg viewBox={plan.box} aria-hidden>
          {plan.rooms.map(r=><polygon key={r.id} points={r.points} data-outside={r.zoneType==='outdoor'}
            data-focus={r.id===active} vectorEffect="non-scaling-stroke" />)}
          {fixtures}
        </svg>
        <span>{number.format(plan.inside)} m² <small>innen</small></span>
        {plan.outside>0&&<small>+ {number.format(plan.outside)} m² außen</small>}
      </button>
      <div className="index-caption">Räume <span>{model?'Kamerafahrt':'Zoom'}</span></div>
      <div className="index-rooms">
        {plan.rooms.map((r,i)=><button key={r.id} aria-current={current===r.id?'location':undefined}
          onClick={()=>move(r.id)} onPointerEnter={()=>setPreview(r.id)} onPointerLeave={()=>setPreview('')}
          onFocus={()=>setPreview(r.id)} onBlur={()=>setPreview('')}>
          <small>{index(i)}</small><span>{r.name}</span><b>{number.format(r.area)} m²</b>
        </button>)}
      </div>
    </>:<p>Zeichne einen geschlossenen Raum. Hier erscheinen seine Fläche und der Ausschnitt im Plan.</p>}
    <div className="index-caption"><span>{floor.furniture.length} Möbel</span><span>{floor.devices.length} Geräte</span></div>
  </>
  if(desktop)return <aside className="room-index" aria-label="Raumübersicht" ref={node=>{if(node)node.inert=inactive}}>{content}</aside>
  return <>
    <button className="index-toggle" aria-label="Raumübersicht" aria-haspopup="dialog" onClick={()=>setOpen(true)}>
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
        <path d="M1.5 2h17v16h-17zM2 9h6V2m5 5v11m0-7h5"/>
      </svg>{plan.rooms.length}
    </button>
    {open&&<AtelierDialog title="Raumübersicht" close={()=>setOpen(false)}><div className="room-index">{content}</div></AtelierDialog>}
  </>
}
