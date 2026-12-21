import { useState } from 'react'
import { Check } from 'lucide-react'
import type { Material, SurfaceKind } from '@/data/materials'
import { materialsForSurface, resolveCeilingMaterial, resolveFloorMaterial, resolveSurfaceMaterialId, resolveWallMaterial } from '@/lib/materials'
import type { Room, Wall } from '@/types'
import { areaM2, swatch } from './RoomInspector'
import './surface-book.css'

const surfaces = {floor:'Boden', wall:'Wände', ceiling:'Decke'}
const resolve = {floor:resolveFloorMaterial, wall:resolveWallMaterial, ceiling:resolveCeilingMaterial}
const measure = new Intl.NumberFormat('de-DE',{maximumFractionDigits:2})

export function SurfaceBook({surface, select, rooms, room, chooseRoom, wall, apply}:{
  surface:SurfaceKind
  select:(surface:SurfaceKind)=>void
  rooms:Room[]
  room?:Room
  chooseRoom:(id:string)=>void
  wall?:Wall
  apply:(surface:SurfaceKind,id:string)=>void
}){
  const single=surface==='wall'&&wall
  const current=single?resolveSurfaceMaterialId(single.materialId,'wall'):room&&resolve[surface](room)
  return <>
    <div className="at-tabs" role="group" aria-label="Fläche">
      {(Object.keys(surfaces) as SurfaceKind[]).map(k=><button key={k} aria-pressed={k===surface}
        onClick={()=>select(k)}>{surfaces[k]}</button>)}
    </div>
    {!current?<p>Schließe zuerst einen Raum oder wähle eine Wand.</p>:<>
      <div className="sample-target">
        {single?'Ausgewählte Wand':rooms.length>1?<select aria-label="Raum" value={room?.id} onChange={e=>chooseRoom(e.target.value)}>
          {rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
        </select>:room?.name}
        {room&&!single&&<small>{measure.format(areaM2(room.polygon))} m² Grundfläche</small>}
      </div>
      <Spreads key={surface+(single?single.id:room?.id)} surface={surface} current={current} apply={id=>apply(surface,id)}/>
    </>}
  </>
}

// Direct selection remains a single click. Comparing is entirely local to
// this surface and target, including when switching rooms or dismissing it.
function Spreads({surface,current,apply}:{surface:SurfaceKind;current:Material;apply:(id:string)=>void}){
  const [comparing,compare]=useState(false)
  const [trial,tryOut]=useState(current)
  const [highlight,show]=useState<Material>()
  const sample=comparing?trial:highlight??current
  return <div className="sample-book" data-compare={comparing}>
    <div className="sample-proof">
      <div className="sample-plates">
        {comparing&&<figure><i style={swatch(current.id)}/><figcaption>Original<br/>{current.name}</figcaption></figure>}
        <figure><i key={sample.id} style={swatch(sample.id)}/><figcaption aria-live={comparing?'polite':'off'}>
          {comparing?'Probe':sample.id===current.id?'Im Plan':'Muster'}<br/>{sample.name}
        </figcaption></figure>
      </div>
      <div className="sample-tools">
        <button aria-pressed={comparing} onClick={()=>{compare(!comparing);tryOut(current);show(undefined)}}>
          {comparing?'Abbrechen':'Muster vergleichen'}
        </button>
        {comparing&&<button disabled={trial.id===current.id} onClick={()=>apply(trial.id)}>Übernehmen</button>}
      </div>
    </div>
    <div className="at-swatches" role="group" aria-label={comparing?'Probe auswählen':'Material anwenden'}>
      {materialsForSurface(surface).map(m=><button key={m.id}
        aria-pressed={m.id===(comparing?trial:current).id}
        onPointerEnter={()=>show(m)} onPointerLeave={()=>show(undefined)}
        onFocus={()=>show(m)} onBlur={()=>show(undefined)}
        onClick={()=>comparing?tryOut(m):apply(m.id)}>
        <i style={swatch(m.id)}><Check size={18}/></i>{m.name}
      </button>)}
    </div>
  </div>
}
