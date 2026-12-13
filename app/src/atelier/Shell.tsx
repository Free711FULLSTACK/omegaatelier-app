import { PrivateSwitchBot } from '@/components/twin/PrivateSwitchBot'
import { PlanStudy } from './PlanStudy'
import { useSelectionMotion } from '@/ui/useSelectionMotion'
import { AtelierNavIcon } from './AtelierNavIcon'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Bot, Home, FolderOpen, PlusCircle, Sparkles, Compass, MessageCircle, UserRound, Bookmark, Search, Bell, Menu, LogOut, ArrowUpRight, Plus, SlidersHorizontal, HelpCircle, Heart, Crown, Percent, GalleryHorizontalEnd, House, Sun, Moon } from 'lucide-react'
import { de } from '@/i18n/de'
import { usePlanStore, loadLocalPlan } from '@/store/usePlanStore'
import { useUIStore } from '@/store/useUIStore'
import { useAuthStore } from '@/store/useAuthStore'
import { useTier } from '@/hooks/useTier'
import Backup from './Backup'
import { Intro } from './Intro'
import { useAccountInfo } from './account'
import { Billing, ManageSubscription } from './Billing'
import { TEMPLATES } from '@/data/templates'
import { RoomChoice, FloorStart, type OpenPlan } from './Creation'
import { Community, Notices, Messages } from './Community'
import { Designs, DraftCard, Examples, Gallery } from './Collection'
import { AtelierDialog } from './Dialog'
import { activateDraft, localDrafts, archiveDraft, relative } from './drafts'
import { FURNITURE } from '@/data/furniture'
import { MATERIALS } from '@/data/materials'
import '@/styles/app-tokens.css'
import './home.css'
import './workspace.css'
const SmartHome=lazy(()=>import('./SmartHome'))
const PrivateHome=lazy(()=>import('@/components/twin/PrivateHome'))
const ShortcutsPage=lazy(()=>import('@/pages/Shortcuts'))
const AIStudio=lazy(()=>import('./Studio'))
const nav=de.nav
const mainNav=[
  ['',nav.home,Home],['entwuerfe',nav.designs,FolderOpen],['erstellen',nav.create,PlusCircle],['ki',nav.ai,Sparkles],['smart-home','Smart Home',House],['erkunden',nav.explore,Compass],['nachrichten',nav.messages,MessageCircle],['profil',nav.profile,UserRound],
  ['ideen',nav.ideas,Bookmark],['suche',nav.search,Search],['benachrichtigungen',nav.notices,Bell],
] as const
const url=(slug:string)=>slug?'/app/'+slug:'/app'

