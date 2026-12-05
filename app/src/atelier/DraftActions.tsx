import {useState} from 'react'
import {useLocation,useNavigate} from 'react-router-dom'
import {MoreHorizontal} from 'lucide-react'
import type {PlanDocument} from '@/types'
import {usePlanStore,loadLocalPlan} from '@/store/usePlanStore'
import {archiveDraft,draftKey,shareDraft} from './drafts'
import {AtelierDialog} from './Dialog'
export function DraftActions({doc}:{doc:PlanDocument}){
  const [dialog,setDialog]=useState(false),[name,setName]=useState(doc.title),[error,setError]=useState(''),[confirmDelete,setConfirmDelete]=useState(false)
  const go=useNavigate(),loc=useLocation()
  function done(){setDialog(false);go(loc.pathname+loc.search,{replace:true})}
  function rename(){
    if(!name.trim())return
    const next={...doc,title:name.trim(),updatedAt:new Date().toISOString()}
    try{
      archiveDraft(next)
      if(loadLocalPlan()?.id===doc.id)localStorage.setItem('omega.plan.current',JSON.stringify(next))
      if(usePlanStore.getState().doc?.id===doc.id)usePlanStore.getState().loadDocument(next)
      done()
    }catch{setError('Der neue Name konnte nicht gespeichert werden.')}
  }
  async function share(){
    try { await shareDraft(doc) } catch { setError('Die Projektdatei konnte nicht geteilt werden.') }
  }
  function remove(){
    // Eigene Bestätigung im Dialog statt Browser-confirm() (Claude, Runde 4).
    if(!confirmDelete){setConfirmDelete(true);return}
    localStorage.removeItem(draftKey(doc.id))
    if(loadLocalPlan()?.id===doc.id)localStorage.removeItem('omega.plan.current')
    if(usePlanStore.getState().doc?.id===doc.id)usePlanStore.setState({doc:null,past:[],future:[]})
    done()
  }
  return <><button className="at-icon at-draft-actions" aria-label={'Aktionen für '+doc.title} onClick={()=>{setName(doc.title);setError('');setConfirmDelete(false);setDialog(true)}}><MoreHorizontal size={17}/></button>
    {dialog&&<AtelierDialog title="Entwurf verwalten" close={()=>setDialog(false)}><label>Name <input value={name} onChange={e=>setName(e.target.value)} maxLength={140}/></label>
      <div className="at-links"><button onClick={rename}>Umbenennen</button><button onClick={()=>{try{archiveDraft({...doc,id:crypto.randomUUID(),title:doc.title+' · Kopie',updatedAt:new Date().toISOString()});done()}catch{setError('Die Kopie konnte nicht gespeichert werden.')}}}>Duplizieren</button>
      <button onClick={share}>Projektdatei teilen oder herunterladen</button><button onClick={remove} aria-describedby={confirmDelete?'draft-delete-confirm':undefined}>{confirmDelete?'Endgültig löschen':'Lokal löschen'}</button></div>{confirmDelete&&<p id="draft-delete-confirm" role="alert">„{doc.title}“ wird von diesem Gerät gelöscht. Zum Bestätigen noch einmal „Endgültig löschen“ wählen.</p>}{error&&<p role="alert">{error}</p>}</AtelierDialog>}</>
}
