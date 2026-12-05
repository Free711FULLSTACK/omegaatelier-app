import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Heart, Bookmark, MessageCircle, UserPlus } from 'lucide-react'
import { useAuthStore } from '@/store/useAuthStore'
import { supabase, supabaseReady } from '@/lib/supabase'
import { coercePlan } from '@/lib/planSchema'
import { createBlankPlan } from '@/data/templates'
import type { PlanDocument } from '@/types'
import { FloorThumb } from './FloorThumb'
import { AtelierDialog } from './Dialog'
import { relative } from './drafts'
import type { OpenPlan } from './Creation'
type Post={id:string;user_id:string;title:string;author_name:string;layout:unknown}
export function Community({drafts,open,saved=false}:{drafts:PlanDocument[];open:OpenPlan;saved?:boolean}){
  const user=useAuthStore(s=>s.user)
  const [posts,setPosts]=useState<Post[]>([]),[likes,setLikes]=useState<string[]>([]),[saves,setSaves]=useState<string[]>([]),[follows,setFollows]=useState<string[]>([])
  const [publish,setPublish]=useState(false),[selected,setSelected]=useState(''),[name,setName]=useState(''),[err,setErr]=useState(''),[version,setVersion]=useState(0),[busy,setBusy]=useState(false)
  useEffect(()=>{
    let live=true
    if(!supabaseReady)return
    async function read(){
      const get=await supabase.from('posts').select('id,user_id,title,author_name,layout').order('created_at',{ascending:false}).limit(100)
      if(!live)return
      if(get.error){setErr('Die Veröffentlichungen sind derzeit nicht erreichbar.');return}
      setPosts(get.data??[])
      if(user){
        const [l,s,f]=await Promise.all([supabase.from('likes').select('post_id').eq('user_id',user.id),supabase.from('saves').select('post_id').eq('user_id',user.id),supabase.from('follows').select('target_id').eq('user_id',user.id)])
        if(live){setLikes(l.data?.map(x=>x.post_id)??[]);setSaves(s.data?.map(x=>x.post_id)??[]);setFollows(f.data?.map(x=>x.target_id)??[])}
      }
    }
    void read();return()=>{live=false}
  },[user,version])
  async function toggle(table:'likes'|'saves'|'follows',key:string){
    if(!user||busy)return
    setBusy(true)
    const col=table==='follows'?'target_id':'post_id',present=(table==='likes'?likes:table==='saves'?saves:follows).includes(key)
    const {error}=await (present?supabase.from(table).delete().eq('user_id',user.id).eq(col,key):supabase.from(table).insert({user_id:user.id,[col]:key}))
    setBusy(false);if(error)setErr('Die Änderung konnte nicht gespeichert werden.');else setVersion(v=>v+1)
  }
  async function submit(){
    const doc=drafts.find(d=>d.id===selected)
    if(!doc||!user||!name.trim()||busy)return
    // Build an explicit public projection. Keep private geodata, photos, devices
    // and account metadata out of the published document.
    const snapshot=createBlankPlan(doc.title.slice(0,140))
    const f=doc.floors.find(f=>f.id===doc.activeFloorId)!,out=snapshot.floors[0]
    out.extent=f.extent
    out.rooms=f.rooms.map(r=>({id:r.id,name:r.name,polygon:r.polygon,floorMaterialId:r.floorMaterialId,wallMaterialId:r.wallMaterialId}))
    out.walls=f.walls.map(w=>({id:w.id,a:w.a,b:w.b,thickness:w.thickness,subtype:w.subtype,openingWidth:w.openingWidth}))
    out.furniture=f.furniture.map(o=>({id:o.id,furnitureId:o.furnitureId,position:o.position,rotation:o.rotation,size:o.size}))
    setBusy(true)
    const {error}=await supabase.from('posts').insert({user_id:user.id,author_name:name.trim(),title:snapshot.title,layout:snapshot})
    setBusy(false);if(error){setErr('Veröffentlichung fehlgeschlagen.');return}
    setPublish(false);setVersion(v=>v+1)
  }
  const visible=posts.filter(p=>!saved||likes.includes(p.id)||saves.includes(p.id))
  return <section><div className="at-sectiontitle"><h2>{saved?'Gespeicherte Ideen':'Veröffentlichungen'}</h2>{user&&!saved&&<button className="at-pill alt" onClick={()=>setPublish(true)}>Entwurf veröffentlichen</button>}</div>
    {!visible.length&&<p className="at-empty">{saved?'Hier erscheinen deine gespeicherten und gelikten Veröffentlichungen.':'Noch keine veröffentlichten Entwürfe verfügbar.'}</p>}{err&&<p role="alert">{err}</p>}
    <div className="at-grid">{visible.map(p=>{const d=coercePlan(p.layout);if(!d)return null;return <article className="at-card" key={p.id}><div className="at-thumb"><FloorThumb floor={d.floors[0]}/></div><strong>{p.title}</strong><small>{p.author_name}</small>
      <button className="at-pill alt" onClick={()=>open({...d,id:crypto.randomUUID(),updatedAt:new Date().toISOString()})}>Als Entwurf öffnen</button>
      {user&&<div className="at-row">{([['likes',p.id,Heart,'Gefällt mir',likes],['saves',p.id,Bookmark,'Speichern',saves],['follows',p.user_id,UserPlus,'Folgen',follows]] as const).filter(([t])=>t!=='follows'||user.id!==p.user_id).map(([table,key,Icon,text,ids])=><button className="at-icon" disabled={busy} key={table} title={text} aria-label={text} aria-pressed={ids.includes(key)} onClick={()=>toggle(table,key)}><Icon size={16} fill={ids.includes(key)?'currentColor':'none'}/></button>)}</div>}</article>})}</div>
    {publish&&<AtelierDialog title="Entwurf veröffentlichen" close={()=>setPublish(false)}><p>Die aktive Etage wird mit Wänden, Raumnamen und Möbeln für alle sichtbar. Andere können eine Kopie öffnen.</p><label>Entwurf<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Bitte wählen</option>{drafts.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}</select></label><label>Öffentlicher Name<input maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label><button className="at-pill" disabled={!selected||!name.trim()||busy} onClick={submit}>Jetzt veröffentlichen</button></AtelierDialog>}</section>
}
export function Notices(){
  const user=useAuthStore(s=>s.user),[items,setItems]=useState<{id:string;title:string;route:string;created_at:string}[]>([]),[err,setErr]=useState('')
  useEffect(()=>{
    if(!user)return
    let live=true
    async function read(){const {data,error}=await supabase.from('notifications').select('*').order('created_at',{ascending:false}).limit(100);if(live){setItems(data??[]);setErr(error?'Benachrichtigungen konnten nicht geladen werden.':'')}}
    const ch=supabase.channel('atelier-notices').on('postgres_changes',{event:'INSERT',schema:'public',table:'notifications',filter:'user_id=eq.'+user.id},read).subscribe();void read()
    return()=>{live=false;void supabase.removeChannel(ch)}
  },[user])
  return <><h1>Benachrichtigungen</h1>{err||(!items.length&&<p className="at-empty">Du hast noch keine Benachrichtigungen.</p>)}<div className="at-links">{items.map(i=><Link key={i.id} to={(i.route.startsWith('/app/')||i.route.startsWith('/plan/draft-'))?i.route:'/app'}>{i.title} · {relative(i.created_at)}</Link>)}</div></>
}
export function Messages(){
  const user=useAuthStore(s=>s.user)
  const [partners,setPartners]=useState<{id:string;name:string}[]>([]),[selected,setSelected]=useState(''),[thread,setThread]=useState(''),[messages,setMessages]=useState<{id:string;body:string;user_id:string}[]>([]),[body,setBody]=useState(''),[err,setErr]=useState('')
  useEffect(()=>{
    if(!user)return
    let live=true
    void Promise.all([supabase.from('follows').select('*'),supabase.from('posts').select('user_id,author_name')]).then(([fs,ps])=>{
      if(!live)return
      if(fs.error||ps.error){setErr('Nachrichten sind derzeit nicht erreichbar.');return}
      const outgoing=fs.data.filter(f=>f.user_id===user.id).map(f=>f.target_id)
      setPartners(outgoing.filter(id=>fs.data.some(f=>f.user_id===id&&f.target_id===user.id)).map(id=>({id,name:ps.data.find(p=>p.user_id===id)?.author_name??'Atelier-Mitglied'})))
    });return()=>{live=false}
  },[user])
  useEffect(()=>{
    if(!selected||!user)return
    let live=true
    async function enter(){
      const [a,b]=[selected,user!.id].sort()
      const lookup=()=>supabase.from('conversations').select('id').eq('first_user',a).eq('second_user',b).maybeSingle()
      let {data}=await lookup()
      if(!data){await supabase.from('conversations').insert({first_user:a,second_user:b});data=(await lookup()).data}
      if(live){setThread(data?.id??'');if(!data)setErr('Unterhaltung konnte nicht geöffnet werden.')}
    }void enter();return()=>{live=false}
  },[selected,user])
  useEffect(()=>{
    if(!thread)return
    let live=true
    async function read(){const {data,error}=await supabase.from('messages').select('id,body,user_id').eq('conversation_id',thread).order('created_at');if(live){setMessages(data??[]);if(error)setErr('Unterhaltung konnte nicht geladen werden.')}}
    const ch=supabase.channel('chat-'+thread).on('postgres_changes',{event:'INSERT',schema:'public',table:'messages',filter:'conversation_id=eq.'+thread},read).subscribe();void read();return()=>{live=false;void supabase.removeChannel(ch)}
  },[thread])
  return <><h1>Nachrichten</h1>{err&&<p role="alert">{err}</p>}{!partners.length?<p className="at-empty">Wenn ihr euch gegenseitig folgt, könnt ihr hier eine Unterhaltung beginnen.</p>:<div className="at-chips">{partners.map(p=><button aria-pressed={selected===p.id} key={p.id} onClick={()=>{setSelected(p.id);setThread('');setMessages([])}}><MessageCircle size={16}/>{p.name}</button>)}</div>}
    {thread&&<><ul className="at-list">{messages.map(m=><li key={m.id}><strong>{m.user_id===user?.id?'Du':partners.find(p=>p.id===selected)?.name}</strong> · {m.body}</li>)}</ul><form onSubmit={async e=>{e.preventDefault();if(!body.trim()||!user)return;const {error}=await supabase.from('messages').insert({user_id:user.id,conversation_id:thread,body:body.trim()});if(error)setErr('Nachricht konnte nicht gesendet werden.');else setBody('')}}><input className="at-input" aria-label="Nachricht" value={body} maxLength={2000} onChange={e=>setBody(e.target.value)}/><button className="at-pill" disabled={!body.trim()}>Senden</button></form></>}</>
}
