import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, LockKeyhole, LockKeyholeOpen, PencilRuler } from 'lucide-react'
import type { Floor, PlacedFurniture, Tool } from '@/types'
import { FURNITURE } from '@/data/furniture'
import { usePlanStore } from '@/store/usePlanStore'
import { pointInPolygon, uuid } from '@/lib/utils'
import { AtelierDialog } from './Dialog'
import { placeInPlan } from './placement'

/** Architectural symbols are drawn in plan view, like the objects they place. */
const symbols = {
  select:'M5 3l14 10-7 1-4 6z M13 14l5 7',
  pan:'M9 5l3-3 3 3 M12 2v20 M9 19l3 3 3-3 M5 9l-3 3 3 3 M2 12h20 M19 9l3 3-3 3',
  wall:'M4 20V4h16v4H8v12z M4 10l6-6 M10 8l4-4 M4 16l4-4 M15 8l4-4',
  room:'M14 20H4V4h16v16h-2 M4 11h7V4 M14 20v-4a4 4 0 0 1 4 4',
  door:'M2 17h4v3H2z M18 17h4v3h-4z M6 18V6a12 12 0 0 1 12 12',
  window:'M2 9h4v6H2z M18 9h4v6h-4z M6 10h12 M6 14h12 M12 10v4 M5 5h14',
  label:'M4 8V4h16v4 M12 4v16 M8 20h8',
  measure:'M3 5v14 M21 5v14 M2 12h20 M6 9l-3 3 3 3 M18 9l3 3-3 3 M9 5v2 M15 5v2',
}
export function ToolSymbol({tool}:{tool:Tool}){
  if(!(tool in symbols)) return <PencilRuler size={21} aria-hidden/>
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
    strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={symbols[tool as keyof typeof symbols]}/>
  </svg>
}

export function ScaleRule({zoom}:{zoom:number}){
  const length=[1000,500,200,100,50,20,10,5].find(cm=>cm*zoom<=96)??5
  return <div className="draw-scale" aria-label="Maßstab">
    <i style={{width:length*zoom}}/>{length>=100?length/100+' m':length+' cm'}
  </div>
}

export function FirstRoom({choose,add}:{choose:(tool:Tool)=>void;add:()=>void}){
  return <section className="draw-empty" aria-label="Erster Raum">
    <svg viewBox="0 0 186 112" fill="none" aria-hidden>
      <path d="M22 30h143v69H22z" fill="currentColor" opacity=".045"/>
      <path d="M22 21V7m143 14V7M15 14h157M28 9L17 20m153-11-11 11M10 30v69M4 30h12M4 99h12" stroke="currentColor"/>
      <path d="M67 99H22V30h143v69h-68M119 30v34h46" stroke="currentColor" strokeWidth="4" pathLength="1"/>
      <path d="M67 100V70a30 30 0 0 1 30 30M44 30h41" stroke="currentColor" strokeWidth="1.5"/>
      <path d="M44 30h41" stroke="white" strokeWidth="2"/>
    </svg>
    <h2>Dein erster Raum</h2>
    <p>Setze zwei gegenüberliegende Ecken oder starte mit einem Raum von 5 × 4 m.</p>
    <div><button onClick={()=>choose('room')}>Ecken setzen</button><button onClick={add}>20 m² einfügen</button></div>
  </section>
}

export function PieceControls({piece,floor}:{piece:PlacedFurniture;floor:Floor}){
  const update=usePlanStore(s=>s.updateDoc)
  const select=usePlanStore(s=>s.setSelection)
  const [editing,edit]=useState(false)
  const [w,d]=piece.size??FURNITURE.find(f=>f.id===piece.furnitureId)?.size??[60,60]
  function copy(){
    const id=uuid()
    const next=placeInPlan({...piece,id,size:[w,d],locked:false},{x:piece.position.x+30,y:piece.position.y+30},floor.extent,0)
    next.roomId=floor.rooms.find(r=>pointInPolygon(next.position,r.polygon))?.id
    update(doc=>doc.floors.find(f=>f.id===floor.id)?.furniture.push(next))
    select({type:'furniture',ids:[id]})
  }
  function change(patch:Partial<PlacedFurniture>){
    update(doc=>{
      const item=doc.floors.find(f=>f.id===floor.id)?.furniture.find(p=>p.id===piece.id)
      if(item)Object.assign(item,patch)
    })
  }
  return <>
    <button className="draw-size" title="Maße und Winkel bearbeiten" aria-label={'Maße bearbeiten, '+w+' mal '+d+' Zentimeter'}
      disabled={piece.locked} onClick={()=>edit(true)}><PencilRuler size={17}/><span>{w} × {d} cm</span></button>
    <button aria-label="Möbel duplizieren" title="Duplizieren" onClick={copy}><Copy size={17}/></button>
    <button aria-pressed={!!piece.locked} aria-label="Position sperren" title={piece.locked?'Entsperren':'Position sperren'}
      onClick={()=>change({locked:!piece.locked})}>{piece.locked?<LockKeyhole size={17}/>:<LockKeyholeOpen size={17}/>}</button>
    {editing&&createPortal(<PieceDialog width={w} depth={d} angle={piece.rotation??0} close={()=>edit(false)} save={patch=>{change(patch);edit(false)}}/>,document.querySelector('.at-editor')!)}
  </>
}

function PieceDialog({width,depth,angle,close,save}:{width:number;depth:number;angle:number;close:()=>void;save:(p:Partial<PlacedFurniture>)=>void}){
  return <AtelierDialog title="Maße und Winkel" close={close}>
    <form className="draw-dimensions" onSubmit={e=>{
      e.preventDefault()
      const fields=new FormData(e.currentTarget)
      save({size:[Number(fields.get('width')),Number(fields.get('depth'))],rotation:(Number(fields.get('angle'))%360+360)%360})
    }}>
      <label>Breite in cm<input name="width" type="number" min="10" max="1000" step="any" defaultValue={width} required/></label>
      <label>Tiefe in cm<input name="depth" type="number" min="10" max="1000" step="any" defaultValue={depth} required/></label>
      <label>Drehung in Grad<input name="angle" type="number" min="-360" max="360" step="any" defaultValue={angle} required/></label>
      <button className="at-pill"><Check size={17}/>Übernehmen</button>
    </form>
  </AtelierDialog>
}
