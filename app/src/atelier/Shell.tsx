import { PrivateSwitchBot, PrivateTwinLink } from '@/components/twin/PrivateSwitchBot'
import { AtelierNavIcon } from './AtelierNavIcon'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Home, FolderOpen, PlusCircle, Sparkles, Compass, MessageCircle, UserRound, Bookmark, Search, Bell, Menu, LogOut, ArrowUpRight, Plus, SlidersHorizontal, HelpCircle, Heart, Crown, Percent, GalleryHorizontalEnd, Sun, Moon } from 'lucide-react'
import { de } from '@/i18n/de'
import { usePlanStore, loadLocalPlan } from '@/store/usePlanStore'
import { useUIStore } from '@/store/useUIStore'
import { useAuthStore } from '@/store/useAuthStore'
import { useTier } from '@/hooks/useTier'
import Backup from './Backup'
import { Billing, useAccountInfo, ManageSubscription } from './Billing'
import { TEMPLATES } from '@/data/templates'
import { RoomChoice, FloorStart, type OpenPlan } from './Creation'
import { Community, Notices, Messages } from './Community'
import { Designs, DraftCard, Examples, Gallery } from './Collection'
import { AtelierDialog } from './Dialog'
import { localDrafts, archiveDraft, relative } from './drafts'
import { FURNITURE } from '@/data/furniture'
import { MATERIALS } from '@/data/materials'
import '@/styles/app-tokens.css'
const PrivateHome=lazy(()=>import('@/components/twin/PrivateHome'))
const ShortcutsPage=lazy(()=>import('@/pages/Shortcuts'))
const AIStudio=lazy(()=>import('./Studio'))
const nav=de.nav
const mainNav=[
  ['',nav.home,Home],['entwuerfe',nav.designs,FolderOpen],['erstellen',nav.create,PlusCircle],['ki',nav.ai,Sparkles],['erkunden',nav.explore,Compass],['nachrichten',nav.messages,MessageCircle],['profil',nav.profile,UserRound],
  ['ideen',nav.ideas,Bookmark],['suche',nav.search,Search],['benachrichtigungen',nav.notices,Bell],
] as const
const url=(slug:string)=>slug?'/app/'+slug:'/app'