export default function AtelierShell(){
  const loc=useLocation(),go=useNavigate()
  const route=loc.pathname.replace(/^\/app\/?/,'')
  const creating=route==='erstellen'
  const background=creating && typeof loc.state?.background==='string' && loc.state.background.startsWith('/app') ? loc.state.background : '/app'
  const page=creating?background.split('?')[0].replace(/^\/app\/?/,''):route
  const current = (creating ? route : page).split('/')[0]
  const sidebar = useSelectionMotion<HTMLElement>(current)
  const dock = useSelectionMotion<HTMLElement>(current)
  const user=useAuthStore(s=>s.user), {tier,label}=useTier()
  const theme=useUIStore(s=>s.theme), setTheme=useUIStore(s=>s.setTheme)
  const localAdmin = useAuthStore(s => s.localAdmin)
  const ownerId = useAuthStore(s=>s.ownerId)
  const initialized = useAuthStore(s => s.initialized)
  const signOut = useAuthStore(s => s.signOut)
  const account=useAccountInfo()
  const [dialog,setDialog]=useState<'more'|'billing'|null>(null)
  const template = new URLSearchParams(loc.search).get('vorlage')
  const [intro,setIntro]=useState(()=>{
    if(route || template || matchMedia('(prefers-reduced-motion: reduce)').matches)return false
    try { return !sessionStorage.getItem('omega.intro.seen') } catch { return false }
  })
  const finishIntro=useCallback(()=>setIntro(false),[])
  // StrictMode replays mount effects. Close only on navigation, otherwise
  // a skipped intro can mark the offer as seen and immediately dismiss it.
  const dialogLocation = useRef(loc.key)
  useEffect(() => {
    if (dialogLocation.current !== loc.key) setDialog(null)
    dialogLocation.current = loc.key
  }, [loc.key])
  const [term,setTerm]=useState('')
  const [issue,setIssue]=useState('')
  const drafts=useMemo(()=>localDrafts(),[loc.key])
  const latest=useMemo(()=>{
    const id=loadLocalPlan()?.id
    return drafts.find(d=>d.id===id)??drafts[0]
  },[drafts])
  useEffect(()=>{
    if(intro || !initialized || !account.ready || route || template || tier!=='free'||account.sub)return
    const key='omega.offer.seen.'+(user?.id??'guest')
    try {
      if(Date.now()-Number(localStorage.getItem(key))<86400000)return
      localStorage.setItem(key,String(Date.now()))
      setDialog('billing')
    } catch { /* The Pro button remains available when storage is disabled. */ }
  },[intro,initialized,account.ready,route,template,tier,user?.id,account.sub])
  const create=()=>go('/app/erstellen',{state:{background:loc.pathname+loc.search}})
  const open:OpenPlan=(doc,mode,draw)=>{
    const state=usePlanStore.getState()
    try {
      const current=state.doc??loadLocalPlan()
      if(current&&current.id!==doc.id)archiveDraft(current)
      activateDraft(doc)
    }catch{setIssue('Der Gerätespeicher ist voll. Exportiere deinen Entwurf in der Projektverwaltung.');return}
    state.loadDocument(doc);state.setTool(draw?'wall':'select')
    const remembered=localStorage.getItem('omega.view.'+doc.id)
    useUIStore.getState().setViewMode(mode??(remembered==='3d'||remembered==='twin'?remembered:'2d'))
    go('/plan/draft-'+doc.id,{replace:!!template,state:{lageplan:new URLSearchParams(loc.search).get('ansicht')==='lageplan',back:page.startsWith('erstellen')?'/app/entwuerfe':url(page)}})
  }
  // A deep link must create exactly one draft, even with StrictMode effect replay.
  const opened = useRef<string>()
  useEffect(()=>{
    if(!template || opened.current===loc.key)return
    const t=TEMPLATES.find(x=>x.id===template)
    if(!t)return
    opened.current=loc.key
    const view=new URLSearchParams(loc.search).get('ansicht')
    open(t.build(),view==='3d'||view==='lageplan'?'3d':undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[loc.key,loc.search,template])
  function exitApp(){if(matchMedia('(display-mode: standalone)').matches)window.close();go('/')}
  function navItem(item:typeof mainNav[number],mobile=false){
    const [slug,defaultText]=item
    const text=slug==='profil' ? (label==='ADMIN' ? 'Admin' : user ? defaultText : 'Anmelden') : defaultText
    return <Link key={slug} title={text} aria-label={text} aria-current={current===slug?'page':undefined} className={slug==='erstellen'?'at-create-nav':''} state={slug==='erstellen'?{background:loc.pathname+loc.search}:undefined} to={slug==='profil' && !user && !localAdmin ? '/login' : url(slug)}><AtelierNavIcon section={slug}/><span>{mobile&&slug===''?'Start':mobile&&slug==='entwuerfe'?'Entwürfe':mobile&&slug==='ki'?'KI':text}</span></Link>
  }
  const quick=[[Plus,'Erstellen',create],[FolderOpen,nav.designs,()=>go('/app/entwuerfe')],[Sparkles,nav.ai,()=>go('/app/ki')],[GalleryHorizontalEnd,'Mediathek',()=>go('/app/galerie')]] as const
  let body
  const lastFloor = latest?.floors.find(f => f.id === latest.activeFloorId) ?? latest?.floors[0]
  const hasPlan = !!lastFloor && (lastFloor.walls.length > 0 || lastFloor.rooms.length > 0)
  const owner = !!user && user.id === ownerId
  if(!page)body=<>
    <div className="at-account">
      <h1>Mein Atelier</h1>
      <button className="at-credit" onClick={()=>setDialog('billing')}><Sparkles size={16} aria-hidden/> {account.credits===null?'Pro & Credits':account.credits+' Credits'}</button>
      <button className="at-more" aria-label="Mehr" onClick={()=>setDialog('more')}><Menu size={19} aria-hidden/></button>
    </div>
    <section className="at-hero at-home" data-plan={hasPlan} aria-labelledby="at-home-title">
      {hasPlan ? <PlanStudy floor={lastFloor}/> : <picture><img src="/atelier/render.webp" alt=""/></picture>}
      <div>
        <p>{latest ? 'Zuletzt bearbeitet · ' + relative(latest.updatedAt) : 'Neuer Entwurf'}</p>
        <h2 id="at-home-title">{latest ? latest.title : 'Dein erster Raum'}</h2>
        <p>{latest && lastFloor
          ? [lastFloor.name, lastFloor.rooms.length === 1 ? '1 Raum' : lastFloor.rooms.length + ' Räume', lastFloor.furniture.length + ' Möbel'].join(' · ')
          : 'Wähle die Raumform und gib deine Maße ein.'}</p>
        <nav aria-label="Plan starten">
          <button className="at-pill pale" onClick={()=>latest?open(latest):go('/app/erstellen/raum')}>
            {latest?'Entwurf fortsetzen':'Raum planen'} <ArrowUpRight size={17} aria-hidden/>
          </button>
          {latest ? <button onClick={create}>Neu erstellen</button> : <Link to="/start">Demo ansehen</Link>}
        </nav>
      </div>
    </section>
    <nav className="at-quick" aria-label="Schnellzugriff">
      {quick.map(([Icon,name,fn])=><button onClick={fn} key={name}><Icon size={19} aria-hidden/>{name}<ArrowUpRight size={14} aria-hidden/></button>)}
      <Link to={owner ? '/saugroboter?live&plan=geraet' : '/saugroboter'}><Bot size={19} aria-hidden/>{owner ? 'Staubis Karte' : 'Roboterkarte'}<ArrowUpRight size={14} aria-hidden/></Link>
    </nav>
    <Examples open={open}/>
  </>
  else if(page==='entwuerfe'||page==='entwuerfe/alle')body=<Designs drafts={drafts} open={open} create={create} all={page.endsWith('/alle')}/>
  else if(page==='erstellen/raum')body=<RoomChoice drafts={drafts}/>
  else if(page==='erstellen/grundriss')body=<FloorStart open={open}/>
  else if(page==='galerie')body=<Gallery/>
  else if(page==='erkunden')body=<><h1>Erkunden</h1><Community open={open} drafts={drafts}/><Examples open={open}/></>
  else if(page==='ki')body=<Suspense fallback={<p>Bildstudio wird geöffnet …</p>}><AIStudio credits={account.credits} reserved={account.reserved} billing={()=>setDialog('billing')}/></Suspense>
  else if(page==='kurzbefehle')body=<Suspense fallback={<p>Kurzbefehle werden geladen …</p>}><ShortcutsPage/></Suspense>
  else if(page==='mein-zwilling')body=<PrivateSwitchBot/>
  else if(page==='smart-home')body=<Suspense fallback={<p role="status">Smart Home wird geladen …</p>}><SmartHome drafts={drafts} open={open}/></Suspense>
  else if(page==='profil' && !initialized)body=<p role="status">Konto wird geladen …</p>
  else if(page==='profil' && !user && !localAdmin)body=<Navigate to="/login" replace/>
  else if(page==='profil')body=<><Link className="at-pill alt" to="/app/kurzbefehle">Apple Kurzbefehle</Link><h1>{label==='ADMIN'?'Admin-Profil':'Profil'}</h1>{user && ownerId === user.id && <Suspense fallback={<p>Wohnung wird geöffnet …</p>}><PrivateHome key={user.id} owner={user.id}/></Suspense>}<div className="at-panel"><UserRound/><h2>{user?.user_metadata?.name||user?.email||'Dein Atelier'}</h2><p>{localAdmin?'Auf diesem Mac angemeldet':user?'Angemeldet':'Lokales Gastprofil'} · {label} · {drafts.length} Entwürfe{account.credits!==null && " · ✦ "+account.credits+" Credits"}</p>{account.sub&&<ManageSubscription/>}<div className="at-row">{user && <Link className="at-pill" to="/settings">Einstellungen</Link>}{user || localAdmin ? <button className="at-pill" onClick={()=>void signOut()}>Abmelden</button> : <Link className="at-pill" to="/login">Anmelden</Link>}<button className="at-pill alt" onClick={()=>setDialog('billing')}>Pakete ansehen</button></div></div><div className="at-links">{mainNav.slice(4).filter(n=>n[0]!=='profil').map(n=>navItem(n))}<button onClick={()=>setDialog('more')}><Menu/> Mehr</button><button onClick={exitApp}><LogOut/> App schließen</button></div></>
  else if(page==='suche'){
    const q=term.trim().toLocaleLowerCase()
    const matches=[...new Map([...FURNITURE,...MATERIALS].map(m=>[m.id,m])).values()].filter(m=>m.name.toLocaleLowerCase().includes(q))
    body=<><h1>Suche</h1><input className="at-input" type="search" aria-label="Entwürfe und Katalog durchsuchen" placeholder="Entwürfe und Katalog durchsuchen" value={term} onChange={e=>setTerm(e.target.value)}/>{q&&<><h2>Meine Entwürfe</h2><div className="at-grid">{drafts.filter(d=>d.title.toLocaleLowerCase().includes(q)).map(d=><DraftCard key={d.id} doc={d} action={()=>open(d)}/>)}</div><h2>Katalog</h2>{matches.length?<ul className="at-list">{matches.map(m=><li key={m.id}>{m.name}</li>)}</ul>:<p>Keine passenden Einträge.</p>}</>}</>
  }else if(page==='benachrichtigungen')body=<Notices/>
  else if(page==='nachrichten')body=<Messages/>
  else if(page==='ideen')body=<><h1>Ideen &amp; Likes</h1><Community saved drafts={drafts} open={open}/></>
  else return <Navigate to="/app" replace/>
  return <div className="oa-app"><aside className="at-sidebar"><Link to="/app" className="at-brand"><b>Ω</b><span>Omega<i>Atelier</i></span></Link><nav ref={sidebar} className="ui-selection" aria-label="App-Navigation">{mainNav.slice(0,6).map(n=>navItem(n))}{account.offer&&<button onClick={()=>setDialog('billing')} title="Aktives Angebot"><Percent size={20}/><span>Rabatt {Math.floor(account.remaining/60)}:{String(account.remaining%60).padStart(2,'0')}</span></button>}{mainNav.slice(6).map(n=>navItem(n))}<button onClick={()=>setDialog('more')} title="Mehr"><Menu size={20}/><span>Mehr</span></button><button onClick={exitApp} title={nav.exit}><LogOut size={20}/><span>{nav.exit}</span></button></nav></aside>
    <main key={page} className="at-main"><Backup/>{issue&&<p role="alert">{issue}</p>}{body}</main><nav ref={dock} className="at-mobile ui-selection" aria-label="Mobile Navigation">{[0,1,2,4,7].map(i=>navItem(mainNav[i],true))}</nav>
    {intro&&<Intro finish={finishIntro}/>}
    {creating&&<AtelierDialog wide title="Erstellen" close={()=>go(background,{replace:true})}><div className="at-create-grid">{de.create.map(([name,desc,slug,img])=><Link key={slug} to={url(slug)} replace><img src={'/atelier/'+img+'.webp'} alt=""/><div><strong>{name}</strong><ArrowUpRight size={20}/></div><small>{desc}</small></Link>)}</div></AtelierDialog>}
    {!intro&&dialog==='more'&&<AtelierDialog title="Mehr" close={()=>setDialog(null)}><small>Darstellung</small><div className="at-theme" role="group" aria-label="Darstellung">{([['light','Hell',Sun],['dark','Dunkel',Moon]] as const).map(([t,l,I])=><button key={t} aria-pressed={theme===t} onClick={()=>setTheme(t)}><I size={17}/>{l}</button>)}</div><div className="at-links"><div className="at-more-links">
      {mainNav.filter(([slug])=>['suche','erkunden','ideen','benachrichtigungen','nachrichten'].includes(slug)).map(n=>navItem(n))}
    </div>{[[SlidersHorizontal,'Profileinstellungen','/settings'],[HelpCircle,'Hilfe und Feedback','/kontakt'],[Heart,'Gefällt mir!','/kontakt?thema=feedback']] .map(([Ic,t,p])=>{const I=Ic as typeof Home;return <Link key={String(t)} to={String(p)}><I/>{String(t)}</Link>})}<button onClick={()=>setDialog('billing')}><Crown/> Auf PRO aufrüsten</button></div></AtelierDialog>}
    {!intro&&dialog==='billing'&&<Billing close={()=>setDialog(null)} offer={account.offer} subscribed={account.sub}/>}
  </div>
}
