import { ToolSymbol, ScaleRule } from './PlanInstruments'
import { useSelectionMotion } from '@/ui/useSelectionMotion'
import { useState } from 'react'
import { AppWindow, Check, DoorOpen, Grid3x3, Hand, Image as ImageIcon, Layers, LibraryBig, Magnet, Maximize, Minimize, Minus, MousePointer2, Paintbrush, PenLine, Plus, Ruler, Scan, Square, Type, X, type LucideIcon } from 'lucide-react'
import { usePlanStore } from '@/store/usePlanStore'
import type { Floor, Tool } from '@/types'
import { AtelierDialog } from './Dialog'

export const drawingTools:[Tool,string,string,LucideIcon][]=[
  ['select','Auswahl','V',MousePointer2],['pan','Verschieben','H',Hand],
  ['wall','Wand','W',PenLine],['room','Raum','R',Square],
  ['door','Tür','D',DoorOpen],['window','Fenster','F',AppWindow],
  ['label','Text','T',Type],['measure','Messen','M',Ruler],
]
const guidance:Partial<Record<Tool,string>>={
  wall:'Ecken setzen · Zum Schließen den Anfang antippen',
  room:'Zwei gegenüberliegende Ecken antippen',
  door:'Anfang und Ende der Tür setzen',window:'Anfang und Ende des Fensters setzen',
  measure:'Zwei Punkte für den Abstand wählen',pan:'Zum Verschieben ziehen',label:'Text im Plan platzieren',
  device:'Position für das Gerät wählen',furniture:'Position für das Möbel wählen',
}

