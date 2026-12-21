import { useEffect, useRef } from 'react'
import { Check, RotateCcw, RotateCw, X } from 'lucide-react'
import { finishesFor } from '@/lib/materialSlots'
import { FURNITURE } from '@/data/furniture'
import type { PlacedFurniture } from '@/types'

export type FinishDraft = {piece:PlacedFurniture; original:PlacedFurniture; turn:number; comparing:boolean}

export function FinishBench({draft, change, close}:{
  draft:FinishDraft
  change:(next:FinishDraft)=>void
  close:(apply:boolean)=>void
}){
  const {piece,turn}=draft
  const item=FURNITURE.find(f=>f.id===piece.furnitureId)
  const [w,d]=piece.size??item?.size??[60,60]
  const finishes=finishesFor(piece.furnitureId)
  const base=/^(boxspringbett|essstuhl-[1-4])$/.test(piece.furnitureId)?'fabricAnthracite':
    piece.furnitureId==='shoe-rack'?'oak':
    piece.furnitureId.startsWith('table-dining')&&Math.max(w,d)<=Math.min(w,d)*1.25?'darkOak':finishes[0]?.key==='oak'?'walnut':'fabricBeige'
  const selected=finishes.find(slot=>slot.key===(piece.materialKey??base))
  const original=finishes.find(slot=>slot.key===(draft.original.materialKey??base))
  const ref=useRef<HTMLElement>(null)
  useEffect(()=>{
    const previous=document.activeElement
    ref.current?.querySelector<HTMLElement>('[aria-pressed=true],button')?.focus({preventScroll:true})
    return ()=>{if(previous instanceof HTMLElement) previous.focus({preventScroll:true})}
  },[])
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.key==='Escape'){ e.preventDefault(); close(false) }
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[close])
  return <section ref={ref} className="finish-bench" aria-label="Möbelstudio">
    <div className="finish-caption">
      <small>{w} × {d} cm</small>
      <h2>{item?.name}</h2>
      <output>{draft.comparing?original?.label:selected?.label}</output>
      <div className="finish-compare" role="group" aria-label="Material vergleichen">
        <button aria-pressed={draft.comparing} onClick={()=>change({...draft,comparing:true})}>Original</button>
        <button aria-pressed={!draft.comparing} onClick={()=>change({...draft,comparing:false})}>Probe</button>
      </div>
    </div>
    <div className="finish-tray">
      <div className="finish-samples" role="group" aria-label="Ausführung">
        {finishes.map(slot=><button key={slot.key} title={slot.label} aria-label={slot.label}
          aria-pressed={slot===selected} onClick={()=>change({...draft,comparing:false,piece:{...piece,materialKey:slot.key}})}>
          <i style={{backgroundColor:slot.swatch}} data-grain={slot.key.startsWith('fabric')?'fabric':slot.key.startsWith('leather')?'leather':'wood'}/>
        </button>)}
      </div>
      <div className="finish-actions">
        <button aria-label="Ansicht links drehen" onClick={()=>change({...draft,turn:turn-1})}><RotateCcw size={18}/></button>
        <button aria-label="Ansicht rechts drehen" onClick={()=>change({...draft,turn:turn+1})}><RotateCw size={18}/></button>
        <button aria-label="Vorschau verwerfen" onClick={()=>close(false)}><X size={19}/></button>
        <button disabled={draft.comparing} onClick={()=>close(true)}><Check size={18}/>Übernehmen</button>
      </div>
    </div>
  </section>
}
