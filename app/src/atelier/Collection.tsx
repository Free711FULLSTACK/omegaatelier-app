import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Plus, FolderOpen, Download, FileUp, Images } from 'lucide-react'
import { createBlankPlan, TEMPLATES } from '@/data/templates'
import { parsePlanJSON } from '@/lib/planSchema'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/store/useAuthStore'
import {DraftActions} from './DraftActions'
import { FloorThumb } from './FloorThumb'
import { PlanStudy } from './PlanStudy'
import { useSelectionMotion } from '@/ui/useSelectionMotion'
import {pendingBackup} from './Backup'
import { relative } from './drafts'
import { pictures, type GalleryItem } from './media'
import { AtelierDialog } from './Dialog'
import type { OpenPlan } from './Creation'
import type { Floor, PlanDocument } from '@/types'
import { readVault } from '@/components/twin/privateVault'

/** Eigene Wohnung aus dem privaten Tresor des Kontos — auf jedem Gerät nach der Anmeldung. */
function MyHome({owner,drafts,open}:{owner:string;drafts:PlanDocument[];open:OpenPlan}){
  const [floor,setFloor]=useState<Floor|null>(null),[state,setState]=useState<'load'|'ok'|'none'>('load')
  useEffect(()=>{let live=true
    readVault(owner).then(v=>{if(!live)return;const f=v?.data.floor
      if(f&&Array.isArray(f.rooms)&&Array.isArray(f.walls)&&Array.isArray(f.furniture)){setFloor(f);setState('ok')}else setState('none')
    }).catch(()=>{if(live)setState('none')})
    return()=>{live=false}},[owner])
  const doc=()=>{
    const saved=drafts.find(d=>d.id==='desktop-wohnung')
    if(saved)return saved
    const d=createBlankPlan(floor!.name||'Meine Wohnung');d.id='desktop-wohnung';d.title='Meine Wohnung'
    d.floors=[{...d.floors[0],...floor!}];d.activeFloorId=floor!.id;return d
  }
  if(state==='load')return <div className="at-panel"><h2>Meine Wohnung</h2><p role="status">Wird aus deinem Konto geladen …</p></div>
  if(state==='none')return <div className="at-panel"><h2>Meine Wohnung</h2><p>Noch keine Wohnung im Konto. Öffne einmal das Profil auf deinem Mac, dann ist sie hier auf jedem Gerät.</p><Link className="at-pill" to="/app/profil">Meine Wohnung und Roboterkarte</Link></div>
  return <div className="at-panel at-myhome"><div className="at-thumb"><FloorThumb floor={floor!}/></div><div><small>Privat in deinem Konto</small><h2>Meine Wohnung</h2>
    <p>{floor!.rooms.length} Räume · {floor!.furniture.length} Möbel</p>
    <div className="at-row"><button className="at-pill" onClick={()=>open(doc(),'2d')}>In 2D bearbeiten</button><button className="at-pill alt" onClick={()=>open(doc(),'3d')}>In 3D ansehen</button>
      <Link className="at-pill alt" to="/app/profil">Roboterkarte, KI &amp; 3D-Zwilling</Link></div></div></div>
}
export function DraftCard({doc,action}:{doc:PlanDocument;action:()=>void}){
  return <button className="at-card" onClick={action}><div className="at-thumb"><FloorThumb floor={doc.floors.find(f=>f.id===doc.activeFloorId)??doc.floors[0]}/></div><strong>{doc.title}</strong><small>{relative(doc.updatedAt)}</small></button>
}
export function Gallery({compact=false}:{compact?:boolean}){
  const [items,setItems]=useState<GalleryItem[]>([])
  const [error,setError]=useState('')
  const [active,setActive]=useState<GalleryItem|null>(null)
  const user=useAuthStore(s=>s.user)
  useEffect(()=>{
    let live=true
    async function read(){
      const local=await pictures()
      let remote:GalleryItem[]=[]
      if(user){
        const {data,error}=await supabase.from('gallery_items').select('id,path,title,created_at').eq('user_id',user.id)
        if(error && live && error.code!=='PGRST205' && error.code!=='42P01')setError('Cloud-Bilder konnten nicht geladen werden.')
        remote=(await Promise.all((data??[]).map(async row=>{
          const {data:link}=await supabase.storage.from('renders').createSignedUrl(row.path,3600)
          return {id:row.id,title:row.title,image:link?.signedUrl??'',createdAt:row.created_at}
        }))).filter(row=>row.image)
      }
      if(live)setItems([...local,...remote].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)))
    }
    void read().catch(()=>{if(live)setError('Der Bildspeicher ist in diesem Browser nicht verfügbar.')})
    const channel=user?supabase.channel('atelier-gallery').on('postgres_changes',{event:'INSERT',schema:'public',table:'gallery_items',filter:'user_id=eq.'+user.id},read).subscribe():null
    return()=>{live=false;if(channel)void supabase.removeChannel(channel)}
  },[user])
  return <><div className="at-sectiontitle">{compact?<h2>Bildergalerie</h2>:<h1>Mediathek</h1>}{compact&&<Link to="/app/galerie">Alle anzeigen ↗</Link>}</div>
    {error&&<p role="alert">{error}</p>}
    <div className="at-grid"><Link className="at-new" to="/app/ki"><Images/><strong>KI-Redesign erstellen</strong></Link>
      {(compact?items.slice(0,3):items).map(p=><button key={p.id} className="at-card" onClick={()=>setActive(p)}><img src={p.image} alt={p.title}/><strong>{p.title}</strong><small>{relative(p.createdAt)}</small></button>)}</div>
    {!items.length&&<p className="at-sub">Hier erscheinen deine gespeicherten Raumansichten.</p>}
    {active&&<AtelierDialog wide title={active.title} close={()=>setActive(null)}><img className="at-result" src={active.image} alt={active.title}/><a className="at-pill" download={active.title+'.jpg'} href={active.image}><Download size={16}/> Herunterladen</a></AtelierDialog>}</>
}
export function Designs({drafts,open,create,all}:{drafts:PlanDocument[];open:OpenPlan;create:()=>void;all:boolean}){
  const [query,setQuery]=useState('')
  const [err,setErr]=useState('')
  const user=useAuthStore(s=>s.user)
  const ownerId = useAuthStore(s=>s.ownerId)
  const localAdmin = useAuthStore(s=>s.localAdmin)
  const [opening, setOpening] = useState(false)
  async function openApartment() {
    const saved = drafts.find(d => d.id === 'desktop-wohnung') ?? drafts.find(d => d.title.toLocaleLowerCase() === 'wohnung nico')
    if (saved) { open(saved, '2d'); return }
    setOpening(true)
    try {
      const response = await fetch('/__local/wohnung.json', { cache: 'no-store' })
      if (!response.ok) throw Error()
      const floor: Floor = await response.json()
      if (!Array.isArray(floor.rooms) || !Array.isArray(floor.walls) || !Array.isArray(floor.furniture)) throw Error()
      const doc = createBlankPlan(floor.name)
      doc.id = 'desktop-wohnung'
      doc.floors = [{ ...doc.floors[0], ...floor }]
      doc.activeFloorId = floor.id
      open(doc, '2d')
    } catch { setErr('Die auf diesem Mac gespeicherte Wohnungsdatei konnte nicht geöffnet werden.') }
    finally { setOpening(false) }
  }
  const filtered=drafts.filter(d=>d.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
  return <><h1>Meine Entwürfe</h1>{!!ownerId && <MyHome owner={ownerId} drafts={drafts} open={open}/>}{localAdmin && <div className="at-panel"><small>Nutzungsplan ADMIN</small><h2>Meine Wohnung</h2><div className="at-row"><button className="at-pill" disabled={opening} onClick={()=>void openApartment()}>Wohnung in 2D öffnen</button><a className="at-pill alt" href="/saugroboter?live&plan=wohnung&ansicht=moebel&perspektive=2d&stil=materialien">Roboter im Grundriss</a></div></div>}{!localAdmin&&!user&&drafts.length>0&&<div className="at-note">Deine Entwürfe liegen auf diesem Gerät. <Link to="/login" onClick={()=>sessionStorage.setItem(pendingBackup,JSON.stringify(drafts.map(d=>d.id)))}>Nach Anmeldung alle Entwürfe sichern ↗</Link></div>}
    <div className="at-sectiontitle"><h2>{all?'Alle Entwürfe':'Zuletzt bearbeitet'}</h2><Link to={all?'/app/entwuerfe':'/app/entwuerfe/alle'}>{all?'Zur Übersicht':'Alle anzeigen ('+drafts.length+')'} ↗</Link></div>
    {all&&<input className="at-input" placeholder="Entwürfe durchsuchen" aria-label="Entwürfe durchsuchen" value={query} onChange={e=>setQuery(e.target.value)}/>}
    {all&&query&&!filtered.length&&<p role="status">Für „{query}“ gibt es keinen Entwurf.</p>}<div className="at-grid"><button className="at-new" onClick={create}><Plus/><strong>Neues Design</strong></button>{(all?filtered:filtered.slice(0,3)).map(d=><div key={d.id} className="at-draft-wrap"><DraftCard doc={d} action={()=>open(d)}/><DraftActions doc={d}/></div>)}</div>
    <div className="at-row"><label className="at-upload compact"><FileUp size={18}/> Projektdatei öffnen<input type="file" accept=".json" onChange={async e=>{
      const file=e.target.files?.[0];e.target.value='';if(!file)return
      const d=parsePlanJSON(await file.text());if(d){if(drafts.some(x=>x.id===d.id))d.id=crypto.randomUUID();open(d)}else setErr('Diese Datei enthält keinen lesbaren Omega-Grundriss.')
    }}/></label><Link className="at-pill alt" to="/app/projektverwaltung"><FolderOpen size={16}/> Cloud & Vorlagen</Link></div>{err&&<p role="alert">{err}</p>}<Gallery compact/></>
}
export function Examples({open,home=false}:{open:OpenPlan; home?:boolean}){
  const [filter,setFilter]=useState('Alle')
  const [people,setPeople]=useState(false)
  const cards=useMemo(()=>['house-bungalow','studio','apartment-2','loft','house-family'].map(id=>TEMPLATES.find(t=>t.id===id)!),[])
  const [selected,setSelected]=useState<typeof cards[number]|null>(null)
  const previews=useMemo(()=>cards.map(t=>t.build()),[cards])
  const [level,setLevel]=useState(0)
  const [furnished,setFurnished]=useState(true)
  function start(mode:'2d'|'3d'){
    if(!selected)return
    const plan=selected.build()
    plan.activeFloorId=plan.floors[level].id
    if(!furnished)for(const floor of plan.floors)floor.furniture=[]
    open(plan,mode)
  }
  const preview=selected?previews[cards.indexOf(selected)]:null
  const tabs = useSelectionMotion<HTMLDivElement>(people)
  const chips = useSelectionMotion<HTMLDivElement>(filter)
  return <>
    <div className="at-sectiontitle">
      <h2>{home?'Mit Vorlage starten':'Entwürfe entdecken'}</h2>
      <div hidden={people} className="at-chips ui-selection" role="group" aria-label="Art des Entwurfs" ref={chips}>
        {['Alle','Wohnen','Haus'].map(l=>
          <button key={l} aria-pressed={l===filter} onClick={()=>setFilter(l)}>{l}</button>)}
      </div>
      {home?<Link className="at-all" to="/konfigurator">Alle Vorlagen <ArrowUpRight size={16}/></Link>:<div className="at-tabs ui-selection" ref={tabs} role="group" aria-label="Entdecken">
        {['Designs','Personen'].map((l,i)=>
          <button key={l} aria-pressed={people===!!i} onClick={()=>setPeople(!!i)}>{l}</button>)}
      </div>}
    </div>
    {people ? <p className="at-empty">Hier sind noch keine öffentlichen Profile verfügbar.</p> : <>
      <div className="at-grid at-templates" key={filter}>
        {cards.map((t,i)=>{
          if(filter!=='Alle' && (filter==='Haus')!==t.tags.includes('haus')) return null
          return <button className="at-card" key={t.id} onClick={()=>{setLevel(0);setFurnished(true);setSelected(t)}} aria-haspopup="dialog">
            <div className="at-thumb"><PlanStudy floor={previews[i].floors[0]}/></div>
            <strong>{t.name}</strong><small>{t.subtitle}</small>
          </button>
        })}
      </div>
    </>}
    {selected&&preview&&<AtelierDialog title={selected.name} close={()=>setSelected(null)}>
      <div className="at-thumb large"><PlanStudy key={level} floor={furnished?preview.floors[level]:{...preview.floors[level],furniture:[]}}/></div>
      <div className="example-options">
        {preview.floors.length>1&&<select aria-label="Startebene" value={level} onChange={e=>setLevel(Number(e.target.value))}>
          {preview.floors.map((f,i)=><option value={i} key={f.id}>{f.name}</option>)}
        </select>}
        <label><input type="checkbox" checked={furnished} onChange={e=>setFurnished(e.target.checked)}/>Möbel übernehmen</label>
      </div>
      <p>{selected.subtitle}</p>
      <div className="at-row">
        <button className="at-pill" onClick={()=>start('2d')}>In 2D bearbeiten <ArrowUpRight size={16}/></button>
        <button className="at-pill alt" onClick={()=>start('3d')}>In 3D ansehen</button>
      </div>
    </AtelierDialog>}
  </>
}