type Props={
  floor:Floor; desktop:boolean; tool:Tool; choose:(tool:Tool)=>void
  photo:boolean; togglePhoto:()=>void; devices:boolean; toggleDevices:()=>void
  dims:boolean; toggleDims:()=>void; full:boolean; toggleFull:()=>void
  library:boolean; toggleLibrary:()=>void; material:()=>void
  unit:'m'|'cm'; setUnit:(unit:'m'|'cm')=>void
  zoom:(factor:number)=>void; fit:()=>void; time:string; Light:LucideIcon; nextLight:()=>void
}
export function PlanTools({floor,desktop,tool,choose,photo,togglePhoto,devices,toggleDevices,
  dims,toggleDims,full,toggleFull,library,toggleLibrary,material,unit,setUnit,zoom,fit,time,Light,nextLight}:Props){
  const [dialog,open]=useState<'tools'|'layers'|null>(null)
  const settings=usePlanStore(s=>s.doc!.settings)
  const scale=usePlanStore(s=>s.viewport.zoom)
  const percent=Math.round(scale*100)
  const palette=useSelectionMotion<HTMLDivElement>(tool)
  const update=usePlanStore(s=>s.updateDoc)
  const toggleLayer=(key:'furniture'|'devices'|'labels')=>update(d=>{
    const f=d.floors.find(x=>x.id===floor.id)
    if(f)f.layers[key]=!f.layers[key]
  },{history:false})
  const toggleSetting=(key:'snap'|'showGrid')=>update(d=>{d.settings[key]=!d.settings[key]},{history:false})
  const layers=[
    ['Wandmaße',dims,toggleDims],
    ['Raumnamen',floor.layers.labels,()=>toggleLayer('labels')],
    ['Möbel',floor.layers.furniture,()=>toggleLayer('furniture')],
    ['Smart-Home-Geräte',floor.layers.devices && devices,()=>{
      if (!floor.layers.devices) toggleLayer('devices')
      if (!devices || floor.layers.devices) toggleDevices()
    }],
    ['Raster',settings.showGrid,()=>toggleSetting('showGrid')],
    ['Am Raster einrasten',settings.snap,()=>toggleSetting('snap')],
  ] as const
  const tools=<div ref={palette} className="draw-palette ui-selection" role="group" aria-label="Zeichenwerkzeuge">
    {drawingTools.map(([value,name,shortcut])=>
      <button key={value} aria-label={name} title={name+' ('+shortcut+')'} aria-keyshortcuts={shortcut}
        aria-pressed={tool===value} onClick={()=>{choose(value);open(null)}}>
        <ToolSymbol tool={value}/><span>{name}</span><kbd>{shortcut}</kbd>
      </button>)}
  </div>
  const active=drawingTools.find(t=>t[0]===tool)
  const Active=active?.[3]??PenLine
  return <>
    {desktop&&tools}
    <ScaleRule zoom={scale}/>
    <div className="draw-zoom" role="group" aria-label="Zoom">
      <button onClick={()=>zoom(1/1.2)} aria-label="Verkleinern"><Minus size={16}/></button>
      <button onClick={fit} title="Grundriss einpassen" aria-label="Grundriss einpassen"><Scan size={16}/>{percent} %</button>
      <button onClick={()=>zoom(1.2)} aria-label="Vergrößern"><Plus size={16}/></button>
      {desktop&&<button aria-label={full?'Vollbild beenden':'Vollbild'} title="Vollbild" onClick={toggleFull}>{full?<Minimize size={17}/>:<Maximize size={17}/>}</button>}
    </div>
    <div className="draw-dock" role="group" aria-label="Plan bearbeiten">
      {!desktop&&<button onClick={()=>open('tools')} aria-haspopup="dialog"><ToolSymbol tool={tool}/>{tool==='select'?'Zeichnen':active?.[1]??'Werkzeug'}</button>}
      <button onClick={toggleLibrary} aria-expanded={library} className="draw-add"><LibraryBig size={19}/>Bibliothek</button>
      <button onClick={material}><Paintbrush size={18}/>Material</button>
      <button className="draw-photo" aria-pressed={photo} onClick={togglePhoto}><ImageIcon size={18}/>Fotoplan</button>
      {photo&&desktop&&<button onClick={nextLight} title="Tageszeit wechseln"><Light key={time} className="at-sunrise" size={18}/>{time}</button>}
      <button onClick={()=>open('layers')} aria-haspopup="dialog"><Layers size={18}/>Ebenen</button>
      {desktop&&<button aria-label="Am Raster einrasten" aria-pressed={settings.snap} onClick={()=>toggleSetting('snap')} title="Am Raster einrasten"><Magnet size={17}/></button>}
    </div>
    {guidance[tool]&&!dialog&&!library&&<div className="draw-hint" role="status">
      <Active size={16}/><span>{guidance[tool]}</span>
      <button onClick={()=>choose('select')} aria-label="Werkzeug beenden"><X size={17}/></button>
    </div>}
    {dialog&&<AtelierDialog title={dialog==='tools'?'Zeichnen':'Ebenen und Raster'} close={()=>open(null)}>
      {dialog==='tools'?tools:<div className="draw-options">
        {layers.map(([label,enabled,onChange])=><button role="switch" aria-checked={!!enabled} key={label} onClick={onChange}>
          {label}<i>{enabled&&<Check size={14}/>}</i>
        </button>)}
        <label>Einheit<select value={unit} onChange={e=>setUnit(e.target.value as 'm'|'cm')}><option value="m">Meter</option><option value="cm">Zentimeter</option></select></label>
        <label><span><Grid3x3 size={15}/>Rasterschritt</span>
          <select value={settings.snapStep} onChange={e=>{const step=Number(e.target.value);update(d=>{d.settings.snapStep=step;d.settings.gridSize=step},{history:false})}}>
            {[...new Set([5,10,25,50,100,settings.snapStep])].sort((a,b)=>a-b).map(n=><option key={n} value={n}>{unit==='m'?(n/100).toLocaleString('de')+' m':n+' cm'}</option>)}
          </select>
        </label>
        {photo&&<button onClick={nextLight}>Tageszeit<span><Light size={18}/>{time}</span></button>}
        <button className="at-pill" onClick={()=>open(null)}>Fertig</button>
      </div>}
    </AtelierDialog>}
  </>
}
