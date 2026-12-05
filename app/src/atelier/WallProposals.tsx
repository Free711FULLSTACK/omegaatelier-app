import {useEffect,useRef,useState} from 'react'
import {useSearchParams} from 'react-router-dom'
import {usePlanStore} from '@/store/usePlanStore'
import {useAuthStore} from '@/store/useAuthStore'
import {supabase,supabaseReady} from '@/lib/supabase'
import {CREDIT_COSTS} from '@/lib/entitlements'
import {AtelierDialog} from './Dialog'
export function WallProposals(){
  const doc=usePlanStore(s=>s.doc)!,update=usePlanStore(s=>s.updateDoc),user=useAuthStore(s=>s.user)
  const under=doc.underlay
  const [query,setQuery]=useSearchParams()
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[lines,setLines]=useState<number[][]>([]),[omitted,setOmitted]=useState<number[]>([])
  const job=query.get('wandjob'),attempt=useRef('')
  useEffect(()=>{
    if(!job||!user||!under)return
    let live=true
    const refresh=async()=>{
      const {data,error}=await supabase.from('ai_jobs').select('status,error,params,wall_proposals').eq('id',job).eq('kind','detect-walls').eq('user_id',user.id).maybeSingle()
      if(!live)return
      if(error||!data){setErr('Der Vorschlag konnte nicht geladen werden.');setBusy(false);return}
      if(data.params.designId!==doc.id||data.params.floorId!==under!.floorId)return
      // Endzustand erreicht → Abfrage beenden (Claude, Runde 4: lief vorher weiter, bis der URL-Parameter weg war).
      if(data.status==='failed'){setErr('Der Bilddienst konnte keine Wände vorschlagen.');setBusy(false);clearInterval(t)}
      if(data.status==='done'){setLines(data.wall_proposals??[]);setOpen(true);setBusy(false);clearInterval(t)}
    }
    const t=setInterval(refresh,4500);void refresh()
    return()=>{live=false;clearInterval(t)}
  },[job,user,doc.id,under?.floorId])
  if(!under||under.floorId!==doc.activeFloorId)return null
  async function start(){
    if(!under||busy||!user)return
    setBusy(true);setErr('')
    const id=attempt.current||crypto.randomUUID();attempt.current=id
    const {data,error}=await supabase.functions.invoke('ai-jobs',{body:{id,kind:'detect-walls',params:{designId:doc.id,floorId:under.floorId,quality:'standard'},image:under.image}})
    if(error||!data?.id){setErr('Auftrag nicht bestätigt. Prüfe Verbindung und Guthaben.');setBusy(false);return}
    const next=new URLSearchParams(query);next.set('wandjob',data.id);setQuery(next,{replace:true});attempt.current=''
  }
  function close(){const next=new URLSearchParams(query);next.delete('wandjob');setQuery(next,{replace:true});setOpen(false);setLines([]);setOmitted([])}
  function apply(){if(!under)return
    update(d=>{const f=d.floors.find(f=>f.id===under.floorId)!;lines.forEach(([x,y,a,b],i)=>{
      if(!omitted.includes(i)&&!f.walls.some(w=>w.id===job+'-'+i))f.walls.push({id:job+'-'+i,a:{x:x*under.widthCm,y:y*under.heightCm},b:{x:a*under.widthCm,y:b*under.heightCm},thickness:14})
    })});close()
  }
  return <><button className="at-pill at-detect" disabled={busy} onClick={()=>setOpen(true)}>{busy?'Wände werden erkannt …':'Wände erkennen'}</button>{open&&<AtelierDialog wide title="Wände erkennen" close={close}>{lines.length?<><p>Tippe auf eine gestrichelte Wand, um sie aus der Auswahl zu nehmen.</p><svg className="at-calibrate" viewBox={'0 0 '+under.widthCm+' '+under.heightCm}><image href={under.image} width={under.widthCm} height={under.heightCm}/>{lines.map(([x,y,a,b],i)=><line key={i} x1={x*under.widthCm} y1={y*under.heightCm} x2={a*under.widthCm} y2={b*under.heightCm} stroke={omitted.includes(i)?'#999':'#bf642f'} strokeWidth={4} strokeDasharray="7 3" vectorEffect="non-scaling-stroke" onClick={()=>setOmitted(s=>s.includes(i)?s.filter(n=>n!==i):[...s,i])}/>)}</svg><button className="at-pill" onClick={apply}>{lines.length-omitted.length} Wände übernehmen</button></>:<><p>{!supabaseReady||!user?'Die automatische Erkennung benötigt eine Cloud-Verbindung und ein angemeldetes Konto.':'Die KI analysiert die Unterlage. Du prüfst die Vorschläge vor der Übernahme.'}</p><button className="at-pill" disabled={!supabaseReady||!user||busy} onClick={start}>{busy?'Erkennung läuft …':'Unterlage analysieren ✦'+CREDIT_COSTS.detectWalls}</button></>}{err&&<p role="alert">{err}</p>}</AtelierDialog>}</>
}
