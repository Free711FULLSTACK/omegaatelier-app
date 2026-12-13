import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { FloorThumb } from '@/atelier/FloorThumb'
import { LaserFloorMap } from '@/features/robomap/LaserFloorMap'
import { STATE_DE, type HrRobotState, type HrVectorMap } from '@/features/robomap/homerun'
import { scanTwin, type ScanTwin } from '@/features/robomap/scanTwin'
import { xf } from '@/features/robomap/align'
import { robotInsights } from '@/features/robomap/insights'
import type { RoboFloor, V2 } from '@/features/robomap/model'
import type { Floor, Point } from '@/types'
import { api } from './privateApi'
import { readVault, sameData, writeVault } from './privateVault'
import { connections, guessRoom, type Device } from './connections'
import { RobotAI } from './RobotAI'
import { HomePhotos } from './HomePhotos'
import type { ModelDevice, ModelRun } from './ApartmentModel'
import '@/features/robomap/robomap.css'
import './privateHome.css'

const ApartmentModel = lazy(()=>import('./ApartmentModel'))
const point = (p?: Point) => Number.isFinite(p?.x) && Number.isFinite(p?.y)
function floorData(f: Floor): Floor {
  if (!(Number.isFinite(f?.extent?.width) && f.extent.width>0 && Number.isFinite(f.extent.height) && f.extent.height>0 &&
      Array.isArray(f.rooms) && f.rooms.length && f.rooms.every(r=>typeof r.name==='string' && Array.isArray(r.polygon) && r.polygon.length>=3 && r.polygon.every(point)) &&
      Array.isArray(f.walls) && f.walls.every(w=>point(w.a) && point(w.b)) &&
      Array.isArray(f.furniture) && f.furniture.every(item=>point(item.position) && typeof item.furnitureId==='string'))) throw Error('Grundrissformat unbekannt')
  return f
}
const pair = (p: unknown): boolean => Array.isArray(p) && p.length===2 && p.every(Number.isFinite)
function mapData(m:HrVectorMap):HrVectorMap {
  if (!(m?.ok && m.width>0 && m.height>0 && pair(m.origin) && Array.isArray(m.walls) && m.walls.every(pair) && Array.isArray(m.rooms) && m.rooms.length &&
      m.rooms.every(r=>typeof r.name==='string' && Number.isFinite(r.area_m2) && Array.isArray(r.rings) && r.rings.every(ring=>Array.isArray(ring) && ring.every(pair))) &&
      (!m.path || (Array.isArray(m.path) && m.path.every(pair))))) throw Error('Kartenformat unbekannt')
  return {...m, map_source:'stored',robot_px:null,route_info:{...m.route_info,live:false}}
}
class ModelBoundary extends Component<{children:ReactNode},{failed:boolean}> {
  state={failed:false}
  static getDerivedStateFromError(){ return {failed:true} }
  render(){return this.state.failed ? <p role="status">Die 3D-Ansicht ist auf diesem Gerät nicht verfügbar. Öffne den Grundriss in 2D.</p> : this.props.children}
}
function RobotControls({owner, reachable}:{owner:string; reachable:boolean}) {
  const [robot,setRobot] = useState<{state:HrRobotState;battery:number|null;updatedAt?:number}|null>(null)
  const [busy,setBusy] = useState(false), [notice,setNotice] = useState('')
  const active = useRef<AbortController|null>(null)
  async function read(signal:AbortSignal) {
    const data=await (await api('robot-state',owner,signal)).json()
    if (!signal.aborted) setRobot(data)
  }
  useEffect(()=>{
    if (!reachable) return
    const c=new AbortController();active.current=c
    void read(c.signal).catch(()=>{})
    return ()=>{active.current?.abort()}
  },[owner,reachable])
  async function request(action:'robot-state'|'start'|'pause'|'home') {
    active.current?.abort();const c=new AbortController();active.current=c
    setBusy(true);setNotice('')
    try {
      if(action!=='robot-state') {
        await api(action,owner,c.signal)
        if(!c.signal.aborted)setNotice('Die Bridge hat den Befehl angenommen.')
      }
      await read(c.signal)
    } catch (error) {
      if(!c.signal.aborted) setNotice(error instanceof Error ? error.message : 'Keine Bestätigung von der lokalen Bridge erhalten.')
    }
    finally { if(!c.signal.aborted)setBusy(false) }
  }
  return <section className="at-panel"><h2>Philips HomeRun XU7100 · Staubi</h2>
    <p>{robot ? [STATE_DE[robot.state]??'Zustand unbekannt',typeof robot.battery==='number'?Math.round(robot.battery)+' % Akku':'',
      robot.updatedAt?'Stand '+new Date(robot.updatedAt*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}):''].filter(Boolean).join(' · ') : reachable ? 'Status der lokalen Bridge ausstehend' : 'Steuerung läuft über deinen Mac. Von hier aus siehst du Karte, Analyse und 3D.'}</p>
    <div className="at-row"><Link className="at-pill" to="/saugroboter?live&plan=geraet">Staubis Karte öffnen</Link>
      <button className="at-pill alt" disabled={busy} onClick={()=>void request('robot-state')}>Status abrufen</button>
      {robot && <><button className="at-pill alt" disabled={busy} onClick={()=>void request('start')}>Reinigung starten</button><button className="at-pill alt" disabled={busy} onClick={()=>void request('pause')}>Pausieren</button>
      <button className="at-pill alt" disabled={busy} onClick={()=>void request('home')}>Zur Ladestation</button></>}</div>
    {notice&&<p role="status">{notice}</p>}
  </section>
}

