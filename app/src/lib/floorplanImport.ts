import type { Floor, Point, Room, Wall } from '@/types'
import { uuid } from './utils'
type Row=Record<string,unknown>
const object=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v)
const rows=(v:unknown):Row[]=>Array.isArray(v)?v.filter(object):[]
const num=(v:unknown,base=0)=>typeof v==='number'&&Number.isFinite(v)?v:base
const cm=(v:unknown)=>Math.round(num(v)*100)
const name=(v:unknown,fallback:string)=>typeof v==='string'&&v?v:fallback
const point=(p:Row):Point=>({x:cm(p.x),y:cm(p.y)})
const pointKey=(p:Point)=>p.x+','+p.y

/** Earlier handoff formats use meter-based rectangles and separate openings. */
export function importFloorplan(raw:Row):Row|null {
  if(raw.units!=='m')return null
  const floors=rows(raw.floors).map((src,index)=>{
    const rooms:Room[]=rows(src.rooms).filter(r=>num(r.widthM??r.w)>0&&num(r.heightM??r.h)>0).map(r=>{
      const {x,y}=point(r),w=cm(r.widthM??r.w),h=cm(r.heightM??r.h)
      return {id:name(r.id,uuid()),name:name(r.name,'Raum'),zoneType:r.type==='bath'?'wet':r.type==='terrace'?'outdoor':'indoor',polygon:[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}]}
    })
    let walls:Wall[]=rows(src.walls).filter(w=>object(w.start)&&object(w.end)).map(w=>({id:name(w.id,uuid()),a:point(w.start as Row),b:point(w.end as Row),thickness:cm(w.thicknessM)||18}))
    if(!walls.length){
      const seen=new Set<string>()
      for(const r of rooms)r.polygon.forEach((a,i)=>{
        const b=r.polygon[(i+1)%r.polygon.length],key=[pointKey(a),pointKey(b)].sort().join(':')
        if(!seen.has(key)){seen.add(key);walls.push({id:uuid(),a:{...a},b:{...b},thickness:cm(raw.wallThickness)||18})}
      })
    }
    const openings=rows(src.openings)
    walls=walls.flatMap(w=>{
      const dx=w.b.x-w.a.x,dy=w.b.y-w.a.y,l=Math.hypot(dx,dy)
      if(!l)return []
      const cuts=openings.map(o=>{
        const c=point(object(o.center)?o.center:o),offset=((c.x-w.a.x)*dx+(c.y-w.a.y)*dy)/l
        const axisOk=typeof o.wallId==='string'?o.wallId===w.id:(o.orientation==='h'?dy===0:dx===0)&&Math.abs((c.x-w.a.x)*dy-(c.y-w.a.y)*dx)/l<1
        const width=cm(o.widthM??o.width)
        return {o,offset,width,valid:axisOk&&width>0&&offset>=0&&offset<=l}
      }).filter(c=>c.valid).sort((a,b)=>a.offset-b.offset)
      if(!cuts.length)return [w]
      const pieces:Wall[]=[],at=(d:number)=>({x:w.a.x+dx*d/l,y:w.a.y+dy*d/l})
      let start=0
      for(const {o,offset,width} of cuts){
        const a=Math.max(start,offset-width/2),b=Math.min(l,offset+width/2)
        if(b<=a)continue
        if(a>start)pieces.push({...w,id:uuid(),a:at(start),b:at(a)})
        const subtype=o.type==='window'?'window':'door'
        pieces.push({...w,id:name(o.id,uuid()),a:at(a),b:at(b),subtype,openingWidth:b-a,openingHeight:cm(o.heightM)||(subtype==='door'?210:120),openingSill:cm(o.sillHeightM)})
        start=b
      }
      if(start<l)pieces.push({...w,id:uuid(),a:at(start),b:w.b})
      return pieces
    })
    return {id:name(src.id,uuid()),name:name(src.name,'Etage '+index),index,rooms,walls,
      extent:{width:cm(src.widthM??src.width),height:cm(src.heightM??src.height)},
      devices:rows(src.devices).map(d=>({id:name(d.id,uuid()),deviceId:name(d.type,'unknown'),position:point(d),roomId:d.roomId,note:d.label})),
    } as Partial<Floor>
  })
  if(!floors.length||floors.some(f=>!f.rooms?.length))return null
  return {...raw,schema:undefined,schemaVersion:3,title:name(raw.title??raw.name,'Grundriss'),floors,activeFloorId:floors[0].id}
}
