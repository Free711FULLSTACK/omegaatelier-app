import { useEffect, useRef, useState } from 'react'
import { Scan, Layers, Moon, MoveHorizontal, RotateCcw, Sun, Sunset } from 'lucide-react'
import type { mountVilla } from './villa'

const names = ['Eiche','Kalkstein','Graphit']
const start = {hour:17, finish:0, open:false, inside:false, replay:0}

export function VillaStudy() {
  const canvas=useRef<HTMLCanvasElement>(null)
  const model=useRef<ReturnType<typeof mountVilla>>()
  const origin=useRef<{x:number;y:number}>()
  const [values,set]=useState(start)
  const [failed,fail]=useState(false)
  const [ready,show]=useState(false)
  useEffect(()=>{
    const node=canvas.current
    if(!node || failed)return
    let disposed=false
    const fallback=()=>{if(!disposed)fail(true)}
    node.addEventListener('webglcontextlost',fallback)
    // The film is the first view. Allocate the model's second context only
    // once the canvas enters the viewport or receives keyboard focus.
    let started=false
    const load=()=>{
      if(disposed||started)return
      started=true
      observer.disconnect()
      if(!node.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})){
        fallback()
        return
      }
      void import('./villa').then(({mountVilla})=>{
        if(disposed)return
        model.current=mountVilla(node,start)
        show(true)
      }).catch(fallback)
    }
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting))load()
    })
    observer.observe(node)
    node.addEventListener('focus',load)
    return ()=>{
      disposed=true
      observer.disconnect()
      node.removeEventListener('focus',load)
      node.removeEventListener('webglcontextlost',fallback)
      model.current?.dispose()
      model.current=undefined
    }
  },[failed])
  useEffect(()=>{model.current?.update(values)},[values,ready])
  const Light=values.hour>=20?Moon:values.hour>=17?Sunset:Sun
  const label=values.open?'Geschosse schließen':'Geschosse trennen'
  return <figure className="villa" data-inside={values.inside} data-night={values.hour>=19}>
    <i id="licht"/><i id="fassade"/>
    {failed ? <><img className="villa-fallback" src="/atelier/render.webp" alt="Haus am Feld im Abendlicht"/>
      <figcaption>3D ist auf diesem Gerät nicht verfügbar. <a href="#architektur">Hausansichten ansehen</a></figcaption></> : <>
      <canvas ref={canvas} tabIndex={0} aria-label="Hausmodell in 3D. Zum Drehen ziehen oder Pfeiltasten verwenden."
        onPointerDown={e=>{if(!e.isPrimary || e.button!==0)return
          e.currentTarget.setPointerCapture(e.pointerId);origin.current={x:e.clientX,y:e.clientY}}}
        onLostPointerCapture={()=>{origin.current=undefined}}
        onPointerMove={e=>{
          if(!origin.current||!e.isPrimary)return
          const {x,y}=origin.current
          model.current?.move((x-e.clientX)*.009,(e.clientY-y)*.005)
          origin.current={x:e.clientX,y:e.clientY}
        }}
        onKeyDown={e=>{
          if(e.altKey||e.ctrlKey||e.metaKey||!e.key.startsWith('Arrow'))return
          e.preventDefault()
          model.current?.move(e.key==='ArrowRight'?.2:e.key==='ArrowLeft'?-.2:0,
            e.key==='ArrowUp'?.12:e.key==='ArrowDown'?-.12:0)
        }}/>
      <div className="villa-tools">
        <span><MoveHorizontal size={15}/>Zum Drehen ziehen</span>
        <button type="button" aria-pressed={values.inside} aria-label="Erdgeschoss zeigen" title="Erdgeschoss zeigen" onClick={()=>set(v=>({...v,inside:!v.inside,open:false}))}>
          <Scan size={16}/> <span>Erdgeschoss</span><abbr aria-hidden="true">EG</abbr>
        </button>
        <button type="button" aria-pressed={values.open} onClick={()=>set(v=>({...v,inside:false,open:!v.open}))}>
          <Layers size={16}/> {label}
        </button>
        <button type="button" aria-label="Aufbau wiederholen" title="Aufbau wiederholen" onClick={()=>set({...start,replay:values.replay+1})}>
          <RotateCcw key={values.replay} size={16}/>
        </button>
      </div>
      {values.inside&&<span className="villa-caption" role="status">Erdgeschoss · Wohnen am Wasser</span>}
      <figcaption className="villa-bar">
        <label><Light key={Light.displayName} size={19}/><input aria-label="Sonnenstand" type="range" min="7" max="23" step="0.25"
          value={values.hour} aria-valuetext={stamp(values.hour)+' Uhr'} onChange={e=>set({...values,hour:e.target.valueAsNumber})}/>
          <output>{stamp(values.hour)}</output></label>
        <div role="group" aria-label="Fassadenmaterial">
          <span key={values.finish}>{names[values.finish]}</span>
          {names.map((name,i)=><button key={name} title={name} aria-label={name} aria-pressed={i===values.finish}
            onClick={()=>set({...values,finish:i})}><i/></button>)}
        </div>
      </figcaption>
    </>}
  </figure>
}

function stamp(h:number) {
  return String(Math.floor(h)).padStart(2,'0')+':'+String(h%1*60).padStart(2,'0')
}