export default function AtelierShell(){
  const loc=useLocation(),go=useNavigate()
  const route=loc.pathname.replace(/^\/app\/?/,'')
  const creating=route==='erstellen'
  const background=creating && typeof loc.state?.background==='string' && loc.state.background.startsWith('/app') ? loc.state.background : '/app'
  const page=creating?background.split('?')[0].replace(/^\/app\/?/,''):route
  const user=useAuthStore(s=>s.user), {tier,label}=useTier()
  const theme=useUIStore(s=>s.theme), setTheme=useUIStore(s=>s.setTheme)
  const localAdmin = useAuthStore(s => s.localAdmin)
  const ownerId = useAuthStore(s=>s.ownerId)
  const initialized = useAuthStore(s => s.initialized)
  const signOut = useAuthStore(s => s.signOut)
  const account=useAccountInfo()
  const [dialog,setDialog]=useState<'more'|'billing'|null>(null)
  const [intro,setIntro]=useState(()=>!route&&!sessionStorage.getItem('omega.intro.seen'))
  const [term,setTerm]=useState('')
  const [issue,setIssue]=useState('')
  const drafts=useMemo(()=>localDrafts(),[loc.key])
  const latest=drafts.find(d=>d.id===loadLocalPlan()?.id)??drafts[0]
  useEffect(()=>{
    if(!initialized || route || tier!=='free'||account.sub)return
    const key='omega.offer.seen.'+(user?.id??'guest')
    if(Date.now()-Number(localStorage.getItem(key))>86400000){localStorage.setItem(key,String(Date.now()));setDialog('billing')}
  },[initialized,route,tier,user?.id,account.sub])
  useEffect(()=>{
    if(!intro)return
    sessionStorage.setItem('omega.intro.seen','1')
    const finish=()=>setIntro(false)
    const timer=setTimeout(finish,matchMedia('(prefers-reduced-motion: reduce)').matches?400:1450)
    window.addEventListener('keydown',finish)
    return()=>{clearTimeout(timer);window.removeEventListener('keydown',finish)}
  },[intro])
  const create=()=>go('/app/erstellen',{state:{background:loc.pathname+loc.search}})
  const open:OpenPlan=(doc,mode,draw)=>{
    const state=usePlanStore.getState()
    try {
      const current=state.doc??loadLocalPlan()
      if(current&&current.id!==doc.id)archiveDraft(current)
      archiveDraft(doc)
      localStorage.setItem('omega.plan.current',JSON.stringify(doc))
    }catch{setIssue('Der Gerätespeicher ist voll. Exportiere deinen Entwurf in der Projektverwaltung.');return}
    state.loadDocument(doc);state.setTool(draw?'wall':'select')
    const remembered=localStorage.getItem('omega.view.'+doc.id)
    useUIStore.getState().setViewMode(mode??(remembered==='3d'||remembered==='twin'?remembered:'2d'))
    go('/plan/draft-'+doc.id,{state:{back:page.startsWith('erstellen')?'/app/entwuerfe':url(page)}})
  }
  // Startseite → „Im Editor öffnen“: /app?vorlage=<id>[&ansicht=3d] öffnet eine Vorlage direkt (Claude, Runde 7)
  useEffect(()=>{
    const q=new URLSearchParams(loc.search),id=q.get('vorlage')
    const t=id?TEMPLATES.find(x=>x.id===id):undefined
    if(t)open(t.build(),q.get('ansicht')==='3d'?'3d':undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[loc.search])
  function exitApp(){if(matchMedia('(display-mode: standalone)').matches)window.close();go('/')}
  function navItem(item:typeof mainNav[number],mobile=false){
    const [slug,defaultText]=item
    const text=slug==='profil' ? (label==='ADMIN' ? 'Admin' : user ? defaultText : 'Anmelden') : defaultText
    return <Link key={slug} title={text} aria-label={text} aria-current={(creating?route:page)===slug?'page':undefined} className={slug==='erstellen'?'at-create-nav':''} state={slug==='erstellen'?{background:loc.pathname+loc.search}:undefined} to={slug==='profil' && !user && !localAdmin ? '/login' : url(slug)}><AtelierNavIcon section={slug}/><span>{mobile&&slug==='entwuerfe'?'Entwürfe':mobile&&slug==='ki'?'KI':text}</span></Link>
  }
  const quick=[[Plus,'Erstellen',create],[FolderOpen,nav.designs,()=>go('/app/entwuerfe')],[Sparkles,nav.ai,()=>go('/app/ki')],[GalleryHorizontalEnd,'Mediathek',()=>go('/app/galerie')]] as const
  let body
  if(!page)body=<><h1>Startseite</h1><div className="at-hero"><img src="/atelier/render.webp" alt="Omega-Konzeptstudie eines Hauses mit verglastem Wohnbereich"/><div><h2>{latest?latest.title:'Dein Raum beginnt hier.'}</h2><button className="at-pill pale" onClick={()=>latest?open(latest):go('/app/erstellen/raum')}>{latest?'Entwurf fortsetzen':'Raum planen'} <ArrowUpRight size={17}/></button></div>{latest&&<small>{relative(latest.updatedAt)}</small>}</div>
    <div className="at-quick">{quick.map(([Icon,name,fn])=><button onClick={fn} key={name}><Icon size={19}/>{name}<ArrowUpRight size={14}/></button>)}</div><Examples open={open}/></>
  else if(page==='entwuerfe'||page==='entwuerfe/alle')body=<Designs drafts={drafts} open={open} create={create} all={page.endsWith('/alle')}/>
  else if(page==='erstellen/raum')body=<RoomChoice drafts={drafts}/>
  else if(page==='erstellen/grundriss')body=<FloorStart open={open}/>
  else if(page==='galerie')body=<Gallery/>
  else if(page==='erkunden')body=<><h1>Erkunden</h1><Community open={open} drafts={drafts}/><Examples open={open}/></>
  else if(page==='ki')body=<Suspense fallback={<p>Bildstudio wird geöffnet …</p>}><AIStudio/></Suspense>
  else if(page==='kurzbefehle')body=<Suspense fallback={<p>Kurzbefehle werden geladen …</p>}><ShortcutsPage/></Suspense>
  else if(page==='mein-zwilling')body=<PrivateSwitchBot/>
  else if(page==='smart-home')body=<><h1>Smart Home erleben</h1><PrivateTwinLink/><div className="at-hero"><img src="/atelier/render.webp" alt="Architekturstudie von OmegaAtelier"/><div><h2>Das Omega-Haus</h2><button className="at-pill pale" onClick={()=>open(TEMPLATES[0].build(),'twin')}>Demo-Haus öffnen <ArrowUpRight size={16}/></button></div></div><h2>Deine Entwürfe</h2><div className="at-grid">{drafts.map(d=><DraftCard key={d.id} doc={d} action={()=>open(d,'twin')}/>)}</div>{!drafts.length&&<p>Du kannst direkt mit dem Demo-Haus beginnen.</p>}</>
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
  return <div className="oa-app"><aside className="at-sidebar"><Link to="/app" className="at-brand"><b>Ω</b><span>Omega<i>Atelier</i></span></Link><nav aria-label="App-Navigation">{mainNav.slice(0,6).map(n=>navItem(n))}{account.offer&&<button onClick={()=>setDialog('billing')} title="Aktives Angebot"><Percent size={20}/><span>Rabatt {Math.floor(account.remaining/60)}:{String(account.remaining%60).padStart(2,'0')}</span></button>}{mainNav.slice(6).map(n=>navItem(n))}<button onClick={()=>setDialog('more')} title="Mehr"><Menu size={20}/><span>Mehr</span></button><button onClick={exitApp} title={nav.exit}><LogOut size={20}/><span>{nav.exit}</span></button></nav></aside>
    <main key={page} className="at-main"><Backup/>{issue&&<p role="alert">{issue}</p>}{body}</main><nav className="at-mobile" aria-label="Mobile Navigation">{[0,1,2,3,6].map(i=>navItem(mainNav[i],true))}</nav>
    {intro&&<button className="at-intro" onClick={()=>setIntro(false)} aria-label="Intro überspringen"><b>Ω</b><span>OMEGA ATELIER</span></button>}
    {creating&&<AtelierDialog wide title="Erstellen" close={()=>go(background,{replace:true})}><div className="at-create-grid">{de.create.map(([name,desc,slug,img])=><Link key={slug} to={url(slug)} replace><img src={'/atelier/'+img+'.webp'} alt=""/><div><strong>{name}</strong><ArrowUpRight size={20}/></div><small>{desc}</small></Link>)}</div></AtelierDialog>}
    {!intro&&dialog==='more'&&<AtelierDialog title="Mehr" close={()=>setDialog(null)}><small>Darstellung</small><div className="at-theme" role="group" aria-label="Darstellung">{([['light','Hell',Sun],['dark','Dunkel',Moon]] as const).map(([t,l,I])=><button key={t} aria-pressed={theme===t} onClick={()=>setTheme(t)}><I size={17}/>{l}</button>)}</div><div className="at-links">{[[SlidersHorizontal,'Profileinstellungen','/settings'],[HelpCircle,'Hilfe und Feedback','/kontakt'],[Heart,'Gefällt mir!','/kontakt?thema=feedback']] .map(([Ic,t,p])=>{const I=Ic as typeof Home;return <Link key={String(t)} to={String(p)}><I/>{String(t)}</Link>})}<button onClick={()=>setDialog('billing')}><Crown/> Auf PRO aufrüsten</button></div></AtelierDialog>}
    {!intro&&dialog==='billing'&&<Billing close={()=>setDialog(null)} offer={account.offer}/>}
  </div>
}
