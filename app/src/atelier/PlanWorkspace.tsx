import { FinishBench, type FinishDraft } from './FinishBench'
import { finishesFor } from '@/lib/materialSlots'
import { useSelectionMotion } from '@/ui/useSelectionMotion'
import { AccountLink } from '@/components/auth/AccountLink'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Move, Save, Share2, Download, PanelsTopLeft, Bot, SlidersHorizontal, RotateCw, Trash2, ArrowLeft, Crosshair, X, Undo2, Redo2, MoreHorizontal, Box, Plus, Paintbrush, Scan, Camera, CircleHelp, DoorOpen, AppWindow, Sun, Sunrise, Sunset, Moon, House, PlaneLanding, Library as LibraryIcon, Sparkles, Check, CloudOff, LayoutGrid, Palette, Folder, ChevronDown, Home as HomeIcon, Map as SiteIcon, Footprints, Plug } from 'lucide-react'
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
import { FirstRoom, PieceControls } from './PlanInstruments'
import { PlanTools, drawingTools } from './PlanTools'
import { RoomInspector, swatch, type MaterialTab } from './RoomInspector'
import { Library, ROOM_PRESETS } from './Library'
import type { PlacedFurniture, Point, Tool } from '@/types'
import { uuid, pointInPolygon } from '@/lib/utils'
import { placeInPlan, type Placement } from './placement'
import { AtelierDialog } from './Dialog'
import { archiveDraft } from './drafts'
import { savePicture } from './media'
import { FACADE_KINDS, ROOF_KINDS, STONE_COLORS, loadHouseStyle, saveHouseStyle, type HouseStyle } from '@/lib/houseStyle'
import '@/styles/app-tokens.css'
import './workspace-3d.css'
import './drawing.css'
import './workbench.css'
import { AtelierMark } from '@/ui/AtelierBrand'
import { Daylight } from './Daylight'
import { RoomIndex } from './RoomIndex'
const Scene=lazy(()=>import('@/components/3d/ThreeDView').then(m=>({default:m.ThreeDView})))
const Twin=lazy(()=>import('@/components/twin/DigitalTwinView').then(m=>({default:m.DigitalTwinView})))
const RoboMap=lazy(()=>import('@/features/robomap/RobotWorkspace').then(m=>({default:m.RobotWorkspace})))
const Connectors=lazy(()=>import('@/components/connectors/ConnectorManager').then(m=>({default:m.ConnectorManager})))
type Panel='rooms'|'menu'|'catalog'|'floor'|'wall'|'ceiling'|'light'|'help'|null
/** Media-Query als Zustand (Desktop-Rahmen ab 1024 px, Claude Runde 8). */
function useMedia(q:string){
  const [m,setM]=useState(()=>matchMedia(q).matches)
  useEffect(()=>{const mq=matchMedia(q),f=()=>setM(mq.matches);mq.addEventListener('change',f);return()=>mq.removeEventListener('change',f)},[q])
  return m
}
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
  const sceneHour=useSolarTransition(hour,view==='3d' && cam!=='site')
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
  const nextRoom=useRef<string|undefined>(undefined)
  const [focus,requestFocus]=useState<{room?:string;top?:boolean;nonce:number}>({nonce:0})
  function frameRoom(room?:string,top=false) {
    requestFocus(prev=>({room,top,nonce:prev.nonce+1}))
    if(room)setRoomId(room)
    setPanel(null)
  }
  useEffect(()=>{
    const room=nextRoom.current
    nextRoom.current=undefined
    requestFocus(prev=>({room,nonce:prev.nonce+1}))
  },[floor.id,cam,view,house])
  const [guide,setGuide]=useState(4)
  const selectedWall=floor.walls.find(w=>w.id===s.selection.ids[0]&&s.selection.type==='wall')
  const targetRoom=floor.rooms.find(r=>r.id===roomId)??floor.rooms.find(r=>r.id===s.selection.ids[0])??floor.rooms[0]
  const root=useRef<HTMLDivElement>(null)
  const capture=useRef<(()=>string)|null>(null)
  const [photoReady,setPhotoReady]=useState(false)
  const [underlayReady,setUnderlayReady]=useState(false)
  // Fotoplan (Claude, Runde 7): im 2D-Editor liegt die Draufsicht der Echtzeit-Engine unter der
  // Zeichenfläche — synchron zu Zoom/Verschiebung, jede Änderung sofort sichtbar. Beim Zeichnen startet die leichte
  // Vektoransicht. Ein ausdrücklich aktivierter Fotoplan bleibt für bebaute Pläne erhalten.
  const empty=!floor.walls.length&&!floor.rooms.length&&!floor.furniture.length&&!floor.devices.length&&!floor.labels.length&&!doc.underlay
  const [fotoplan,setFotoplan]=useState(()=>{
    const saved=localStorage.getItem('omega.fotoplan')
    return !empty&&!doc.underlay&&(saved==='1'||(saved===null&&floor.furniture.length>0&&matchMedia('(pointer:fine)').matches))
  })
  const fotoCapture=useRef<(()=>string)|null>(null)
  // Desktop-Rahmen nach Zielbild (Claude, Runde 8 · E4–E6): Kopfzeile, Werkzeugleiste, Bibliothek, Statusleiste.
  const desk=useMedia('(min-width: 1024px)')
  const [lib,setLib]=useState(false)
  const [unit,setUnit]=useState<'m'|'cm'>(()=>localStorage.getItem('omega.einheit')==='cm'?'cm':'m')
  useEffect(()=>{localStorage.setItem('omega.einheit',unit)},[unit])
  const stage=useRef<HTMLDivElement>(null)
  // Fotoplan-Ebenen (Runde 9): Smart-Home-Punkte im Fotoplan standardmäßig aus — wie im Zielbild.
  const [photoDevices,setPhotoDevices]=useState(()=>localStorage.getItem('omega.fotoplan.geraete')==='1')
  useEffect(()=>{localStorage.setItem('omega.fotoplan.geraete',photoDevices?'1':'0')},[photoDevices])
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
      if(kind==='wall'&&selectedWall){
        const wall=f.walls.find(w=>w.id===selectedWall.id)
        if(wall)wall.materialId=id
      }else if(r)r[kind==='wall'?'wallMaterialId':kind==='ceiling'?'ceilingMaterialId':'floorMaterialId']=id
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
  const names={rooms:'Kamera',menu:'Entwurf',catalog:'Hinzufügen',floor:'Boden ändern',wall:'Wände ändern',ceiling:'Decke ändern',light:'Licht wählen',help:'Bedienung'}
  // ── Desktop-Rahmen: Werkzeuge, Raster, Zoom, KI-ReDesign ──
  function chooseTool(t:Tool){setLib(false);if(t!=='select')s.setSelection({type:null,ids:[]});s.setTool(s.tool===t&&t!=='select'?'select':t);if(view!=='2d')setView('2d')}
  const zoomFrame=useRef(0)
  useEffect(()=>{
    const canvas=stage.current
    const cancel=()=>{setDetail('');cancelAnimationFrame(zoomFrame.current)}
    canvas?.addEventListener('pointerdown',cancel,true)
    canvas?.addEventListener('wheel',cancel,true)
    return ()=>{
      cancel()
      canvas?.removeEventListener('pointerdown',cancel,true)
      canvas?.removeEventListener('wheel',cancel,true)
    }
  },[view])
  function zoomBy(f:number){
    const el=stage.current;if(!el)return
    cancelAnimationFrame(zoomFrame.current)
    const cx=el.clientWidth/2,cy=el.clientHeight/2,wx=(cx-vp.offsetX)/vp.zoom,wy=(cy-vp.offsetY)/vp.zoom
    const goal=Math.min(6,Math.max(Math.min(.03,vp.zoom),vp.zoom*f))
    const start=performance.now()
    const frame=(now:number)=>{
      const t=Math.max(0,Math.min(1,(now-start)/210))
      const z=goal+(vp.zoom-goal)*(1-t)**3
      s.setViewport({zoom:z,offsetX:cx-wx*z,offsetY:cy-wy*z})
      if(t<1)zoomFrame.current=requestAnimationFrame(frame)
    }
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)frame(start+210)
    else zoomFrame.current=requestAnimationFrame(frame)
  }
  // Desktop: Plan in den freien Bereich zwischen Werkzeugleiste, Ansichtsleiste und Raum-Leiste einpassen.
  const FIT_INSETS=desk?{top:10,bottom:10,right:10,left:10}:{top:84,bottom:98,right:16,left:16}
  const fit=()=>{setDetail('');cancelAnimationFrame(zoomFrame.current);const el=stage.current??root.current;if(el)s.fitToView(el.clientWidth,el.clientHeight,desk?50:60,FIT_INSETS)}
  const [detail,setDetail]=useState('')
  useEffect(()=>{setDetail('');cancelAnimationFrame(zoomFrame.current)},[floor.id,view])
  function visit(id?:string){
    if(placement||finish)return
    deselect()
    setLib(false)
    s.setTool('select')
    if(view==='3d'){frameRoom(id);return}
    const room=floor.rooms.find(r=>r.id===id)
    const el=stage.current
    if(!room||!el){fit();return}
    setDetail(room.id)
    const xs=room.polygon.map(p=>p.x),ys=room.polygon.map(p=>p.y)
    const w=el.clientWidth,h=el.clientHeight
    const z=Math.max(.03,Math.min(4,(w-54)/Math.max(1,Math.max(...xs)-Math.min(...xs)),
      (h-(desk?64:186))/Math.max(1,Math.max(...ys)-Math.min(...ys))))
    const x=w/2-z*(Math.min(...xs)+Math.max(...xs))/2
    const y=h/2-z*(Math.min(...ys)+Math.max(...ys))/2
    cancelAnimationFrame(zoomFrame.current)
    const start=performance.now()
    function step(now:number){
      const t=Math.min(1,Math.max(0,(now-start)/510))
      const mix=t*t*(3-2*t)
      s.setViewport({zoom:vp.zoom+(z-vp.zoom)*mix,offsetX:vp.offsetX+(x-vp.offsetX)*mix,offsetY:vp.offsetY+(y-vp.offsetY)*mix})
      if(t<1)zoomFrame.current=requestAnimationFrame(step)
    }
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)step(start+510)
    else zoomFrame.current=requestAnimationFrame(step)
  }
  // KI-ReDesign (vorhandene KI-Werkstatt /app/ki): aus der 3D-Ansicht ein Bild in die Mediathek legen
  // und die Werkstatt öffnen — dort liegt es oben in der Liste.
  async function toKI(){
    if(view!=='3d'){setView('3d');setMsg('Wähle die Ansicht und tippe auf „KI-Redesign“, um das Bild zu übernehmen.');return}
    if(photoReady){try{const img=capture.current?.();if(img)await savePicture(doc.title,img)}catch{/* ohne Bild weiter */}}
    try{archiveDraft(doc)}catch{/* Speicher voll: Hinweis kommt über omega-storage-full */}
    go('/app/ki')
  }
  // Tastenkürzel der Werkzeugleiste (nur 2D, nicht in Eingabefeldern; R dreht weiterhin gewählte Möbel/Geräte).
  useEffect(()=>{
    if(view!=='2d'||robo||panel)return
    const down=(e:KeyboardEvent)=>{
      const t=e.target as HTMLElement
      if(e.metaKey||e.ctrlKey||e.altKey||t?.tagName==='INPUT'||t?.tagName==='TEXTAREA'||t?.tagName==='SELECT'||t?.isContentEditable)return
      if(e.defaultPrevented||document.querySelector('[aria-modal=true],dialog[open]'))return
      const k=e.key.toLowerCase()
      if(k==='g'){s.updateDoc(d=>{d.settings.showGrid=!d.settings.showGrid},{history:false});return}
      if(k==='r'&&(s.selection.type==='furniture'||s.selection.type==='device'))return
      const hit=drawingTools.find(r=>r[2].toLowerCase()===k)
      if(hit){
        e.preventDefault()
        setLib(false)
        if(hit[0]!=='select')s.setSelection({type:null,ids:[]})
        s.setTool(hit[0])
      }
      if(k==='0'){e.preventDefault();fit()}
      if(k==='+'||k==='-'||k==='='){e.preventDefault();zoomBy(k==='-'?1/1.2:1.2)}
    }
    window.addEventListener('keydown',down)
    return()=>window.removeEventListener('keydown',down)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[view,robo,panel,s.selection.type,vp,desk])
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
    setLib(false)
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
  // Only commit on confirmation. Moving, rotating and cancelling the preview
  // never create intermediate history steps or cloud writes.
  const [finish,setFinish]=useState<FinishDraft|null>(null)
  function inspect(piece:PlacedFurniture){
    setPanel(null)
    setGuide(4)
    setFinish({piece,original:piece,turn:0,comparing:false})
  }
  function finishEditing(apply:boolean){
    if(apply&&finish){
      const {piece}=finish
      const original=floor.furniture.find(f=>f.id===piece.id)
      if(original&&original.materialKey!==piece.materialKey){
        s.updateDoc(d=>{
          const item=d.floors.find(f=>f.id===floor.id)?.furniture.find(f=>f.id===piece.id)
          if(item)item.materialKey=piece.materialKey
        })
      }
      s.setSelection({type:'furniture',ids:[piece.id]})
    }
    setFinish(null)
    frameRoom(focus.room,focus.top)
    requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>('.finish-open,.at-camera button')?.focus())
  }
  const [placement,setPlacement]=useState<Placement|null>(null)
  const placementRoom=placement&&floor.rooms.find(r=>pointInPolygon(placement.piece.position,r.polygon))
  const step=doc.settings.snap?doc.settings.snapStep:0
  useEffect(()=>{setPlacement(null);setFinish(null)},[view,cam,house,floor.id,doc.id])
  const positionDraft=(position:Point,turn=0)=>setPlacement(prev=>{
    if(!prev)return null
    const piece={...prev.piece,rotation:((prev.piece.rotation??0)+turn)%360}
    return {...prev,piece:placeInPlan(piece,position,floor.extent,step)}
  })
  function commitPlacement(){
    if(!placement)return
    const {piece,existing}=placement
    const room=placementRoom
    s.updateDoc(d=>{
      const level=d.floors.find(f=>f.id===floor.id)
      if(!level)return
      const change={position:piece.position,rotation:piece.rotation,roomId:room?.id}
      if(existing){
        const item=level.furniture.find(f=>f.id===piece.id)
        if(item&&!item.locked)Object.assign(item,change)
      }else level.furniture.push({...piece,...change})
    })
    s.setSelection({type:'furniture',ids:[piece.id]})
    setPlacement(null)
  }
  useEffect(()=>{
    if(!placement || panel)return
    const handler=(e:KeyboardEvent)=>{
      if(e.altKey||e.metaKey||e.ctrlKey||e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement)return
      const p=placement.piece.position
      const delta=e.shiftKey?Math.max(50,step):step||5
      if(e.key==='Escape')setPlacement(null)
      else if(e.key==='Enter'&&!(e.target instanceof HTMLButtonElement))commitPlacement()
      else if(e.key.toLowerCase()==='r')positionDraft(p,90)
      else if(e.key==='ArrowLeft')positionDraft({...p,x:p.x-delta})
      else if(e.key==='ArrowRight')positionDraft({...p,x:p.x+delta})
      else if(e.key==='ArrowUp')positionDraft({...p,y:p.y-delta})
      else if(e.key==='ArrowDown')positionDraft({...p,y:p.y+delta})
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown',handler,true)
    return ()=>window.removeEventListener('keydown',handler,true)
  })
  function pick(id:string,device:boolean){
    setLib(false);s.setTool('select');s.setSelection({type:null,ids:[]})
    if(!device&&tabletop){
      const size=FURNITURE.find(f=>f.id===id)?.size
      const poly=floor.rooms.find(r=>r.id===focus.room)?.polygon
      const centre=poly?.length?poly.reduce((v,p)=>({x:v.x+p.x/poly.length,y:v.y+p.y/poly.length}),{x:0,y:0}):{x:floor.extent.width/2,y:floor.extent.height/2}
      const item:PlacedFurniture={id:uuid(),furnitureId:id,rotation:0,position:centre,size}
      setPlacement({existing:false,piece:placeInPlan(item,centre,floor.extent,step)})
      setGuide(4);setPanel(null);return
    }
    if(device)setPhotoDevices(true)
    if(!device&&!floor.layers.furniture)s.toggleLayer('furniture')
    if(device&&!floor.layers.devices)s.updateDoc(d=>{const f=d.floors.find(v=>v.id===floor.id);if(f)f.layers.devices=true},{history:false})
    if(device){s.setHoverDevice(id);s.setTool('device')}else{s.setHoverFurniture(id);s.setTool('furniture')}
    setView('2d');setPanel(null)
  }
  const header = useSelectionMotion<HTMLElement>(area)
  const cameras = useSelectionMotion<HTMLDivElement>(view + cam)
  const scenes = useSelectionMotion<HTMLDivElement>(view + doc.activeModeKey)
  const tabletop=view==='3d' && !house && cam==='house'
  const focusLabel=floor.rooms.find(r=>r.id===focus.room)?.name??(focus.top?'Draufsicht':'Alle Räume')
  const showLib=view==='2d'&&lib
  const wasOpen=useRef(false)
  useEffect(()=>{
    if(showLib)root.current?.querySelector<HTMLElement>('.at-lib [aria-selected=true]')?.focus({preventScroll:true})
    else if(wasOpen.current)root.current?.querySelector<HTMLElement>('.draw-add')?.focus({preventScroll:true})
    wasOpen.current=showLib
  },[showLib])
  const chosen=s.selection.ids[0]
  const object=s.selection.type==='furniture'?floor.furniture.find(f=>f.id===chosen):s.selection.type==='device'?floor.devices.find(d=>d.id===chosen):null
  const objectName=object&&('furnitureId' in object?FURNITURE.find(f=>f.id===object.furnitureId)?.name:DEVICES.find(d=>d.id===object.deviceId)?.name)
  const deselect=()=>s.setSelection({type:null,ids:[]})
  const toggleLibrary=()=>{deselect();s.setTool('select');setLib(v=>!v)}
  useEffect(()=>{
    if(!showLib)return
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!root.current?.querySelector('[aria-modal=true]'))setLib(false)}
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[showLib])
  const indexed=(view==='2d'||tabletop)&&!robo
  return <div ref={root} className={'at-editor view-'+view+(indexed?' indexed':'')+(tabletop?' at-tabletop':'')+(siteActive?' at-site-active':'')+(desk?' desk':'')+(showLib?' lib-open':'')+(finish?' finishing':'')}>
    <div className="at-stage" ref={stage}>
      <div className="at-lens" aria-hidden key={view+cam}/>
      <Suspense fallback={<div role="status" className="at-loading studio-loading"><span>Raumansicht wird aufgebaut …</span></div>}>
      {robo?null:view==='2d'?<OmegaFloorCanvas atelier dimensions={dims} unit={unit} photo={fotoplan&&underlayReady} photoDevices={photoDevices} onLibraryDrop={kind=>{setLib(false);if(kind==='device'){setPhotoDevices(true);if(!floor.layers.devices)s.toggleLayer('devices')}else if(kind==='furniture'&&!floor.layers.furniture)s.toggleLayer('furniture')}} fitInsets={FIT_INSETS} fitPadding={desk?50:60} underlay={fotoplan?<Suspense fallback={null}><Scene preview embedded planPhoto onFallback={fallbackToPlan} atelier={{walk:false,site:false,hour:planHour,capture:fotoCapture,onReady:setUnderlayReady,city:null,house:false}}/></Suspense>:undefined} {...canvasProps}/>:view==='twin'?<Twin key={sceneRevision}/>:<Scene preview embedded onFallback={fallbackToPlan} atelier={{focus,finish,draftPiece:placement?.piece,onPlace:positionDraft,walk:cam==='walk',site:cam==='site',hour:sceneHour,capture,onReady:setPhotoReady,city:umgebung==='modell'?null:umgebung,arrive,house:facade,style:hstyle}}/>}
    </Suspense></div>
    {finish&&<FinishBench draft={finish} change={setFinish} close={finishEditing}/>}
    <header className="at-head v2">
      <div className="at-head-l">
        <button className="at-head-x" aria-label="Entwurf schließen" title="Entwurf schließen" onClick={close}><ArrowLeft size={18}/></button>
        <span className="at-wordmark" aria-hidden="true"><AtelierMark/></span>
        <button className="at-head-name" title="Projekt: Name, Teilen, Export" onClick={()=>setPanel('menu')}><span>{doc.title||'Ohne Titel'}</span><ChevronDown size={14}/></button>
      </div>
      <nav className="at-head-nav ui-selection" ref={header} aria-label="Bereiche">
        <button aria-pressed={area==='plan'} onClick={()=>goArea('plan')}><LayoutGrid size={17}/>Grundriss</button>
        <button aria-pressed={area==='design'||area==='site'} onClick={()=>goArea('design')} title="Räume und Möbel in 3D bearbeiten"><Palette size={17}/>Einrichten</button>
        <button aria-pressed={area==='render'} onClick={()=>goArea('render')} title="Außenansicht mit Fassade, Dach und Garten – Foto aufnehmen"><House size={17}/>{desk?'Außenansicht':'Außen'}</button>
        <button aria-pressed={view==='twin'} onClick={()=>{setView('twin');setLib(false)}}><HomeIcon size={17}/>Smart Home</button>
      </nav>
      <div className="at-head-r">
        <span className="at-save" data-state={saveState} role="status">{saveState==='full'?<><CloudOff size={15}/>Speicher voll</>:saveState==='saving'?'Speichert …':<><Check size={13} className="ok"/>Gespeichert</>}</span>
        <button aria-label="Rückgängig" title="Rückgängig (⌘Z)" disabled={!!placement||!s.past.length} onClick={s.undo}><Undo2 size={18}/></button>
        <button aria-label="Wiederholen" title="Wiederholen" disabled={!!placement||!s.future.length} onClick={s.redo}><Redo2 size={18}/></button>
        <button className="at-project" onClick={()=>setPanel('menu')} aria-label="Projekt">{desk?<><Folder size={17}/>Projekt</>:<MoreHorizontal size={19}/>}</button>
      </div>
    </header>
    {indexed&&!finish&&(desk||!placement)&&<RoomIndex inactive={!!placement} floor={floor} desktop={desk} visit={visit} model={tabletop} current={tabletop?focus.room:detail}/>}
    {view==='2d'&&<PlanTools floor={floor} desktop={desk} tool={s.tool} choose={chooseTool}
      photo={fotoplan} togglePhoto={()=>setFotoplan(v=>{localStorage.setItem('omega.fotoplan',v?'0':'1');return !v})}
      devices={photoDevices} toggleDevices={()=>setPhotoDevices(v=>!v)}
      dims={dims} toggleDims={()=>setDims(v=>!v)} full={full} toggleFull={toggleFull}
      library={showLib} toggleLibrary={toggleLibrary} material={()=>{setRoomId(s.selection.type==='room'?s.selection.ids[0]:object?.roomId??'');setPanel(selectedWall?'wall':'floor')}}
      unit={unit} setUnit={setUnit} zoom={zoomBy} fit={fit} time={planLight[1]} Light={PlanLightIcon} nextLight={nextPlanLight}/>}
    {empty&&view==='2d'&&s.tool==='select'&&!showLib&&!panel&&<FirstRoom choose={chooseTool} add={()=>{
      const x=Math.round(floor.extent.width/2)-250,y=Math.round(floor.extent.height/2)-200
      const id=s.addRectRoom({x,y},{x:x+500,y:y+400},'Zimmer')
      if(id)s.setSelection({type:'room',ids:[id]})
    }}/>}
    {showLib&&<Library unit={unit} onClose={()=>setLib(false)} onPick={pick} onTool={chooseTool} onRoom={p=>{setLib(false);insertRoom(p)}}/>}
    {placement&&tabletop&&!panel&&<aside className="draw-selection at-placement" aria-label="Möbel platzieren">
      <div><strong>{FURNITURE.find(f=>f.id===placement.piece.furnitureId)?.name} · {placement.piece.rotation}°{placementRoom?' · '+placementRoom.name:''}</strong>
        <small>Boden antippen oder Pfeiltasten nutzen</small></div>
      <button title="Drehen (R)" aria-label="Vorschau drehen" onClick={()=>positionDraft(placement.piece.position,90)}><RotateCw size={17}/></button>
      <button title="Abbrechen (Esc)" aria-label="Platzieren abbrechen" onClick={()=>setPlacement(null)}><X size={17}/></button>
      <button className="place-confirm" onClick={commitPlacement}><Check size={17}/>{placement.existing?'Übernehmen':'Platzieren'}</button>
    </aside>}
    {object&&(view==='2d'||tabletop)&&!placement&&!panel&&!showLib&&<aside className="draw-selection" aria-label="Auswahl bearbeiten">
      <strong>{s.selection.ids.length>1?s.selection.ids.length+' Objekte':objectName||'Objekt'}</strong>
      <span>{Math.round(object.rotation??0)}°</span>
      {'furnitureId' in object&&s.selection.ids.length===1&&<PieceControls key={object.id} piece={object} floor={floor}/>}
      {tabletop&&'furnitureId' in object&&s.selection.ids.length===1&&finishesFor(object.furnitureId).length>0&&
        <button className="finish-open" aria-label="Möbelstudio öffnen" title="Ausführung in Nahansicht" onClick={()=>inspect(object)}><Palette size={17}/></button>}
      {tabletop&&'furnitureId' in object&&!object.locked&&s.selection.ids.length===1&&<button title="Verschieben" aria-label="Möbel verschieben"
        onClick={()=>setPlacement({existing:true,piece:{...object,size:object.size??FURNITURE.find(f=>f.id===object.furnitureId)?.size}})}><Move size={17}/></button>}
      <button disabled={'locked' in object&&object.locked} title="Um 90° drehen"  aria-label="Auswahl drehen" onClick={()=>s.rotateSelection(90)}><RotateCw size={17}/></button>
      <button title="Entfernen" aria-label="Auswahl entfernen" onClick={()=>s.deleteSelection()}><Trash2 size={17}/></button>
      <button title="Abwählen" aria-label="Auswahl aufheben" onClick={deselect}><X size={17}/></button>
    </aside>}
    {tabletop&&!placement&&!finish&&<Daylight hour={hour} setHour={setHour}/>}
    {tabletop&&<div className="at-camera">
      <button onClick={()=>setPanel('rooms')} aria-haspopup="dialog" title="Kamera auf einen Raum richten">
        <Scan size={17}/><span>{focusLabel}</span><ChevronDown size={14}/>
      </button>
      <button title="Modell einpassen" aria-label="Modell einpassen" onClick={()=>frameRoom()}><Crosshair size={17}/></button>
    </div>}
    {view==='3d'&&<div className="at-views ui-selection" ref={cameras} role="group" aria-label="3D-Ansicht">
      <button aria-pressed={cam==='house'} onClick={()=>{selectCamera('house');if(tabletop)frameRoom()}}><Box size={16}/>{house?'Außenansicht':'Modell'}</button>
      <button aria-pressed={cam==='walk'} onClick={()=>selectCamera('walk')}><Footprints size={16}/>Rundgang</button>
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
    {styleOpen&&facade&&cam!=='walk'&&view==='3d'&&<div className="at-style-pop" role="dialog" aria-label="Haus-Stil">
      <p>Fassade</p><div>{FACADE_KINDS.map(f=><button key={f.id} aria-pressed={hstyle.facade===f.id} onClick={()=>setHstyle(v=>({...v,facade:f.id,facadeTint:'#ffffff'}))}><i style={{background:f.swatch}}/>{f.label}</button>)}</div>
      <p>Farbton</p><div>{STONE_COLORS.map(c=><button key={c.id} aria-pressed={hstyle.facadeTint===c.swatch} title={c.label} onClick={()=>setHstyle(v=>({...v,facadeTint:c.swatch}))}><i style={{background:c.swatch}}/>{c.label}</button>)}</div>
      <p>Dach</p><div>{ROOF_KINDS.map(r=><button key={r.id} aria-pressed={hstyle.roof===r.id} onClick={()=>setHstyle(v=>({...v,roof:r.id}))}><i style={{background:r.swatch}}/>{r.label}</button>)}</div>
    </div>}
    {view!=='2d'&&!placement&&<div className="at-tools bottom right">{view==='3d'?<>
        {!siteActive&&<button aria-label="Raumassistent öffnen" onClick={()=>setGuide(0)}><CircleHelp size={18}/></button>}
        <button title="Tageszeit wechseln" aria-label={'Tageszeit: '+light[1]+' – weiter'} onClick={nextLight}><LightIcon key={hour} className="at-sunrise" size={18}/>{light[1]}</button>
        {tabletop&&<button onClick={()=>{setRoomId(focus.room??object?.roomId??'');setPanel('floor')}}><Paintbrush size={18}/>Material</button>}
        {cam!=='walk'&&siteActive&&<button aria-pressed={facade} title={facade?'Offenes Puppenhaus zeigen':'Haus als Gebäude mit Fassade und Dach zeigen'} onClick={toggleFacade}><House size={18}/>Fassade</button>}
        {facade&&cam!=='walk'&&umgebung==='modell'&&<button aria-expanded={styleOpen} title="Fassade, Farbe und Dach wählen" onClick={()=>setStyleOpen(v=>!v)}><Paintbrush size={18}/>Stil</button>}
        {siteActive&&umgebung!=='modell'&&<button title="Anflug über die Stadt" onClick={()=>setArrive(n=>n+1)}><PlaneLanding size={18}/>Anflug</button>}
        {desk&&<button onClick={toKI}><Sparkles size={18}/>KI-Redesign</button>}
        <button disabled={!photoReady} onClick={photo}><Camera size={18}/>Foto</button>
      </>:null}
      {!siteActive&&<button className="at-add" onClick={()=>{setTerm('');setPanel('catalog')}}><Plus size={19}/>Hinzufügen</button>}
    </div>}
    {view==='2d'&&<WallProposals/>}
    {view==='2d'&&!showLib&&s.tool==='select'&&s.selection.type==='room'&&s.selection.ids.length===1&&!panel&&<RoomInspector floor={floor} roomId={s.selection.ids[0]} onOpen3D={()=>{nextRoom.current=s.selection.ids[0];setRoomId(s.selection.ids[0]);goArea('design')}} onMaterial={(t:MaterialTab)=>{setRoomId(s.selection.ids[0]);setPanel(t)}} onClose={()=>s.setSelection({type:null,ids:[]})} onRename={name=>s.updateDoc(d=>{const r=d.floors.find(f=>f.id===floor.id)?.rooms.find(r=>r.id===s.selection.ids[0]);if(r){
      const label=floor.labels.find(l=>l.text===r.name&&pointInPolygon(l.position,r.polygon))
      const stored=d.floors.find(f=>f.id===floor.id)?.labels.find(l=>l.id===label?.id)
      if(stored)stored.text=name
      r.name=name
    }})}/>}
    {msg&&<div className="at-message" role="status">{msg}</div>}
    {panel&&<AtelierDialog title={names[panel]} wide={panel==='catalog'} close={()=>setPanel(null)}>
      {panel==='rooms'&&<div className="at-shot-list">
        <button onClick={()=>frameRoom()}><Box/>Alle Räume</button>
        <button onClick={()=>frameRoom(undefined,true)}><LayoutGrid/>Draufsicht</button>
        {floor.rooms.filter(r=>r.polygon.length>2).map(room=>{
          const xs=room.polygon.map(p=>p.x),ys=room.polygon.map(p=>p.y)
          const viewBox=[Math.min(...xs)-22,Math.min(...ys)-22,Math.max(...xs)-Math.min(...xs)+44,Math.max(...ys)-Math.min(...ys)+44].join(' ')
          return <button key={room.id} aria-pressed={room.id===focus.room} onClick={()=>frameRoom(room.id)}>
            <svg viewBox={viewBox} aria-hidden><polygon points={room.polygon.map(p=>p.x+','+p.y).join(' ')} stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke" fill="currentColor" fillOpacity=".15"/></svg>
            {room.name}
          </button>
        })}
        {floor.furniture.some(f=>!f.hidden&&finishesFor(f.furnitureId).length>0)&&<>
          <h3>Möbelstudio</h3>
          {floor.furniture.filter(f=>!f.hidden&&finishesFor(f.furnitureId).length>0).map(f=>{
            const item=FURNITURE.find(v=>v.id===f.furnitureId)
            const room=floor.rooms.find(r=>pointInPolygon(f.position,r.polygon))
            return item&&<button className="finish-link" key={f.id} onClick={()=>inspect(f)}>
              <CatalogThumb kind="furniture" id={item.id} size={f.size??item.size}/>
              <span>{item.name}<small>{room?.name}</small></span>
            </button>
          })}
        </>}
      </div>}
      {panel==='menu'&&<div className="project-panel">
        <label>Projektname<input value={doc.title} onChange={e=>s.updateDoc(d=>{d.title=e.target.value})}/></label>
        <div className="project-actions">
          <button onClick={()=>{setPanel(null);save()}}><Save/>Speichern</button>
          <button onClick={()=>{setPanel(null);share()}}><Share2/>Teilen</button>
          <button onClick={()=>{setPanel(null);exportFile()}}><Download/>Exportieren</button>
        </div>
        <div className="at-links">
          <small>Werkzeuge</small>
          <button onClick={()=>{setView('3d');setGuide(0);setPanel(null)}}><PanelsTopLeft/>Raumassistent starten</button>
          <button onClick={()=>{setPanel(null);setView('2d');setLib(true)}}><LibraryIcon/>Bibliothek öffnen</button>
          <button onClick={()=>{setPanel(null);void toKI()}}><Sparkles/>KI-Redesign</button>
          <button onClick={()=>{setRobo(true);setPanel(null)}}><Bot/>Saugroboter-Karte</button>
          <button onClick={()=>{setPanel(null);advanced()}}><SlidersHorizontal/>Erweiterte Werkzeuge</button>
          <small>Ansicht</small>
          {tabletop&&<button onClick={()=>frameRoom()}><Crosshair/>Modell einpassen</button>}
          {view==='2d'&&<button onClick={()=>{fit();setPanel(null)}}><Scan/>Grundriss einpassen</button>}
          <button onClick={()=>{selectCamera('site');setPanel(null)}}><SiteIcon/>Lageplan öffnen</button>
        {CITY_IDS.length>0&&<><small>Umgebung in 3D</small><div className="at-theme" role="group" aria-label="Umgebung in 3D">{([...CITY_IDS.map(c=>[c,CITIES[c].label] as const),['modell',doc.geo?'Echter Ort':'Modell'] as const]).map(([v,l])=><button key={v} aria-pressed={umgebung===v} onClick={()=>{setUmgebung(v);selectCamera('site');setPanel(null)}}>{l}</button>)}</div></>}
          <small>Hilfe und Konto</small>
          <button onClick={()=>setPanel('help')}><CircleHelp/>Gesten und Tastatur</button>
          <AccountLink/>
        </div>
      </div>}
      {panel==='help'&&<p>Zeichne per Klick von Ecke zu Ecke. Klicke erneut auf den Startpunkt, um den Raum zu schließen. Esc beendet den Wandzug. Mit dem Mausrad zoomst du, mit gedrückter Leertaste verschiebst du die Ansicht.</p>}
      {(panel==='floor'||panel==='wall'||panel==='ceiling')&&<><div className="at-tabs">{(['floor','wall','ceiling'] as const).map(k=><button key={k} aria-pressed={k===panel} onClick={()=>setPanel(k)}>{k==='floor'?'Boden':k==='wall'?'Wände':'Decke'}</button>)}</div>{selectedWall&&panel==='wall'?<p>Ausgewählte Wand</p>:floor.rooms.length>1&&<select aria-label="Raum" value={targetRoom?.id} onChange={e=>setRoomId(e.target.value)}>{floor.rooms.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>}
        {!targetRoom&&!(panel==='wall'&&selectedWall)?<p>Schließe zuerst einen Raum oder wähle eine Wand.</p>:<div className="at-swatches">{MATERIALS.filter(m=>m.surfaces.includes(panel)).map(m=><button key={m.id}
          aria-pressed={m.id===(panel==='floor'?targetRoom?.floorMaterialId??'floor-oak-parquet':panel==='wall'?selectedWall?.materialId??targetRoom?.wallMaterialId??'wall-plaster':targetRoom?.ceilingMaterialId??'ceiling-white')}
          onClick={()=>material(panel,m.id)}><i style={swatch(m.id)}><Check size={18}/></i>{m.name}</button>)}</div>}</>}
      {panel==='light'&&<div className="at-links">{[[8,'Morgenlicht'],[15,'Tageslicht'],[19,'Abendlicht'],[23,'Nacht']] .map(([h,l])=><button key={h} onClick={()=>{setHour(Number(h));setPanel(null);setGuide(4)}}>{l}</button>)}</div>}
      {panel==='catalog'&&<><div className="at-tabs">{['Möbel','Smart Home','Bauteile'].map(k=><button key={k} aria-pressed={k===catalog} onClick={()=>{setCatalog(k);setTerm('')}}>{k}</button>)}</div>
        {catalog==='Bauteile'?<div className="at-links">{(['door','window'] as const).map(k=><button key={k} onClick={()=>{
          if(selectedWall){s.updateDoc(d=>{const w=d.floors.find(f=>f.id===floor.id)!.walls.find(w=>w.id===selectedWall.id)!;Object.assign(w,{subtype:k,openingWidth:k==='door'?90:120,openingHeight:k==='door'?210:120,openingSill:k==='door'?0:90})})}else{s.setTool(k);setView('2d')}setPanel(null)
        }}>{k==='door'?<DoorOpen size={20}/>:<AppWindow size={20}/>}{k==='door'?'Tür einfügen':'Fenster einfügen'}</button>)}</div>:<><input className="at-input" placeholder={catalog==='Smart Home'?'Gerät, Marke oder Kategorie suchen':'Möbel oder Kategorie suchen'} aria-label="Katalog durchsuchen" value={term} onChange={e=>setTerm(e.target.value)}/><div className="at-catalog at-cat">
          {furnGroups.map(([label,items])=><section key={label}><h4>{label}</h4><div className="at-cat-grid">{items.map(f=><button key={f.id} className="at-cat-item" onClick={()=>pick(f.id,false)}><CatalogThumb kind="furniture" id={f.id} size={f.size}/><span>{f.name}</span><small>{f.size[0]} × {f.size[1]} cm</small></button>)}</div></section>)}
          {devGroups.map(([label,items])=><section key={label}><h4>{label}</h4><div className="at-cat-grid">{items.map(d=><button key={d.id} className="at-cat-item" onClick={()=>pick(d.id,true)}><CatalogThumb kind="device" id={d.id} category={d.category}/><span>{d.name}</span><small>{d.brand}{d.price?' · '+d.price+' €':''}</small></button>)}</div></section>)}
          {!furnGroups.length&&!devGroups.length&&<div className="at-empty" role="status">Keine Treffer für „{term}“. <button className="at-pill alt" onClick={()=>setTerm('')}>Alle anzeigen</button></div>}
        </div></>}</>}
    </AtelierDialog>}
    {robo&&<Suspense fallback={<div role="status" className="at-loading">Roboterkarte wird geladen …</div>}><RoboMap floor={floor} title={doc.title} ownPlan={floor} onClose={()=>setRobo(false)}/></Suspense>}
    {connectors&&<Suspense fallback={null}><Connectors onClose={()=>setConnectors(false)}/></Suspense>}
  </div>
}

// Keep labels and input immediate. Only the environmental light travels.
function useSolarTransition(target:number, animate:boolean) {
  const [hour,show]=useState(target)
  const current=useRef(target)
  useEffect(()=>{
    const from=current.current
    if(from===target)return
    if(!animate||window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      current.current=target
      show(target)
      return
    }
    const start=performance.now()
    const delta=target<from-12?target+24-from:target-from
    let frame=0, last=-Infinity
    function step(now:number){
      const t=Math.min(1,Math.max(0,(now-start)/820))
      if(t===1 || now-last>=1000/24){
        current.current=t===1?target:(from+delta*t*t*(3-2*t))%24
        show(current.current)
        last=now
      }
      if(t<1)frame=requestAnimationFrame(step)
    }
    frame=requestAnimationFrame(step)
    return ()=>cancelAnimationFrame(frame)
  },[animate,target])
  return hour
}
