import { SectionModel } from './SectionModel'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, Pencil, Upload, Check, ArrowRight, Search, X, RotateCcw } from 'lucide-react'
import { makeRoom, openPlan, roomTypes, shapes } from '@/data/roomTypes'
import { TEMPLATES } from '@/data/templates'
import type { PlanDocument, Point } from '@/types'
import { readUnderlay } from './media'
import { AtelierDialog } from './Dialog'
export type OpenPlan = (plan:PlanDocument, mode?:'2d'|'3d'|'twin', draw?:boolean)=>void
export function RoomChoice({drafts}:{drafts:PlanDocument[]}) {
  const [query,search]=useState('')
  const results=[openPlan,...roomTypes].filter(r=>r.label.toLocaleLowerCase('de').includes(query.trim().toLocaleLowerCase('de')))
  return <>
    <Link className="at-back" to="/app"><ArrowLeft size={16}/> Mein Atelier</Link>
    <div className="at-choice-heading">
      <div><small>Schritt 1 von 2</small><h1>Was möchtest du planen?</h1></div>
      <div className="at-room-search"><Search size={18}/><input aria-label="Raum suchen" type="search" value={query} placeholder="Raum suchen" onChange={e=>search(e.target.value)}/>
        {query&&<button aria-label="Suche löschen" onClick={()=>search('')}><X size={16}/></button>}</div>
    </div>
    {!results.length&&<p role="status">Kein passender Raum gefunden. <button className="at-pill alt" onClick={()=>search('')}>Alle anzeigen</button></p>}
    <div className="at-rooms">{results.map(r=>{
      const count=drafts.filter(d=>d.roomType===r.id).length
      return <Link key={r.id} className={'at-room '+(r===openPlan?'hero':'')} to={'/app/erstellen/grundriss?raum='+r.id}>
        <div className="room-sample"><SectionModel kind={r===openPlan?'floor':r.id}/></div>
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
  const importing=params.get('import')==='1'
  const [shape,pick]=useState(shapes[0])
  const [width,setWidth]=useState(meter(type.width))
  const [depth,setDepth]=useState(meter(type.depth))
  const w=cm(width),d=cm(depth)
  const valid=w!==0&&d!==0
  function reset(){
    setWidth(meter(type.width));setDepth(meter(type.depth));pick(shapes[0])
  }
  return <>
    <Link className="at-back" to={importing?'/app':'/app/erstellen/raum'}><ArrowLeft size={16}/> {importing?'Mein Atelier':'Raumwahl'}</Link>
    <div className="at-choice-heading">
      <div>{!importing&&<small>Schritt 2 von 2 · {type.label}</small>}<h1>{importing?'Plan hochladen':'Form und Maße'}</h1></div>
      {!importing&&<button className="at-reset" onClick={reset}><RotateCcw size={15}/>Zurücksetzen</button>}
    </div>
    {!importing&&<form className="at-measure" onSubmit={e=>{e.preventDefault();if(valid)open(makeRoom({...type,width:w,depth:d},shape.vertices),'2d')}}>
      <Blueprint width={w||type.width} depth={d||type.depth} shape={shape} valid={valid}/>
      <div className="at-measure-controls">
        <div className="at-shapes" role="group" aria-label="Raumform">
          {shapes.map(option=><button type="button" key={option.label} aria-pressed={option===shape} onClick={()=>pick(option)}>
            <svg viewBox="-12 -10 124 90" aria-hidden="true"><polygon points={option.vertices.map(([x,y])=>[x*100,y*70].join(',')).join(' ')}/></svg>
            {option.label}</button>)}
        </div>
        <div className="at-sides">{([['Breite',width,setWidth],['Tiefe',depth,setDepth]] as const).map(([name,value,write])=>
          <label key={name}>{name}<span><input aria-label={name+' in Metern'} inputMode="decimal" value={value}
            onChange={e=>write(e.target.value)} aria-invalid={!cm(value)} aria-describedby="range-help"
            onBlur={()=>{if(cm(value))write(meter(cm(value)))}}/>m</span></label>)}</div>
        <small id="range-help" role="status">{valid?'Je Seite 1,50 bis 50 m':'Bitte gib je Seite 1,50 bis 50 m mit bis zu zwei Nachkommastellen ein.'}</small>
        <button className="at-pill" type="submit" disabled={!valid}>Im Editor öffnen <ArrowRight size={17}/></button>
      </div>
    </form>}
    <label className="at-upload"><Upload/><span><strong>Grundriss hochladen</strong><small>Bild oder erste PDF-Seite als Zeichenunterlage</small></span><input aria-label="Grundriss hochladen" type="file" accept="application/pdf,.pdf,image/png,image/jpeg,image/webp" onChange={async e=>{
      const file=e.target.files?.[0];e.target.value='';if(!file)return
      try{setPhoto(await readUnderlay(file));setPoints([]);setMeters('');setError('')}catch{setError('Die Datei konnte nicht geöffnet werden. Wähle ein Bild oder PDF bis 24 MB.')}
    }}/></label>
    {error&&<p role="alert">{error}</p>}
    <div className="at-other-starts">
      {importing&&<Link className="at-pill alt" to="/app/erstellen/raum">Raum planen</Link>}
    <button className="at-pill alt" onClick={()=>open(makeRoom(type),'2d',true)}><Pencil size={16}/> Wände frei zeichnen</button>
    {type===openPlan&&<button className="at-pill alt" onClick={()=>open(TEMPLATES.find(t=>t.id==='apartment-2')!.build())}>Wohnung mit zwei Zimmern</button>}
    </div>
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

function meter(n:number) {
  return (n/100).toLocaleString('de',{minimumFractionDigits:2,maximumFractionDigits:2})
}
function cm(value:string){
  if(!/^\d{1,2}([,.]\d{0,2})?$/.test(value.trim()))return 0
  const n=Math.round(100*Number(value.replace(',','.')))
  return n>=150&&n<=5000?n:0
}

function Blueprint({width,depth,shape,valid}:{width:number;depth:number;shape:typeof shapes[number];valid:boolean}){
  const scale=Math.min(346/width,226/depth)
  const vertices=shape.vertices.map(([x,y])=>[Math.round(x*width),Math.round(y*depth)])
  const area=Math.abs(vertices.reduce((sum,[x,y],i)=>{
    const [u,v]=vertices[(i+1)%vertices.length]
    return sum+x*v-y*u
  },0)/20000)
  const w=width*scale,d=depth*scale
  const points=vertices.map(([x,y])=>[x*scale,y*scale].join(',')).join(' ')
  return <figure className="at-blueprint" aria-label="Vorschau des Grundrisses">
    <svg viewBox="0 0 450 310" aria-hidden>
      <g transform={'translate('+(242-w/2)+' '+(174-d/2)+')'}>
        <path d={'M0 -12v-13m0 7h'+w+'m0 -7v13 M-12 0h-13m7 0v'+d+'m-7 0h13'} fill="none" stroke="#bce3d6" strokeWidth="1.25"/>
        <text x={w/2} y="-27">{meter(width)} m</text>
        <text transform="rotate(-90)" x={-d/2} y="-27">{meter(depth)} m</text>
        <g key={shape.label}>
          <polygon className="at-print" points={points} fill="#b3eddf22" stroke="#97c9be" strokeWidth="1"/>
          <polygon className="at-trace" points={points} fill="none" pathLength="1" stroke="#f8f6ee" strokeWidth="5" strokeLinejoin="round"/>
          {vertices.map(([x,y],i)=><circle key={i} cx={x*scale} cy={y*scale} r="3.3" stroke="#184043" fill="#ecfcf5"/>)}
        </g>
      </g>
    </svg>
    <figcaption>{shape.label}<output aria-live="polite">{valid?area.toLocaleString('de',{minimumFractionDigits:2,maximumFractionDigits:2})+' m²':'Maße prüfen'}</output></figcaption>
  </figure>
}