type Source = 'mac' | 'konto' | 'datei'
export default function PrivateHome({owner}:{owner:string}) {
  const [floor,setFloor]=useState<Floor|null>(null), [map,setMap]=useState<HrVectorMap|null>(null)
  const [source,setSource]=useState<Source|null>(null), [vaultState,setVaultState]=useState<'idle'|'saving'|'saved'|'error'>('idle')
  const [savedAt,setSavedAt]=useState<string|null>(null)
  const [macOk,setMacOk]=useState(false)
  const [view,setView]=useState<'floor'|'map'|'model'|'ki'|'fotos'>('ki')
  const [attempt,setAttempt]=useState(0), [pending,setPending]=useState(true), [issue,setIssue]=useState('')
  const [deviceRooms,setDeviceRooms]=useState<Record<string,string>>({})
  const [devices,setDevices]=useState<Device[]>([])
  const [lastPos,setLastPos]=useState<{p:V2; ts:number|null}|null>(null)
  const [runs,setRuns]=useState<ModelRun[]>([])
  /** Runde 18: Live-Schätzung — Fläche/Fahrzeit der laufenden Fahrt (Tuya liefert keine Position). */
  const [liveEst,setLiveEst]=useState<{area:number|null;minutes:number|null}|null>(null)
  const source$=useRef<AbortController|null>(null)
  const mapPanel=useRef<HTMLDivElement>(null)
  function saveMapImage() {
    const svg=mapPanel.current?.querySelector('svg[aria-label]')
    if (!svg || !map) return
    const copy=svg.cloneNode(true) as SVGSVGElement
    copy.setAttribute('width','1200')
    copy.setAttribute('height',String(Math.round(1200*map.height/map.width)))
    copy.setAttribute('style','background:#152637;font-family:system-ui,sans-serif')
    const data=new XMLSerializer().serializeToString(copy)
    const image=URL.createObjectURL(new Blob([data],{type:'image/svg+xml;charset=utf-8'}))
    const link=document.createElement('a')
    link.href=image
    link.download='Roboterkarte.svg'
    link.click()
    window.setTimeout(()=>URL.revokeObjectURL(image),30000)
  }
  useEffect(()=>{
    const c=new AbortController();source$.current=c;setPending(true);setIssue('')
    let fromMac = false
    // 1 · Privater Tresor im Konto (schnell, funktioniert überall)
    const vault = readVault(owner).then(v=>{
      if (c.signal.aborted || !v) return v
      setDeviceRooms(v.data.deviceRooms ?? {}); setSavedAt(v.data.savedAt ?? v.updated)
      if (!fromMac) {
        try { if (v.data.floor) setFloor(floorData(v.data.floor)) } catch { /* bleibt leer */ }
        try { if (v.data.map) setMap(mapData(v.data.map)) } catch { /* bleibt leer */ }
        if (v.data.floor || v.data.map) setSource(s=>s ?? 'konto')
      }
      return v
    }).catch(()=>null)
    // 2 · Aktuelle Dateien vom Mac (nur dort erreichbar) → danach privat im Konto sichern
    const file=async(kind:'floor'|'map')=>(await(await api(kind,owner,c.signal)).json())
    void Promise.allSettled([file('floor'),file('map')]).then(async ([f,m])=>{
      if(c.signal.aborted) return
      const nf = f.status==='fulfilled' ? (()=>{try{return floorData(f.value)}catch{return null}})() : null
      const nm = m.status==='fulfilled' ? (()=>{try{return mapData(m.value)}catch{return null}})() : null
      if (nf || nm) { fromMac = true; setMacOk(true); setSource('mac'); if (nf) setFloor(nf); if (nm) setMap(nm) }
      const v = await vault
      setPending(false)
      if (!nf && !nm) { if (!v?.data.floor && !v?.data.map) setIssue('Grundriss und Karte konnten nicht vom Mac geladen werden. Prüfe die private Vorschau und die hinterlegten Dateien oder wähle sie unten aus. Staubis Gerätestatus kannst du separat abrufen.'); return }
      const patch: Record<string, unknown> = {}
      if (nf && !sameData(nf, v?.data.floor)) patch.floor = nf
      if (nm && !sameData(nm, v?.data.map)) patch.map = nm
      if (!Object.keys(patch).length) { setVaultState('saved'); return }
      setVaultState('saving')
      try { await writeVault(owner, { ...patch, source: 'mac' }); if(!c.signal.aborted){setVaultState('saved');setSavedAt(new Date().toISOString())} }
      catch { if(!c.signal.aborted)setVaultState('error') }
    })
    return()=>c.abort()
  },[owner,attempt])
  // Eigene Geräte (SwitchBot/Govee) für Raumzuordnung und 3D
  useEffect(()=>{
    let live = true
    connections.overview().then(o=> o.switchbot.connected || o.govee.connected ? connections.devices() : null)
      .then(r=>{ if(live && r) setDevices(r.devices.filter(d=>d.group!=='hub')) }).catch(()=>{})
    return ()=>{ live=false }
  },[owner])

  async function importLocal(files:File[]) {
    source$.current?.abort();setPending(false);setIssue('')
    try {
      const patch: Record<string, unknown> = {}
      for (const f of files) {
        if(f.size>8_000_000) throw Error()
        const data=JSON.parse(await f.text())
        if(data.extent){const fl=floorData(data);setFloor(fl);patch.floor=fl;setView('floor')}
        else {const mp=mapData(data);setMap(mp);patch.map=mp;setView('map')}
      }
      setSource('datei'); setVaultState('saving')
      await writeVault(owner, { ...patch, source: 'datei' }); setVaultState('saved'); setSavedAt(new Date().toISOString())
    } catch { setIssue('Bitte wähle den Wohnungsgrundriss oder die exportierte Vektorkarte als JSON-Datei.'); setVaultState(s=>s==='saving'?'error':s) }
  }
  const twin = useMemo<ScanTwin|null>(()=>{ if(!floor||!map) return null; try { return scanTwin(map, floor as RoboFloor) } catch { return null } },[floor,map])
  // Live-Position während einer Reinigung (Tuya-Cloud, ≈15 s Verzug). Ohne Fahrt: kein Marker.
  useEffect(()=>{
    if (!macOk || !twin) return
    const c=new AbortController()
    let timer=0
    async function poll() {
      try {
        const data = await (await api('robot-pos',owner,c.signal)).json()
        let live=false
        if (!c.signal.aborted && data.ok && twin) {
          if (data.live && Array.isArray(data.robot_px) && typeof data.resolution_cm==='number') {
            const [px,py]=data.robot_px; live=true
            setLastPos({ p: xf(twin.T, px*data.resolution_cm, py*data.resolution_cm), ts: typeof data.at==='number' ? data.at*1000 : Date.now() })
          } else setLastPos(null)
        }
        if (!c.signal.aborted) timer=window.setTimeout(poll, live ? 8000 : 30000)
        return
      } catch { /* Bridge gerade nicht erreichbar — nächster Versuch reicht */ }
      if (!c.signal.aborted) timer=window.setTimeout(poll,30000)
    }
    void poll()
    return ()=>{ c.abort(); window.clearTimeout(timer) }
  },[macOk,twin,owner])
  const ins = useMemo(()=>{ if(!twin||!floor) return null; try { return robotInsights(twin, floor as RoboFloor) } catch { return null } },[twin,floor])
  // Gespeicherte Fahrten für den Zeitraffer (nur passend zur Karte im Konto)
  useEffect(()=>{
    if(!macOk||!map?.layout_revision||view!=='model') return
    // Runde 18: jede Minute neu abfragen — eine gerade beendete Fahrt erscheint so von selbst
    // (Tuya liefert während der Fahrt keine Live-Position, die Wegpunkte erst nach Fahrtende).
    const c=new AbortController(); let timer=0
    const load=()=>api('robot-runs',owner,c.signal).then(r=>r.json()).then(d=>{
      if(!c.signal.aborted && d.ok && d.layout_revision===map.layout_revision && Array.isArray(d.runs))
        setRuns(prev=>prev.map(r=>r.id).join()===(d.runs as ModelRun[]).map(r=>r.id).join() ? prev : d.runs)
    }).catch(()=>{}).finally(()=>{ if(!c.signal.aborted) timer=window.setTimeout(()=>void load(),60000) })
    void load()
    return ()=>{ c.abort(); window.clearTimeout(timer) }
  },[macOk,map,view,owner])
  useEffect(()=>{
    if(!macOk||view!=='model') { setLiveEst(null); return }
    const c=new AbortController(); let timer=0
    const poll=async()=>{
      let cleaning=false
      try {
        const d=await (await api('robot-state',owner,c.signal)).json()
        cleaning = d?.state==='cleaning'
        if(!c.signal.aborted) setLiveEst(cleaning ? { area: typeof d.area==='number' ? d.area : null, minutes: typeof d.minutes==='number' ? d.minutes : null } : null)
      } catch { /* nächster Versuch */ }
      if(!c.signal.aborted) timer=window.setTimeout(()=>void poll(), cleaning ? 15000 : 45000)
    }
    void poll()
    return ()=>{ c.abort(); window.clearTimeout(timer) }
  },[macOk,view,owner])
  const loadRun = useCallback(async (id:string)=>{
    if(!twin||!map) throw Error('Karte fehlt')
    const d=await (await api('robot-run',owner,new AbortController().signal,id)).json()
    if(!d.ok||!Array.isArray(d.points)) throw Error('Fahrt fehlt')
    const R=map.resolution_cm||5
    return (d.points as [number,number][]).filter(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])).map(([x,y])=>xf(twin.T,x*R,y*R))
  },[twin,map,owner])
  const namedMap = useMemo(()=>{
    if(!map||!ins) return map
    const byId = new Map(ins.names.filter(n=>n.confidence>0).map(n=>[n.id,n.name]))
    return byId.size ? {...map, rooms: map.rooms.map(r=>byId.has(r.id)?{...r,name:byId.get(r.id)!}:r)} : map
  },[map,ins])
  const modelDevices: ModelDevice[] = useMemo(()=> floor ? devices.flatMap(d=>{
    const room = deviceRooms[d.source+':'+d.id] ?? guessRoom(d.name, floor.rooms)
    if (!room) return []
    // Gerät an das passende Möbel im Entwurf setzen (Fernseher → Lowboard, Stehlampe → Stehleuchte …)
    const n = d.name.toLowerCase()
    const hint = /fernseh|tv/.test(n) ? /tv|lowboard/ : /steh/.test(n) ? /steh/ : /lichterbaum|lichterzweig/.test(n) ? /lichtzweig/ : /spiegel/.test(n) ? /waschbecken|spiegel/ : /schuh|garderobe/.test(n) ? /schuh/ : /schlaf|nacht/.test(n) ? /nachttisch/ : null
    const item = hint ? floor.furniture.find(f=>hint.test(f.furnitureId) && (!f.roomId || f.roomId===room)) ?? floor.furniture.find(f=>hint.test(f.furnitureId)) : undefined
    return [{ id:d.source+':'+d.id, name:d.name, room, at: item?.position, light: d.group==='light' || /licht|lampe|light|leuchte|baum|stick|spiegel/i.test(d.name) }]
  }) : [],[devices,deviceRooms,floor])
  const stamp = savedAt ? new Date(savedAt).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}) : null
  return <><section className="at-panel oh"><h2>Meine Wohnung</h2>
    <p className="oh-source">{source==='mac'?'Live vom Mac':source==='konto'?'Aus deinem Konto':source==='datei'?'Aus ausgewählter Datei':pending?'Wird geladen':'Keine Wohnungsdatei verfügbar'}
      {' · '}{vaultState==='saving'?'wird privat im Konto gesichert …':vaultState==='error'?'Sicherung im Konto fehlgeschlagen':stamp?'privat im Konto gesichert · '+stamp:'noch nicht im Konto gesichert'}</p>
    <div className="oh-tabs" role="group" aria-label="Wohnungsansicht">
      {([['ki','KI-Saugzentrale'],['model','3D-Modell'],['map','Roboterkarte'],['floor','Grundriss'],['fotos','Fotos']] as const).map(([v,label])=><button key={v} aria-pressed={v===view} onClick={()=>setView(v)}>{label}</button>)}
    </div>
    {view==='floor' && floor && <><div className="oh-plan"><FloorThumb floor={floor}/></div><p>{floor.rooms.length} Räume · {floor.furniture.length} Möbel im Entwurf</p></>}
    {view==='map' && namedMap && <div ref={mapPanel}><LaserFloorMap map={namedMap} state={null}/>
      <button className="at-pill alt" onClick={saveMapImage}>Kartenbild zum Vorzeigen speichern</button></div>}
    {view==='model' && floor && <ModelBoundary><Suspense fallback={<p role="status">3D-Modell wird geladen …</p>}><ApartmentModel floor={floor} twin={twin} ins={ins} devices={modelDevices} runs={runs} loadRun={loadRun} liveEst={liveEst} robot={lastPos ? {p:lastPos.p, label:'live · Stand '+new Date(lastPos.ts ?? Date.now()).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit',second:'2-digit'})} : null}/></Suspense></ModelBoundary>}
    {view==='fotos' && floor && <HomePhotos owner={owner} floor={floor} reachable={macOk}/>}
    {view==='ki' && floor && twin && ins && <RobotAI owner={owner} floor={floor as RoboFloor} twin={twin} ins={ins}/>}
    {view==='ki' && floor && map && !twin && <p role="status">Karte und Grundriss werden ausgerichtet …</p>}
    {!(view==='map'?map:view==='ki'?(floor&&map):floor) && <p role="status">{pending?'Wohnung wird geladen …':view==='ki'?'Für die KI-Auswertung werden Grundriss und Roboterkarte gebraucht.':'Für diese Ansicht ist noch keine Datei da.'}</p>}
    {issue && <p role="status">{issue}</p>}
    {(!floor || !map || issue) && <div className="at-row"><button className="at-pill alt" disabled={pending} onClick={()=>setAttempt(a=>a+1)}>Mac erneut verbinden</button>
      <label className="at-pill alt oh-file">Dateien auf diesem Gerät öffnen<input type="file" accept=".json,application/json" multiple onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';if(files.length)void importLocal(files)}}/></label></div>}
    </section><RobotControls owner={owner} reachable={macOk}/><Link className="at-pill" to="/app/mein-zwilling">Meine Geräte &amp; Verbindungen</Link></>
}
