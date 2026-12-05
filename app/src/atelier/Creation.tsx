import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, Pencil, Upload, Check } from 'lucide-react'
import { makeRoom, openPlan, roomTypes, shapes } from '@/data/roomTypes'
import { TEMPLATES } from '@/data/templates'
import type { PlanDocument, Point } from '@/types'
import { readUnderlay } from './media'
import { AtelierDialog } from './Dialog'
export type OpenPlan = (plan:PlanDocument, mode?:'2d'|'3d'|'twin', draw?:boolean)=>void
export function RoomChoice({drafts}:{drafts:PlanDocument[]}) {
  return <><Link className="at-back" to="/app/erstellen"><ArrowLeft size={16}/> Erstellen</Link><h1>Zimmer oder Etage wählen</h1>
    <div className="at-rooms">{[openPlan,...roomTypes].map((r,i)=>{
      const count=drafts.filter(d=>d.roomType===r.id).length
      return <Link key={r.id} className={'at-room '+(!i?'hero':'')} to={'/app/erstellen/grundriss?raum='+r.id}>
        {i===0 ? <img src="/atelier/floor-plan.webp" alt=""/> : <img src={'/atelier/rooms/'+r.id+'.webp'} alt="" loading="lazy"/>}
        <span><strong>{r.label}</strong><small>{count ? count+' '+(count===1?'Entwurf':'Entwürfe') : (r.width/100).toLocaleString('de')+' × '+(r.depth/100).toLocaleString('de')+' m'}</small></span><ArrowUpRight size={20}/>
      </Link>
    })}</div></>
}
export function FloorStart({open}:{open:OpenPlan}) {
  const [params]=useSearchParams()
  const type=roomTypes.find(x=>x.id===params.get('raum'))??openPlan
  const [photo,setPhoto]=useState<Awaited<ReturnType<typeof readUnderlay>>|null>(null)
  const [points,setPoints]=useState<Point[]>([])
  const [meters,setMeters]=useState('')
  const [error,setError]=useState('')
  const distance=points.length===2 ? Math.hypot(points[1].x-points[0].x,points[1].y-points[0].y) : 0
  const scale=Number(meters.replace(',','.'))*100/distance
  function calibrated(){
    if(!photo || !distance || !Number.isFinite(scale) || scale<=0) return
    const doc=makeRoom(type)
    doc.underlay={floorId:doc.activeFloorId,image:photo.image,widthCm:photo.width*scale,heightCm:photo.height*scale}
    doc.floors[0].extent={width:doc.underlay.widthCm,height:doc.underlay.heightCm}
    open(doc,'2d',true)
  }
  return <><Link className="at-back" to="/app/erstellen/raum"><ArrowLeft size={16}/> Raumwahl</Link><h1>Grundriss</h1><p className="at-sub">{type.label} · {(type.width/100).toLocaleString('de')} × {(type.depth/100).toLocaleString('de')} m</p>
    <label className="at-upload"><Upload/><span><strong>Grundriss hochladen</strong><small>Bild oder erste PDF-Seite als Zeichenunterlage</small></span><input aria-label="Grundriss hochladen" type="file" accept="application/pdf,.pdf,image/png,image/jpeg,image/webp" onChange={async e=>{
      const file=e.target.files?.[0];e.target.value='';if(!file)return
      try{setPhoto(await readUnderlay(file));setPoints([]);setMeters('');setError('')}catch{setError('Die Datei konnte nicht geöffnet werden. Wähle ein Bild oder PDF bis 24 MB.')}
    }}/></label>
    {error&&<p role="alert">{error}</p>}
    <h2>Neu beginnen</h2><div className="at-shapes">{shapes.map(shape=><button key={shape.label} onClick={()=>open(makeRoom(type,shape.vertices))}>
      <svg viewBox="-12 -10 124 90" aria-hidden="true"><polygon points={shape.vertices.map(([x,y])=>[x*100,y*70].join(',')).join(' ')}/></svg><strong>{shape.label}</strong></button>)}</div>
    <button className="at-pill alt" onClick={()=>open(makeRoom(type),'2d',true)}><Pencil size={16}/> Wände frei zeichnen</button>
    {type===openPlan&&<button className="at-pill alt" onClick={()=>open(TEMPLATES.find(t=>t.id==='apartment-2')!.build())}>Wohnung mit zwei Zimmern</button>}
    {photo&&<AtelierDialog wide title="Maßstab festlegen" close={()=>setPhoto(null)}><p>Markiere zwei Punkte mit bekanntem Abstand. Einen neuen Abstand beginnst du mit einem weiteren Klick.</p>
      <svg className="at-calibrate" viewBox={'0 0 '+photo.width+' '+photo.height} onClick={e=>{
        const pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse())
        if(pt.x<0||pt.y<0||pt.x>photo.width||pt.y>photo.height)return
        setPoints(a=>[...(a.length===2?[]:a),{x:pt.x,y:pt.y}])
      }}><image href={photo.image} width={photo.width} height={photo.height}/>{points.length===2&&<line x1={points[0].x} x2={points[1].x} y1={points[0].y} y2={points[1].y} stroke="red" vectorEffect="non-scaling-stroke"/>}{points.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={photo.width/120} fill="#b35027" stroke="white"/>)}</svg>
      <label>Echte Länge in Metern <input aria-label="Echte Länge in Metern" inputMode="decimal" value={meters} onChange={e=>setMeters(e.target.value)}/></label>
      <button className="at-pill" disabled={!distance||!Number.isFinite(scale)||scale<=0} onClick={calibrated}><Check size={16}/> Im Editor öffnen</button></AtelierDialog>}
  </>
}
