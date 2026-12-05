import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {useAuthStore} from '@/store/useAuthStore'
import {supabase,supabaseReady} from '@/lib/supabase'
import {draftKey,localDrafts} from './drafts'
import {parsePlanJSON} from '@/lib/planSchema'
export const pendingBackup='omega.atelier.pending-backup'
export default function Backup(){
  const user=useAuthStore(s=>s.user)
  const [progress,setProgress]=useState(''),[run,setRun]=useState(0),[failed,setFailed]=useState(false)
  useEffect(()=>{
    if(!user||!supabaseReady)return
    let ids:string[]
    try{ids=JSON.parse(sessionStorage.getItem(pendingBackup)??'[]')}catch{return}
    if(!Array.isArray(ids)||!ids.length)return
    let live=true
    async function copy(){
      let copied=0
      for(const id of ids){
        if(!live)return
        const plan=parsePlanJSON(localStorage.getItem(draftKey(id)))??localDrafts().find(d=>d.id===id)
        if(!plan)continue
        setProgress('Cloud-Sicherung · '+(copied+1)+' von '+ids.length)
        const {error}=await supabase.rpc('back_up_local_design',{snapshot:plan})
        if(!live)return
        if(error){setProgress('Cloud-Sicherung unterbrochen. Deine lokalen Entwürfe sind weiterhin verfügbar.');setFailed(true);return}
        copied++
      }
      if(live){sessionStorage.removeItem(pendingBackup);setProgress(copied+' Entwürfe in der Cloud gesichert.')}
    }
    void copy();return()=>{live=false}
  },[user,run])
  if(!progress)return null
  return <div className="at-note" role="status">{progress} {failed?<button onClick={()=>{setFailed(false);setRun(run+1)}}>Erneut versuchen</button>:<Link to="/app/projektverwaltung">Cloud-Entwürfe öffnen</Link>}</div>
}
