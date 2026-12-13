import { useSelectionMotion } from '@/ui/useSelectionMotion'
import { AccountLink } from '@/components/auth/AccountLink'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { X, Undo2, Redo2, MoreHorizontal, Pencil, Box, Plus, Minus, Ruler, Paintbrush, Scan, Camera, CircleHelp, MousePointer2, DoorOpen, AppWindow, Sun, Sunrise, Sunset, Moon, House, PlaneLanding, Image as ImageIcon, Hand, PenLine, Square, Type, Grid3x3, Magnet, Library as LibraryIcon, Sparkles, Check, CloudOff, Download, LayoutGrid, Palette, Folder, UserRound, Settings, Layers, Maximize, Minimize, ChevronDown, Home as HomeIcon, Bot, Map as SiteIcon, Footprints, Plug } from 'lucide-react'
import { CatalogThumb } from './CatalogThumb'
import { CATEGORY_LABELS } from '@/lib/constants'
import { OmegaFloorCanvas, type OmegaFloorCanvasProps } from '@/components/editor/Canvas'
import { usePlanStore } from '@/store/usePlanStore'
import { useUIStore } from '@/store/useUIStore'
import { MATERIALS } from '@/data/materials'
import { FURNITURE } from '@/data/furniture'
import { DEVICES } from '@/data/devices'
import { roomTypes } from '@/data/roomTypes'
import { CITIES, CITY_IDS, isCityId, type CityId } from '@/components/3d/cities'
import { de } from '@/i18n/de'
import {WallProposals} from './WallProposals'
import { RoomInspector, type MaterialTab } from './RoomInspector'
import { Library, ROOM_PRESETS } from './Library'
import type { Tool } from '@/types'
import { AtelierDialog } from './Dialog'
import { archiveDraft } from './drafts'
import { savePicture } from './media'
import { FACADE_KINDS, ROOF_KINDS, STONE_COLORS, loadHouseStyle, saveHouseStyle, type HouseStyle } from '@/lib/houseStyle'
import '@/styles/app-tokens.css'
import './workspace-3d.css'
const Scene=lazy(()=>import('@/components/3d/ThreeDView').then(m=>({default:m.ThreeDView})))
const Twin=lazy(()=>import('@/components/twin/DigitalTwinView').then(m=>({default:m.DigitalTwinView})))
const RoboMap=lazy(()=>import('@/features/robomap/RobotWorkspace').then(m=>({default:m.RobotWorkspace})))
const Connectors=lazy(()=>import('@/components/connectors/ConnectorManager').then(m=>({default:m.ConnectorManager})))
type Panel='menu'|'catalog'|'floor'|'wall'|'ceiling'|'light'|'help'|null
/** Media-Query als Zustand (Desktop-Rahmen ab 1024 px, Claude Runde 8). */
function useMedia(q:string){
  const [m,setM]=useState(()=>matchMedia(q).matches)
  useEffect(()=>{const mq=matchMedia(q),f=()=>setM(mq.matches);mq.addEventListener('change',f);return()=>mq.removeEventListener('change',f)},[q])
  return m
}
// Werkzeugleiste (E6): nur Werkzeuge, die der Editor wirklich hat. Kürzel wie in gängigen CAD-/Grafikprogrammen.
const RAIL:[Tool,string,string,typeof MousePointer2][]=[
  ['select','Auswahl','V',MousePointer2],['pan','Hand – Ansicht verschieben','H',Hand],['wall','Wand zeichnen','W',PenLine],['room','Raum als Rechteck','R',Square],
  ['door','Tür einsetzen','D',DoorOpen],['window','Fenster einsetzen','F',AppWindow],['label','Text','T',Type],['measure','Messen','M',Ruler],
]
const STEPS=[5,10,25,50,100]
const FURN_GROUP:Record<string,string>={sofa:'Sitzen',chair:'Stühle',bed:'Schlafen',table:'Tische',storage:'Stauraum',kitchen:'Küche',bath:'Bad',decor:'Deko & Pflanzen',outdoor:'Außen',other:'Sonstiges'}
function group<T>(items:T[],label:(t:T)=>string):[string,T[]][]{
  const m=new Map<string,T[]>()
  for(const i of items){const l=label(i);m.set(l,[...(m.get(l)??[]),i])}
  return [...m]
}
type Props=OmegaFloorCanvasProps & { save:()=>void; advanced:()=>void; share:()=>void; exportFile:()=>void }
export function PlanWorkspace({save,advanced,share,exportFile,...canvasProps}:Props){
  const go=useNavigate(),loc=useLocation()
  const s=usePlanStore(),doc=s.doc!
  const floor=doc.floors.find(f=>f.id===doc.activeFloorId)!
  const view=useUIStore(v=>v.viewMode),setView=useUIStore(v=>v.setViewMode)
  const [panel,setPanel]=useState<Panel>(null),[connectors,setConnectors]=useState(false)
  const [sceneRevision, resetScene] = useState(0)
  const [robo,setRobo]=useState(false)
  const [catalog,setCatalog]=useState('Möbel'),[term,setTerm]=useState('')
  // 3D-Ansicht: Puppenhaus · Ich-Perspektive · Lageplan (Haus im Straßenzug)
  const cameraKey = 'omega.camera.' + doc.id
  const [cam, setCam] = useState<'house'|'walk'|'site'>(() => {
    const saved = sessionStorage.getItem(cameraKey)
    return saved === 'site' || (!saved && loc.state?.lageplan === true) ? 'site' : 'house'
  })
  useEffect(() => {
    // Walk is transient. A reopened project should always show the whole plan.
    if (view === '3d') sessionStorage.setItem(cameraKey, cam === 'site' ? 'site' : 'house')
  }, [cam, cameraKey, view])
  const [hour,setHour]=useState(15)
  const [siteHouse,setSiteHouse]=useState(true)
  const [msg,setMsg]=useState('')
  // Umgebung in 3D: echte Stadt (Kulisse aus cities.ts) oder erzeugtes Modell/OSM. Global gemerkt.
  const [umgebung,setUmgebung]=useState<CityId|'modell'>(()=>{const v=localStorage.getItem('omega.umgebung');return isCityId(v)||v==='modell'?v:'modell'})
  useEffect(()=>{localStorage.setItem('omega.umgebung',umgebung)},[umgebung])
  // Fassade: eigenes Haus als Gebäude (Klinker/Putz + Dach) statt offenem Puppenhaus; Anflug: Stadtflug auf Knopfdruck.
  const [house,setHouse]=useState(()=>sessionStorage.getItem('omega.house')==='1'),[arrive,setArrive]=useState(0)
  // Bau-Studio im Render-Bereich (Runde 9): Fassade, Farbe und Dachform des eigenen Hauses.
  const [hstyle,setHstyle]=useState<HouseStyle>(()=>loadHouseStyle()),[styleOpen,setStyleOpen]=useState(false)
  useEffect(()=>{saveHouseStyle(hstyle)},[hstyle])
  useEffect(()=>{sessionStorage.setItem('omega.house',house?'1':'0')},[house])
  // „Maße": Maßzahlen an allen Wänden, direkt im Plan editierbar (Canvas)
  const [dims,setDims]=useState(()=>sessionStorage.getItem('omega.dims')==='1')
  useEffect(()=>{sessionStorage.setItem('omega.dims',dims?'1':'0')},[dims])
  const [roomId,setRoomId]=useState('')
  const [guide,setGuide]=useState(4)
  const selectedWall=floor.walls.find(w=>w.id===s.selection.ids[0]&&s.selection.type==='wall')
  const targetRoom=floor.rooms.find(r=>r.id===roomId)??floor.rooms.find(r=>r.id===s.selection.ids[0])??floor.rooms[0]
  const root=useRef<HTMLDivElement>(null)
  const capture=useRef<(()=>string)|null>(null)
  const [photoReady,setPhotoReady]=useState(false)
  const [underlayReady,setUnderlayReady]=useState(false)
  // Fotoplan (Claude, Runde 7): im 2D-Editor liegt die Draufsicht der Echtzeit-Engine unter der
  // Zeichenfläche — synchron zu Zoom/Verschiebung, jede Änderung sofort sichtbar. Standard: an mit
  // Maus, aus auf Touch-Geräten (GPU/Akku); die Wahl wird gemerkt.
  const [fotoplan,setFotoplan]=useState(()=>{const v=localStorage.getItem('omega.fotoplan');return v?v==='1':!matchMedia('(pointer: coarse)').matches})
  const fotoCapture=useRef<(()=>string)|null>(null)
  // Desktop-Rahmen nach Zielbild (Claude, Runde 8 · E4–E6): Kopfzeile, Werkzeugleiste, Bibliothek, Statusleiste.
  const desk=useMedia('(min-width: 1024px)')
  const [lib,setLib]=useState(()=>localStorage.getItem('omega.bibliothek')!=='0')
  useEffect(()=>{localStorage.setItem('omega.bibliothek',lib?'1':'0')},[lib])
  const [unit,setUnit]=useState<'m'|'cm'>(()=>localStorage.getItem('omega.einheit')==='cm'?'cm':'m')
  useEffect(()=>{localStorage.setItem('omega.einheit',unit)},[unit])
  const stage=useRef<HTMLDivElement>(null)
  // Fotoplan-Ebenen (Runde 9): Smart-Home-Punkte im Fotoplan standardmäßig aus — wie im Zielbild.
  const [photoDevices,setPhotoDevices]=useState(()=>localStorage.getItem('omega.fotoplan.geraete')==='1')
  useEffect(()=>{localStorage.setItem('omega.fotoplan.geraete',photoDevices?'1':'0')},[photoDevices])
  const [layersOpen,setLayersOpen]=useState(false)
  const [full,setFull]=useState(false)
  useEffect(()=>{const f=()=>setFull(!!document.fullscreenElement);document.addEventListener('fullscreenchange',f);return()=>document.removeEventListener('fullscreenchange',f)},[])
  const toggleFull=()=>{if(document.fullscreenElement)void document.exitFullscreen();else void root.current?.requestFullscreen?.().catch(()=>setMsg('Vollbild ist in diesem Browser nicht verfügbar.'))}
  // Fotoplan-Tageszeit getrennt von der 3D-Ansicht: der „gerenderte Grundriss" startet bei Tag (Zielbild).
  const [planHour,setPlanHour]=useState(()=>Number(sessionStorage.getItem('omega.fotoplan.stunde'))||14)
  useEffect(()=>{sessionStorage.setItem('omega.fotoplan.stunde',String(planHour))},[planHour])
  const vp=usePlanStore(v=>v.viewport)
  // Speicherstand: jede Änderung landet nach 0,4 s im Gerätespeicher (usePlanStore._persistLocal).
  const [saveState,setSaveState]=useState<'saved'|'saving'|'full'>('saved')
  const firstSave=useRef(true)
  useEffect(()=>{
    if(firstSave.current){firstSave.current=false;return}
    setSaveState(v=>v==='full'?v:'saving')
    const t=setTimeout(()=>setSaveState(v=>v==='full'?v:'saved'),700)
    return()=>clearTimeout(t)
  },[doc.updatedAt])
  useEffect(()=>{localStorage.setItem('omega.view.'+doc.id,view);if(view!=='3d')setPhotoReady(false)},[doc.id,view])
  useEffect(()=>{
    const warn=()=>{setMsg('Gerätespeicher voll. Bitte exportiere deinen Entwurf.');setSaveState('full')}
    window.addEventListener('omega-storage-full',warn)
    return()=>window.removeEventListener('omega-storage-full',warn)
  },[])
  useEffect(()=>{if(!msg)return;const t=setTimeout(()=>setMsg(''),5000);return()=>clearTimeout(t)},[msg])
  function close(){
    try{archiveDraft(doc);localStorage.setItem('omega.plan.current',JSON.stringify(doc))}
    catch{setMsg('Der Entwurf konnte nicht gespeichert werden. Bitte exportiere ihn.');return}
    go(typeof loc.state?.back==='string'&&loc.state.back.startsWith('/app')?loc.state.back:'/app/entwuerfe')
  }
  // Wandlängen: früher Dialog „Größe ändern" (sizeFor/resize) — jetzt direkt
  // im Plan an der Maßzahl, Logik in lib/wallLength.ts (setWallLength).
  function material(kind:'wall'|'floor'|'ceiling',id:string){
    s.updateDoc(d=>{const f=d.floors.find(f=>f.id===floor.id)!;const r=f.rooms.find(r=>r.id===targetRoom?.id)
      if(r)r[kind==='wall'?'wallMaterialId':kind==='ceiling'?'ceilingMaterialId':'floorMaterialId']=id
      if(kind==='wall'){for(const w of f.walls){if(selectedWall ? w.id===selectedWall.id : r?.polygon.some(p=>p.x===w.a.x&&p.y===w.a.y))w.materialId=id}}
    });setPanel(null)
    if(view==='3d'&&guide===(kind==='floor'?0:1))setGuide(guide+1)
  }
  async function photo(){
    try{const img=capture.current?.();if(!img)throw Error();await savePicture(doc.title,img);setMsg('Foto in der Mediathek gespeichert.')}
    catch{setMsg('Das Foto konnte nicht gespeichert werden.')}
  }
  function guideAction(){
    if(guide<2){setPanel(guide===0?'floor':'wall');return}
    if(guide===2){
      const preferred=roomTypes.find(r=>r.id===doc.roomType)?.item
      if(preferred&&targetRoom&&FURNITURE.some(f=>f.id===preferred)&&!floor.furniture.length){
        const p=targetRoom.polygon[0];s.addFurniture(preferred,{x:p.x+115,y:p.y+110})
      }else s.autoFurnishActiveFloor()
      setGuide(3);return
    }setPanel('light')
  }
  const names={menu:'Entwurf',catalog:'Hinzufügen',floor:'Boden ändern',wall:'Wände ändern',ceiling:'Decke ändern',light:'Licht wählen',help:'Bedienung'}
  // ── Desktop-Rahmen: Werkzeuge, Raster, Zoom, KI-ReDesign ──
  function chooseTool(t:Tool){s.setTool(s.tool===t&&t!=='select'?'select':t);if(view!=='2d')setView('2d')}
  const settings=doc.settings
  const patchSettings=(fn:(st:typeof settings)=>void)=>s.updateDoc(d=>fn(d.settings),{history:false})
  function zoomBy(f:number){
    const el=stage.current;if(!el)return
    const cx=el.clientWidth/2,cy=el.clientHeight/2,wx=(cx-vp.offsetX)/vp.zoom,wy=(cy-vp.offsetY)/vp.zoom
    const z=Math.min(6,Math.max(0.08,vp.zoom*f))
    s.setViewport({zoom:z,offsetX:cx-wx*z,offsetY:cy-wy*z})
  }
  // Desktop: Plan in den freien Bereich zwischen Werkzeugleiste, Ansichtsleiste und Raum-Leiste einpassen.
  const FIT_INSETS=desk?{top:72,bottom:70,right:330,left:10}:undefined
  const fit=()=>{const el=stage.current??root.current;if(el)s.fitToView(el.clientWidth,el.clientHeight,desk?84:60,FIT_INSETS)}
  // KI-ReDesign (vorhandene KI-Werkstatt /app/ki): aus der 3D-Ansicht ein Bild in die Mediathek legen
  // und die Werkstatt öffnen — dort liegt es oben in der Liste.
  async function toKI(){
    if(view!=='3d'){setView('3d');setMsg('Ansicht wählen und erneut „KI-ReDesign" tippen – das Bild geht mit in die KI-Werkstatt.');return}
    if(photoReady){try{const img=capture.current?.();if(img)await savePicture(doc.title,img)}catch{/* ohne Bild weiter */}}
    try{archiveDraft(doc)}catch{/* Speicher voll: Hinweis kommt über omega-storage-full */}
    go('/app/ki')
  }
  // Tastenkürzel der Werkzeugleiste (nur 2D, nicht in Eingabefeldern; R dreht weiterhin gewählte Möbel/Geräte).
  useEffect(()=>{
    if(view!=='2d'||robo)return
    const down=(e:KeyboardEvent)=>{
      const t=e.target as HTMLElement
      if(e.metaKey||e.ctrlKey||e.altKey||t?.tagName==='INPUT'||t?.tagName==='TEXTAREA'||t?.tagName==='SELECT'||t?.isContentEditable)return
      const k=e.key.toLowerCase()
      if(k==='g'){patchSettings(st=>{st.showGrid=!st.showGrid});return}
      if(k==='r'&&(s.selection.type==='furniture'||s.selection.type==='device'))return
      const hit=RAIL.find(r=>r[2].toLowerCase()===k)
      if(hit){e.preventDefault();s.setTool(hit[0])}
    }
    window.addEventListener('keydown',down)
    return()=>window.removeEventListener('keydown',down)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[view,robo,s.selection.type])
  // Tageszeit direkt in der 3D-Leiste (Claude, Runde 4): Morgen → Tag → Abend → Nacht.
  // Nachts leuchten in der Stadtkulisse die Fenster (CityModel, Fenstermaske).
  const LIGHTS=[[8,'Morgen',Sunrise],[15,'Tag',Sun],[19,'Abend',Sunset],[23,'Nacht',Moon]] as const
  const lightIndex=(h:number)=>h>=5&&h<11?0:h>=11&&h<17?1:h>=17&&h<21?2:3
  const light=LIGHTS[lightIndex(hour)],LightIcon=light[2]
  const nextLight=()=>setHour(LIGHTS[(lightIndex(hour)+1)%LIGHTS.length][0])
  const planLight=LIGHTS[lightIndex(planHour)],PlanLightIcon=planLight[2]
  const nextPlanLight=()=>setPlanHour(LIGHTS[(lightIndex(planHour)+1)%LIGHTS.length][0])
  // Raumvorlage aus der Bibliothek in der Bildmitte einfügen (mit Wänden, ein Rückgängig-Schritt).
  function insertRoom(p:typeof ROOM_PRESETS[number]){
    const el=stage.current;if(!el)return
    const cx=(el.clientWidth/2-vp.offsetX)/vp.zoom,cy=(el.clientHeight/2-vp.offsetY)/vp.zoom
    const x0=Math.round((cx-p.w/2)/10)*10,y0=Math.round((cy-p.d/2)/10)*10
    const id=s.addRectRoom({x:x0,y:y0},{x:x0+p.w,y:y0+p.d},p.name)
    if(id){s.setSelection({type:'room',ids:[id]});setMsg(`${p.name} eingefügt – Möbel aus der Bibliothek hineinziehen.`)}
  }
  // Bereiche der Kopfzeile wie im Zielbild — nur, was es wirklich gibt.
  const siteActive = view === '3d' && cam === 'site'
  const facade = siteActive ? siteHouse : house
  function selectCamera(next: 'house' | 'walk' | 'site') {
    setView('3d')
    setCam(next)
    setStyleOpen(false)
    if (next === 'site') setGuide(4)
  }
  function toggleFacade() {
    if (siteActive) setSiteHouse(value => !value)
    else setHouse(value => !value)
    setStyleOpen(false)
  }
  function fallbackToPlan() {
    setFotoplan(false)
    setView('2d')
    setMsg('3D ist gerade nicht verfügbar. Du kannst im Grundriss weiterarbeiten.')
  }
  const area=view==='2d'?'plan':view==='twin'?'smart':siteActive?'site':house?'render':'design'
  const goArea=(a:'plan'|'design'|'render')=>{
    if(a==='plan'){setView('2d');return}
    setHouse(a==='render')
    selectCamera('house')
  }
  // Katalog mit Vorschaubildern, nach Kategorien gruppiert (Claude, 22.11.).
  // Die Bilder sind dieselben Symbole wie im 2D-Plan (CatalogThumb).
  const q=term.trim().toLocaleLowerCase('de')
  const hit=(...t:(string|undefined)[])=>!q||t.some(x=>x?.toLocaleLowerCase('de').includes(q))
  const furnGroups=catalog!=='Möbel'?[]:group([...new Map(FURNITURE.map(i=>[i.id,i] as const)).values()].filter(f=>hit(f.name,FURN_GROUP[f.category])),f=>FURN_GROUP[f.category]??'Sonstiges')
  const devGroups=catalog!=='Smart Home'?[]:group([...new Map(DEVICES.map(i=>[i.id,i] as const)).values()].filter(d=>hit(d.name,d.brand,CATEGORY_LABELS[d.category])),d=>CATEGORY_LABELS[d.category]??'Sonstiges')
  function pick(id:string,device:boolean){
    if(device){s.setHoverDevice(id);s.setTool('device')}else{s.setHoverFurniture(id);s.setTool('furniture')}
    setView('2d');setPanel(null);setMsg('Tippe im Grundriss auf den gewünschten Platz.')
  }
  const header = useSelectionMotion<HTMLElement>(area)
  const cameras = useSelectionMotion<HTMLDivElement>(view + cam)
  const scenes = useSelectionMotion<HTMLDivElement>(view + doc.activeModeKey)
  const showLib=desk&&view==='2d'&&lib
  return <div ref={root} className={'at-editor view-'+view+(siteActive?' at-site-active':'')+(desk?' desk':'')+(showLib?' lib-open':'')}>
    <div className="at-stage" ref={stage}><Suspense fallback={<div className="at-loading">Raumansicht wird aufgebaut …</div>}>
      {robo?null:view==='2d'?<OmegaFloorCanvas atelier dimensions={dims} unit={unit} photo={fotoplan&&underlayReady} photoDevices={photoDevices} fitInsets={FIT_INSETS} fitPadding={desk?84:60} underlay={fotoplan?<Suspense fallback={null}><Scene preview embedded planPhoto onFallback={fallbackToPlan} atelier={{walk:false,site:false,hour:planHour,capture:fotoCapture,onReady:setUnderlayReady,city:null,house:false}}/></Suspense>:undefined} {...canvasProps}/>:view==='twin'?<Twin key={sceneRevision}/>:<Scene preview embedded onFallback={fallbackToPlan} atelier={{walk:cam==='walk',site:cam==='site',hour,capture,onReady:setPhotoReady,city:umgebung==='modell'?null:umgebung,arrive,house:facade,style:hstyle}}/>}
    </Suspense></div>
    {desk&&<header className="at-head v2">
      <div className="at-head-l">
        <button className="at-head-x" aria-label="Entwurf schließen" title="Entwurf schließen" onClick={close}><X size={18}/></button>
        <span className="at-wordmark" aria-hidden="true"><b>Ω</b>OmegaAtelier</span>
        <button className="at-head-name" title="Projekt: Name, Teilen, Export" onClick={()=>setPanel('menu')}>{doc.title}</button>
      </div>
      <nav className="at-head-nav ui-selection" ref={header} aria-label="Bereiche">
        <button aria-pressed={area==='plan'} onClick={()=>goArea('plan')}><LayoutGrid size={17}/>Planen</button>
        <button aria-pressed={area==='design'} onClick={()=>goArea('design')} title="3D-Puppenhaus: Materialien und Möbel"><Palette size={17}/>Design</button>
        <button aria-pressed={area==='render'} onClick={()=>goArea('render')} title="Außenansicht mit Fassade, Dach und Garten – Foto aufnehmen"><Box size={17}/>Render</button>
        <button onClick={toKI} title="Bild aus der 3D-Ansicht in der KI-Werkstatt neu gestalten"><Sparkles size={17}/>KI-ReDesign</button>
        <button onClick={()=>setPanel('menu')} title="Name, Teilen, Export, Umgebung"><Folder size={17}/>Projekt</button>
      </nav>
      <div className="at-head-r">
        <span className="at-save" data-state={saveState} role="status">{saveState==='full'?<><CloudOff size={15}/>Speicher voll</>:saveState==='saving'?'Speichert …':<><Check size={13} className="ok"/>Gespeichert</>}</span>
        <button aria-label="Rückgängig" title="Rückgängig (⌘Z)" disabled={!s.past.length} onClick={s.undo}><Undo2 size={18}/></button>
        <button aria-label="Wiederholen" title="Wiederholen" disabled={!s.future.length} onClick={s.redo}><Redo2 size={18}/></button>
        <AccountLink className="btn btn-ghost btn-sm" />
      </div>
    </header>}
    {desk&&<nav className="at-apprail" aria-label="Arbeitsbereiche">
      <button aria-pressed={view==='2d'} onClick={()=>setView('2d')}><LayoutGrid size={21}/><span>2D</span></button>
      <button aria-pressed={view==='3d'&&!siteActive} onClick={()=>goArea('design')}><Box size={21}/><span>3D</span></button>
      <button aria-pressed={siteActive} onClick={()=>selectCamera('site')} title="Haus im Straßenzug zeigen"><SiteIcon size={21}/><span>Lageplan</span></button>
      <button onClick={()=>setPanel('floor')}><Paintbrush size={21}/><span>Materialien</span></button>
      <button onClick={toKI}><Sparkles size={21}/><span>KI</span></button>
      <button aria-pressed={view==='twin'} onClick={()=>setView('twin')}><HomeIcon size={21}/><span>Smart Home</span></button>
      <button aria-pressed={robo} onClick={()=>setRobo(true)}><Bot size={21}/><span>Saugroboter</span></button>
      <button aria-pressed={view==='2d'&&lib} onClick={()=>{setView('2d');setLib(v=>view!=='2d'?true:!v)}}><LibraryIcon size={21}/><span>Bibliothek</span></button>
      <button onClick={exportFile}><Download size={21}/><span>Export</span></button>
      <i/>
      <button onClick={()=>setPanel('menu')}><Settings size={21}/><span>Einstellungen</span></button>
    </nav>}
    {showLib&&<Library unit={unit} onClose={()=>setLib(false)} onPick={(id,device)=>pick(id,device)} onTool={t=>chooseTool(t)} onRoom={insertRoom}/>}
    {desk&&view==='2d'&&<div className="at-ctool" role="toolbar" aria-label="Werkzeuge">
      <span className="grp">{RAIL.slice(0,2).map(([t,l,k,I])=><button key={t} aria-pressed={s.tool===t} title={`${l} (${k})`} aria-label={l} onClick={()=>chooseTool(t)}><I size={18}/></button>)}</span>
      <span className="grp">{RAIL.slice(2).map(([t,l,k,I])=><button key={t} aria-pressed={s.tool===t} title={`${l} (${k})`} aria-label={l} onClick={()=>chooseTool(t)}><I size={18}/></button>)}</span>
      <span className="grp"><button title="Material: Boden, Wände, Decke" aria-label="Material" onClick={()=>setPanel('floor')}><Paintbrush size={18}/></button><button aria-pressed={settings.snap} title={'Fangen am Raster '+(unit==='cm'?settings.snapStep+' cm':(settings.snapStep/100).toLocaleString('de-DE',{minimumFractionDigits:2})+' m')} aria-label="Fangen" onClick={()=>patchSettings(st=>{st.snap=!st.snap})}><Magnet size={18}/></button></span>
      <i className="sp"/>
      <label className="sel" title="Einheit"><select aria-label="Einheit" value={unit} onChange={e=>setUnit(e.target.value as 'm'|'cm')}><option value="m">m</option><option value="cm">cm</option></select><ChevronDown size={14}/></label>
      <label className="sel" title="Rasterschritt"><select aria-label="Rasterschritt" value={STEPS.includes(settings.snapStep)?settings.snapStep:10} onChange={e=>{const v=Number(e.target.value);patchSettings(st=>{st.gridSize=v;st.snapStep=v})}}>{STEPS.map(v=><option key={v} value={v}>{unit==='cm'?v+' cm':(v/100).toLocaleString('de-DE',{minimumFractionDigits:2})+' m'}</option>)}</select><ChevronDown size={14}/></label>
      <span className="grp at-layers"><button aria-label="Ebenen" title="Ebenen" aria-expanded={layersOpen} onClick={()=>setLayersOpen(v=>!v)}><Layers size={18}/></button>
        {layersOpen&&<span className="at-layers-pop" role="menu">
          {([['Möbel',floor.layers.furniture,()=>s.updateDoc(d=>{const f=d.floors.find(x=>x.id===floor.id);if(f)f.layers.furniture=!f.layers.furniture},{history:false})],
            ['Smart-Home-Geräte',fotoplan?photoDevices:floor.layers.devices,()=>fotoplan?setPhotoDevices(v=>!v):s.updateDoc(d=>{const f=d.floors.find(x=>x.id===floor.id);if(f)f.layers.devices=!f.layers.devices},{history:false})],
            ['Raumnamen',floor.layers.labels,()=>s.updateDoc(d=>{const f=d.floors.find(x=>x.id===floor.id);if(f)f.layers.labels=!f.layers.labels},{history:false})],
            ['Wandmaße',dims,()=>setDims(v=>!v)],
            ['Raster',settings.showGrid,()=>patchSettings(st=>{st.showGrid=!st.showGrid})]] as const).map(([l,on,fn])=><label key={l}><input type="checkbox" checked={!!on} onChange={()=>fn()}/>{l}</label>)}
        </span>}
      </span>
      <span className="grp"><button aria-label={full?'Vollbild beenden':'Vollbild'} title={full?'Vollbild beenden':'Vollbild'} onClick={toggleFull}>{full?<Minimize size={18}/>:<Maximize size={18}/>}</button></span>
    </div>}
    {desk&&view==='2d'&&<div className="at-bview" role="group" aria-label="Ansicht">
      <span className="at-seg2"><button aria-pressed onClick={()=>setView('2d')}><LayoutGrid size={15}/>2D</button><button onClick={()=>goArea('design')}><Box size={15}/>3D</button></span>
      <button aria-pressed={fotoplan} title={fotoplan?'Grundriss als Zeichnung zeigen':'Grundriss fotorealistisch aus der 3D-Engine zeigen'} onClick={()=>setFotoplan(v=>{localStorage.setItem('omega.fotoplan',v?'0':'1');return !v})}><ImageIcon size={15}/>Fotoplan</button>
      {fotoplan&&<button title="Tageszeit im Fotoplan wechseln" aria-label={'Tageszeit: '+planLight[1]+' – weiter'} onClick={nextPlanLight}><PlanLightIcon size={15}/>{planLight[1]}</button>}
    </div>}
    {desk&&view==='2d'&&<div className="at-bzoom" role="group" aria-label="Zoom">
      <button onClick={fit} title="Grundriss einpassen" aria-label="Grundriss einpassen"><Scan size={16}/></button>
      <button aria-label="Verkleinern" onClick={()=>zoomBy(1/1.2)}><Minus size={16}/></button>
      <b>{Math.round(vp.zoom*100)} %</b>
      <button aria-label="Vergrößern" onClick={()=>zoomBy(1.2)}><Plus size={16}/></button>
      <button aria-pressed={settings.showGrid} title="Raster ein/aus (G)" aria-label="Raster" onClick={()=>patchSettings(st=>{st.showGrid=!st.showGrid})}><Grid3x3 size={16}/></button>
    </div>}
    <div className="at-tools top left"><button aria-label="Entwurf schließen" title="Entwurf schließen" onClick={close}><X size={19}/></button><span className="at-plan-name">{doc.title}</span></div>
    <div className="at-tools top right"><button aria-label="Rückgängig" disabled={!s.past.length} onClick={s.undo}><Undo2 size={18}/></button><button aria-label="Wiederholen" disabled={!s.future.length} onClick={s.redo}><Redo2 size={18}/></button><button aria-label="Entwurfsmenü" onClick={()=>setPanel('menu')}><MoreHorizontal/></button></div>
    {view==='3d'&&<div className="at-views ui-selection" ref={cameras} role="group" aria-label="3D-Ansicht">
      <button aria-pressed={cam==='house'} onClick={()=>selectCamera('house')}><Box size={16}/>{house?'Außenansicht':'Puppenhaus'}</button>
      <button aria-pressed={cam==='walk'} onClick={()=>selectCamera('walk')}><Footprints size={16}/>Ich-Perspektive</button>
      <button aria-pressed={siteActive} onClick={()=>selectCamera('site')}><SiteIcon size={16}/>Lageplan</button>
    </div>}
    {view==='3d'&&guide<4&&!panel&&<div className="at-guide"><button className="at-icon" aria-label="Raumassistent schließen" onClick={()=>setGuide(4)}><X size={15}/></button><small>Raumassistent · {guide+1}/4</small><h3>{de.guide[guide][0]}</h3><div className="at-row"><button className="at-pill" onClick={guideAction}>{de.guide[guide][1]}</button><button className="at-pill alt" onClick={()=>setGuide(guide+1)}>{guide===3?'Fertig':'Überspringen'}</button></div></div>}
    {view==='twin'&&<div className="at-scenes ui-selection" ref={scenes} role="group" aria-label="Szenen im Grundriss">
      {([['morning','Morgen'],['film','Film'],['night','Nacht'],['away','Abwesenheit']] as const).map(([m,l])=>
        <button key={m} aria-pressed={doc.activeModeKey===m} onClick={()=>{
          // Preview the stored settings. Applying the catalog recipe here would
          // overwrite individual night lights and the user's saved dimmer levels.
          if (doc.activeModeKey === m) resetScene(n => n + 1)
          else s.setActiveMode(m)
        }}>{l}</button>)}
      <button onClick={()=>setConnectors(true)} aria-label="Verbindungen" title="Verbindungen"><Plug size={16}/><span>Verbindungen</span></button>
    </div>}
    <div className="at-tools bottom left"><button onClick={()=>setView(view==='2d'?'3d':'2d')}><Box size={20}/>{view==='2d'?'3D öffnen':'2D öffnen'}</button>{view==='2d'&&<button aria-pressed={s.tool==='wall'} onClick={()=>s.setTool(s.tool==='wall'?'select':'wall')}><Pencil size={18}/>Wand zeichnen</button>}</div>
    {styleOpen&&facade&&cam!=='walk'&&view==='3d'&&<div className="at-style-pop" role="dialog" aria-label="Haus-Stil">
      <p>Fassade</p><div>{FACADE_KINDS.map(f=><button key={f.id} aria-pressed={hstyle.facade===f.id} onClick={()=>setHstyle(v=>({...v,facade:f.id,facadeTint:'#ffffff'}))}><i style={{background:f.swatch}}/>{f.label}</button>)}</div>
      <p>Farbton</p><div>{STONE_COLORS.map(c=><button key={c.id} aria-pressed={hstyle.facadeTint===c.swatch} title={c.label} onClick={()=>setHstyle(v=>({...v,facadeTint:c.swatch}))}><i style={{background:c.swatch}}/>{c.label}</button>)}</div>
      <p>Dach</p><div>{ROOF_KINDS.map(r=><button key={r.id} aria-pressed={hstyle.roof===r.id} onClick={()=>setHstyle(v=>({...v,roof:r.id}))}><i style={{background:r.swatch}}/>{r.label}</button>)}</div>
    </div>}
    {!(desk&&view==='2d'&&lib)&&<div className="at-tools bottom right">{view==='2d'?<>{!desk&&<><button aria-pressed={fotoplan} title={fotoplan?'Grundriss als Zeichnung zeigen':'Grundriss fotorealistisch aus der 3D-Engine zeigen'} onClick={()=>setFotoplan(v=>{localStorage.setItem('omega.fotoplan',v?'0':'1');return !v})}><ImageIcon size={18}/>Fotoplan</button>{fotoplan&&<button title="Tageszeit im Fotoplan wechseln" aria-label={'Tageszeit: '+light[1]+' – weiter'} onClick={nextLight}><LightIcon size={18}/>{light[1]}</button>}<button aria-pressed={dims} title={dims?'Maße ausblenden':'Wandmaße und Raumflächen zeigen – Zahl antippen zum Ändern'} onClick={()=>setDims(v=>!v)}><Ruler size={18}/>Maße</button></>}{!desk&&<button onClick={()=>setPanel('floor')}><Paintbrush size={18}/>Material</button>}</>:view==='3d'?<>
        {!siteActive&&<button aria-label="Raumassistent öffnen" onClick={()=>setGuide(0)}><CircleHelp size={18}/></button>}
        <button title="Tageszeit wechseln" aria-label={'Tageszeit: '+light[1]+' – weiter'} onClick={nextLight}><LightIcon size={18}/>{light[1]}</button>
        {cam!=='walk'&&<button aria-pressed={facade} title={facade?'Offenes Puppenhaus zeigen':'Haus als Gebäude mit Fassade und Dach zeigen'} onClick={toggleFacade}><House size={18}/>Fassade</button>}
        {facade&&cam!=='walk'&&umgebung==='modell'&&<button aria-expanded={styleOpen} title="Fassade, Farbe und Dach wählen" onClick={()=>setStyleOpen(v=>!v)}><Paintbrush size={18}/>Stil</button>}
        {siteActive&&umgebung!=='modell'&&<button title="Anflug über die Stadt" onClick={()=>setArrive(n=>n+1)}><PlaneLanding size={18}/>Anflug</button>}
        <button disabled={!photoReady} onClick={photo}><Camera size={18}/>Foto</button>
      </>:null}
      {!siteActive&&<button onClick={()=>desk&&view==='2d'?setLib(true):setPanel('catalog')}><Plus size={19}/>Hinzufügen</button>}
    </div>}
    {view==='2d'&&s.tool!=='select'&&<button className="at-tool-state" onClick={()=>s.setTool('select')}><MousePointer2 size={15}/>{s.tool==='wall'?'Wandzug beenden':'Auswahl aktivieren'}</button>}
    {view==='2d'&&<WallProposals/>}
    {view==='2d'&&s.selection.type==='room'&&s.selection.ids.length===1&&!panel&&<RoomInspector floor={floor} roomId={s.selection.ids[0]} onOpen3D={()=>goArea('design')} onMaterial={(t:MaterialTab)=>{setRoomId(s.selection.ids[0]);setPanel(t)}} onClose={()=>s.setSelection({type:null,ids:[]})} onRename={name=>s.updateDoc(d=>{const r=d.floors.find(f=>f.id===floor.id)?.rooms.find(r=>r.id===s.selection.ids[0]);if(r)r.name=name})}/>}
    {msg&&<div className="at-message" role="status">{msg}</div>}
    {panel&&<AtelierDialog title={names[panel]} wide={panel==='catalog'} close={()=>setPanel(null)}>
      {panel==='menu'&&<><label>Name <input value={doc.title} onChange={e=>s.updateDoc(d=>{d.title=e.target.value})}/></label><div className="at-links">
        <button onClick={()=>{setPanel(null);save()}}>Speichern</button><button onClick={()=>{setView('3d');setGuide(0);setPanel(null)}}>Raumassistent starten</button><button onClick={()=>{setPanel(null);advanced()}}>Erweiterte Werkzeuge</button><button onClick={()=>{setPanel(null);share()}}>Teilen</button><button onClick={()=>{setPanel(null);exportFile()}}>Exportieren</button>
        <AccountLink/><button onClick={()=>{fit();setPanel(null)}}><Scan/>Grundriss einpassen</button>
        <button onClick={()=>{selectCamera('site');setPanel(null)}}><SiteIcon size={18}/>Lageplan öffnen</button>
        {CITY_IDS.length>0&&<><small>Umgebung in 3D</small><div className="at-theme" role="group" aria-label="Umgebung in 3D">{([...CITY_IDS.map(c=>[c,CITIES[c].label] as const),['modell',doc.geo?'Echter Ort':'Modell'] as const]).map(([v,l])=><button key={v} aria-pressed={umgebung===v} onClick={()=>{setUmgebung(v);selectCamera('site');setPanel(null)}}>{l}</button>)}</div></>}
        <button onClick={()=>{setView('twin');setPanel(null)}}>Smart Home öffnen</button><button onClick={()=>{setRobo(true);setPanel(null)}}>Saugroboter-Karte</button><button onClick={()=>setPanel('help')}>Gesten und Tastatur</button></div></>}
      {panel==='help'&&<p>Zeichne per Klick von Ecke zu Ecke. Klicke erneut auf den Startpunkt, um den Raum zu schließen. Esc beendet den Wandzug. Mit dem Mausrad zoomst du, mit gedrückter Leertaste verschiebst du die Ansicht.</p>}
      {(panel==='floor'||panel==='wall'||panel==='ceiling')&&<><div className="at-tabs">{(['floor','wall','ceiling'] as const).map(k=><button key={k} aria-pressed={k===panel} onClick={()=>setPanel(k)}>{k==='floor'?'Boden':k==='wall'?'Wände':'Decke'}</button>)}</div>{floor.rooms.length>1&&<select aria-label="Raum" value={targetRoom?.id} onChange={e=>setRoomId(e.target.value)}>{floor.rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>}
        {!targetRoom&&!selectedWall?<p>Schließe zuerst einen Raum oder wähle eine Wand.</p>:<div className="at-swatches">{MATERIALS.filter(m=>m.surfaces.includes(panel)).map(m=><button key={m.id} onClick={()=>material(panel,m.id)}><i style={{background:m.color}}/>{m.name}</button>)}</div>}</>}
      {panel==='light'&&<div className="at-links">{[[8,'Morgenlicht'],[15,'Tageslicht'],[19,'Abendlicht'],[23,'Nacht']] .map(([h,l])=><button key={h} onClick={()=>{setHour(Number(h));setPanel(null);setGuide(4)}}>{l}</button>)}</div>}
      {panel==='catalog'&&<><div className="at-tabs">{['Möbel','Smart Home','Bauteile'].map(k=><button key={k} aria-pressed={k===catalog} onClick={()=>{setCatalog(k);setTerm('')}}>{k}</button>)}</div>
        {catalog==='Bauteile'?<div className="at-links">{(['door','window'] as const).map(k=><button key={k} onClick={()=>{
          if(selectedWall){s.updateDoc(d=>{const w=d.floors.find(f=>f.id===floor.id)!.walls.find(w=>w.id===selectedWall.id)!;Object.assign(w,{subtype:k,openingWidth:k==='door'?90:120,openingHeight:k==='door'?210:120,openingSill:k==='door'?0:90})})}else{s.setTool(k);setView('2d')}setPanel(null)
        }}>{k==='door'?<DoorOpen size={20}/>:<AppWindow size={20}/>}{k==='door'?'Tür einfügen':'Fenster einfügen'}</button>)}</div>:<><input className="at-input" placeholder={catalog==='Smart Home'?'Gerät, Marke oder Kategorie suchen':'Möbel oder Kategorie suchen'} aria-label="Katalog durchsuchen" value={term} onChange={e=>setTerm(e.target.value)}/><div className="at-catalog at-cat">
          {furnGroups.map(([label,items])=><section key={label}><h4>{label}</h4><div className="at-cat-grid">{items.map(f=><button key={f.id} className="at-cat-item" onClick={()=>pick(f.id,false)}><CatalogThumb kind="furniture" id={f.id} size={f.size}/><span>{f.name}</span><small>{f.size[0]} × {f.size[1]} cm</small></button>)}</div></section>)}
          {devGroups.map(([label,items])=><section key={label}><h4>{label}</h4><div className="at-cat-grid">{items.map(d=><button key={d.id} className="at-cat-item" onClick={()=>pick(d.id,true)}><CatalogThumb kind="device" id={d.id} category={d.category}/><span>{d.name}</span><small>{d.brand}{d.price?' · '+d.price+' €':''}</small></button>)}</div></section>)}
          {!furnGroups.length&&!devGroups.length&&<p className="at-empty">Keine Treffer für „{term}".</p>}
        </div></>}</>}
    </AtelierDialog>}
    {robo&&<Suspense fallback={<div role="status" className="at-loading">Roboterkarte wird geladen …</div>}><RoboMap floor={floor} title={doc.title} ownPlan={floor} onClose={()=>setRobo(false)}/></Suspense>}
    {connectors&&<Suspense fallback={null}><Connectors onClose={()=>setConnectors(false)}/></Suspense>}
  </div>
}
