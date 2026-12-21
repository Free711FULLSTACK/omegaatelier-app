import { useState } from 'react'
import { AtelierDialog } from './Dialog'

/** A scene clock, independent of the actual time and geographic sun position. */
export function Daylight({hour,setHour}:{hour:number;setHour:(value:number)=>void}){
  const [open,setOpen]=useState(false)
  const time=String(Math.floor(hour)).padStart(2,'0')+':'+String(Math.round(hour%1*60)).padStart(2,'0')
  const t=(hour-5)/18
  return <>
    <button className="day-clock" onClick={()=>setOpen(true)} aria-label="Lichtverlauf öffnen" aria-haspopup="dialog">
      <svg viewBox="0 0 34 22" width="30" fill="none" stroke="currentColor" aria-hidden>
        <path d="M1 18h32M3 18a14 14 0 0 1 28 0" strokeDasharray="2 2"/>
        <circle cx={17-14*Math.cos(t*Math.PI)} cy={18-14*Math.sin(t*Math.PI)} r="3" fill="currentColor"/>
      </svg>{time}
    </button>
    {open&&<AtelierDialog title="Lichtverlauf" close={()=>setOpen(false)}>
      <div className="day-study">
        <output htmlFor="day-range">{time} Uhr</output>
        <svg viewBox="0 0 300 94" fill="none" stroke="currentColor" aria-hidden>
          <path d="M0 80Q149 -60 300 80M0 81H300" strokeDasharray="2 3"/>
          {Array.from({length:37},(_,i)=><path key={i} d={'M'+i*300/36+' 81v'+(i%2?4:9)}/>)}
          <path d={'M'+t*300+' '+(80-280*t*(1-t))+'V81'} stroke="var(--rust)"/>
          <circle cx={t*300} cy={80-280*t*(1-t)} r="7" stroke="none" fill="var(--rust)"/>
        </svg>
        <input id="day-range" type="range" min="5" max="23" step=".25" value={hour} aria-label="Uhrzeit im Modell"
          aria-valuetext={time+' Uhr'} onChange={e=>setHour(e.target.valueAsNumber)}/>
        <div>{[5,8,11,14,17,20,23].map(h=><button key={h} onClick={()=>setHour(h)}>{h} h</button>)}</div>
      </div>
    </AtelierDialog>}
  </>
}
