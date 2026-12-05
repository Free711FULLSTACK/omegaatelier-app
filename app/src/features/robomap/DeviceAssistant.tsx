import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles, Trash2, X } from 'lucide-react'
import { HomeRun, canTargetRooms, STATE_DE, supports, type HrCaps, type HrState, type HrVectorMap, type HrDirection } from './homerun'
import { basic, labelValue, settings, understand, type Basic, type DeviceData, type Intent, type SettingValue, type TargetMode } from './deviceActions'

const initial: DeviceData = { controls:{}, values:{}, metrics:{} }
const targets: Record<TargetMode,string> = { rooms:'Ausgewählte Räume',spot:'Punktreinigung',zone:'Bereich' }
const stats: Record<string,[string,string]> = {
  total_area:['Gesamtfläche','m²'],total_time:['Reinigungszeit gesamt','min'],total_runs:['Reinigungen',''],
  side_minutes:['Seitenbürste übrig','min'],main_minutes:['Hauptbürste übrig','min'],filter_minutes:['Filter übrig','min'],mop_minutes:['Wischmopp übrig','min'],
  mop:['Mopp',''],fault:['Fehlercode',''],
}

const area = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 })
const roomColors = ['#868cbc','#759faf','#c09997','#ac91b4','#8fa796']

function geometryKey(map: HrVectorMap | null) {
  return map ? JSON.stringify([map.floor_id, map.map_id, map.layout_revision, map.width, map.height, map.origin, map.resolution_cm]) : ''
}

function TargetMap({map, mode, selected, set}: {map: HrVectorMap; mode: TargetMode; selected: number[]; set: (v: number[]) => void}) {
  const [cursor, setCursor] = useState<[number,number] | null>(null)
  const rooms = map.rooms.filter(room => selected.includes(room.id))
  const toggleRoom = (id: number) => set(selected.includes(id) ? selected.filter(value => value !== id) : [...selected,id])
  function pick(x: number, y: number) {
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return
    if (mode === 'zone' && selected.length === 2) {
      if (selected[0] === x || selected[1] === y) return
      set([Math.min(selected[0],x), Math.min(selected[1],y), Math.max(selected[0],x), Math.max(selected[1],y)])
    } else set([x,y])
  }
  let summary = ''
  if (mode === 'rooms' && rooms.length) {
    summary = rooms.map(r => r.name).join(', ') + ' · ' + area.format(rooms.reduce((sum,r) => sum + r.area_m2, 0)) + ' m²'
  } else if (mode === 'zone' && selected.length === 4) {
    const metres = map.resolution_cm / 100
    summary = area.format((selected[2]-selected[0])*metres) + ' × ' + area.format((selected[3]-selected[1])*metres) + ' m'
  } else if (mode === 'spot' && selected.length) summary = 'Reinigungspunkt gesetzt'
  const hint = mode === 'rooms' ? 'Räume im Grundriss oder in der Liste auswählen.' : mode === 'spot' ? 'Reinigungspunkt wählen.' : selected.length === 2 ? 'Jetzt die diagonal gegenüberliegende Ecke wählen.' : 'Erste Ecke des Bereichs wählen.'
  return <div className="hr-target">
    <p>{hint}</p>
    <svg viewBox={`-2 -2 ${map.width+4} ${map.height+4}`} aria-label={mode === 'rooms' ? 'Raumauswahl auf der Gerätekarte' : 'Ziel auf der Gerätekarte. Pfeiltasten bewegen, Eingabetaste wählt.'}
      tabIndex={mode === 'rooms' ? undefined : 0}
      onFocus={() => { if (mode !== 'rooms') setCursor([Math.floor(map.width/2),Math.floor(map.height/2)]) }}
      onBlur={() => setCursor(null)}
      onKeyDown={e => {
        if (!cursor || mode === 'rooms') return
        const [x,y] = cursor
        const step = e.shiftKey ? 5 : 1
        switch (e.key) {
          case 'ArrowLeft': setCursor([Math.max(0,x-step),y]); break
          case 'ArrowRight': setCursor([Math.min(map.width-1,x+step),y]); break
          case 'ArrowUp': setCursor([x,Math.max(0,y-step)]); break
          case 'ArrowDown': setCursor([x,Math.min(map.height-1,y+step)]); break
          case 'Enter': case ' ': pick(x,y); break
          default: return
        }
        e.preventDefault()
      }}
      onClick={e => {
        if (mode === 'rooms') return
        const matrix = e.currentTarget.getScreenCTM()
        if (!matrix) return
        const point = new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse())
        const x = Math.round(point.x), y = Math.round(point.y)
        if (x >= 0 && x < map.width && y >= 0 && y < map.height) { setCursor([x,y]); pick(x,y) }
      }}>
      {map.rooms.map((r,i) => <path key={r.id} className={mode === 'rooms' ? 'hr-room-target' : undefined}
        onClick={mode === 'rooms' ? () => toggleRoom(r.id) : undefined}
        fill={mode === 'rooms' && selected.includes(r.id) ? '#83ebd8' : roomColors[i%roomColors.length]}
        fillRule="evenodd" stroke="#101c2a" strokeWidth=".5" d={r.rings.map(ring=>'M'+ring.map(p=>p.join(' ')).join('L')+'Z').join(' ')}><title>{r.name} · {area.format(r.area_m2)} m²</title></path>)}
      {mode !== 'rooms' && selected.length >= 2 && <circle cx={selected[0]} cy={selected[1]} r="1.7" fill="#fff" stroke="#234"/>}
      {mode === 'zone' && selected.length === 4 && <rect x={selected[0]} y={selected[1]} width={selected[2]-selected[0]} height={selected[3]-selected[1]} fill="#59e4cd55" stroke="#fff" strokeWidth=".6"/>}
      {mode !== 'rooms' && cursor && <circle className="hr-target-cursor" cx={cursor[0]} cy={cursor[1]} r="2.6" fill="none" stroke="#fff" strokeWidth=".5" />}
    </svg>
    {mode === 'rooms' && <div className="hr-room-list">{map.rooms.map(r => <label key={r.id}>
      <input type="checkbox" checked={selected.includes(r.id)} onChange={() => toggleRoom(r.id)} />
      {r.name} · {area.format(r.area_m2)} m²
    </label>)}</div>}
    <div className="hr-target-summary"><output>{summary}</output>{selected.length > 0 && <button onClick={()=>set([])}>Auswahl löschen</button>}</div>
  </div>
}

export function DeviceAssistant({hr,state,caps,map,reload}:{hr:HomeRun;state:HrState|null;caps:HrCaps|null;map:HrVectorMap|null;reload:()=>Promise<HrVectorMap|null>}) {
  const [open,setOpen]=useState(false),[tab,setTab]=useState('Auftrag'),[data,setData]=useState<DeviceData>(initial)
  const geminiRequest = useRef<AbortController | null>(null)
  const [planning, setPlanning] = useState(false)
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[text,setText]=useState(''),[pending,setPending]=useState<Intent|null>(null)
  const [target,setTarget]=useState<TargetMode>('rooms'),[passes,setPasses]=useState(1)
  const selectionKey = JSON.stringify([hr.cfg.url, geometryKey(map), target])
  const [choice, setChoice] = useState<{ key: string; selected: number[] }>({key:'', selected:[]})
  const selection = choice.key === selectionKey ? choice.selected : []
  const setSelection = (selected: number[]) => setChoice({key:selectionKey, selected})
  const dialog=useRef<HTMLDialogElement>(null), locked=useRef(false)
  const online=!!state?.connected && (state.source!=='cloud'||state.online===true) && (state.last_update==null||Date.now()/1000-state.last_update<60)
  const docked=online && (state?.state==='docked'||state?.state==='charging')
  const advanced=caps?.features?.includes('assistant')
  const statusOnly=!advanced && caps?.features?.includes('assistant_status')
  const tabs=['Auftrag', ...(advanced ? ['Einstellungen'] : []), ...(caps?.features?.includes('target_clean') || supports(caps,'rooms') || supports(caps,'goto') || supports(caps,'zones') ? ['Karte'] : []), 'Status']
  const fetchDetails=advanced || (statusOnly && tab==='Status')
  useEffect(()=>{
    if(!open) return
    const el=dialog.current
    el?.showModal()
    return ()=>el?.close()
  },[open])
  useEffect(()=>{
    if(!open||!fetchDetails) {setData(initial);return}
    const ac=new AbortController()
    const refresh=()=>hr.req<DeviceData>('/api/assistant',undefined,ac.signal).then(d=>{if(!ac.signal.aborted)setData(d)}).catch(()=>{if(!ac.signal.aborted){setData(initial);setMessage('Die Gerätedaten sind gerade nicht erreichbar.')}})
    void refresh();const timer=setInterval(refresh,10000)
    return ()=>{clearInterval(timer);ac.abort()}
  },[hr,open,fetchDetails])
  useEffect(() => { setChoice(current => current.key === selectionKey ? current : {key:selectionKey, selected:[]}) }, [selectionKey])
  useEffect(() => {
    return () => { geminiRequest.current?.abort(); geminiRequest.current = null }
  }, [open, tab, hr])
  useEffect(() => { setPlanning(false) }, [open, tab, hr])
  function allowed(a:string) {
    if (a==='status') return true
    if (!online) return false
    if (a==='resume') return supports(caps,'start') && state?.state==='paused'
    if (a==='start' && (state?.state==='paused' || state?.state==='cleaning')) return false
    if (a==='pause' && state?.state!=='cleaning') return false
    if (a==='home' && (docked || state?.state==='returning')) return false
    if (a.startsWith('drive_')) return supports(caps,'remote') && caps?.remote_directions?.includes(a.slice(6) as HrDirection)
    if (a in basic) return supports(caps,a as Exclude<Basic,'resume'>)
    if (a==='zone') return !!data.controls.zone || supports(caps,'zones')
    if (a==='empty') return docked && caps?.features?.includes('empty')
    return !!data.controls[a]
  }
  async function send<T>(fn:()=>Promise<T>, msg:string|((result:T)=>string)='Tuya hat den Auftrag angenommen.') {
    if(locked.current)return
    locked.current=true;setBusy(true);setMessage('')
    try {const result=await fn();setMessage(typeof msg==='function'?msg(result):msg);setPending(null)}
    catch(e){setMessage(e instanceof Error?e.message:'Auftrag fehlgeschlagen')}
    finally{locked.current=false;setBusy(false)}
  }
  function perform(i:Intent) {
    const a=i.action
    if(!allowed(a)){setMessage('Für den aktuellen Gerätezustand nicht verfügbar.');return}
    if(a==='status'){setTab('Status');setPending(null);return}
    if (a === 'rooms' && i.roomNames?.length) {
      const matchName = (s: string) => s.trim().normalize('NFC').toLocaleLowerCase('de-DE')
      const matches = i.roomNames.map(name => (map?.rooms ?? []).filter(r => matchName(r.name) === matchName(name)))
      const unique = matches.every(group => group.length === 1)
      setTarget('rooms'); setTab('Karte'); setPending(null)
      setChoice({key:JSON.stringify([hr.cfg.url, geometryKey(map), 'rooms']),
        selected:unique ? [...new Set(matches.map(group => group[0].id))] : []})
      setMessage(unique ? 'Bitte die markierte Raumauswahl prüfen.' : 'Raumname fehlt oder ist mehrdeutig. Bitte direkt auf der Karte wählen.')
      return
    }
    if(a in targets){setTarget(a as TargetMode);setTab('Karte');setPending(null);return}
    if(a.startsWith('drive_')) {void send(()=>hr.remote(a.slice(6) as HrDirection),'Fahrimpuls beendet und Stopp gesendet.');return}
    if(a in basic) {void send(()=>hr.command(a==='resume'?'start':a as Exclude<Basic,'resume'>));return}
    if(a==='request'){
      void send(async()=>{
        await hr.req('/api/assistant',{action:a,value:i.value})
        return reload()
      }, refreshed => {
        if (!refreshed) return 'Karte angefordert. Die Bridge hat noch keine Karte geliefert.'
        return refreshed.map_source==='realtime' ? 'Echtzeitkarte geladen.' : 'Karte angefordert. Staubi liefert weiterhin die gespeicherte Etage.'
      })
      return
    }
    void send(()=>hr.req('/api/assistant',{action:a,value:i.value??true}))
  }
  const savedRooms = target === 'rooms' && map?.map_source === 'stored' && canTargetRooms(map)
  const [confirmedKey, setConfirmedKey] = useState('')
  const floorKey = JSON.stringify([selectionKey, selection, open, map?.map_source])
  async function startTarget() {
    if (target === 'rooms' && map) {
      try {
        await hr.cleanMapRooms(map, selection, passes, savedRooms && confirmedKey === floorKey)
      } finally {
        setConfirmedKey('')
        void reload()
      }
      setSelection([])
      return
    }
    const fresh = await reload()
    if (!fresh) throw new Error('Das Ziel konnte nicht mit der Gerätekarte abgeglichen werden. Bitte erneut versuchen.')
    if (geometryKey(fresh) !== geometryKey(map)) throw new Error('Die Gerätekarte hat sich geändert. Bitte das Ziel neu auswählen.')
    if (fresh.map_source !== 'realtime' || !fresh.layout_revision) throw new Error('Staubi liefert gerade eine gespeicherte Karte. Die Auswahl ist vorgemerkt.')
    await hr.req('/api/map/target-clean',{revision:fresh.layout_revision,mode:target,target:selection,passes:target==='spot'?1:passes})
    setSelection([])
  }
  function localPreview() {
    const named = /^(?:reinige|putze) (?:bitte )?(?:die |das |den )?(.+?)[.!]?$/iu.exec(text.trim())
    const name = named?.[1].trim().toLocaleLowerCase('de-DE')
    const room = map?.rooms.find(r => r.name.toLocaleLowerCase('de-DE') === name)
    const intent = room ? {action:'rooms', roomNames:[room.name]} : understand(text, data)
    setPending(intent); setMessage(intent ? '' : 'Bitte einen einzelnen Auftrag formulieren oder unten auswählen.')
  }
  async function geminiPreview() {
    if (planning || busy || !text.trim()) return
    const ac = new AbortController()
    geminiRequest.current?.abort(); geminiRequest.current = ac
    setPlanning(true); setPending(null); setMessage('')
    try {
      const intent = await hr.req<Intent>('/api/assistant/gemini', {text}, ac.signal)
      if (ac.signal.aborted) return
      if (intent.action === 'unclear') setMessage('Gemini konnte keinen eindeutigen Einzelauftrag ableiten.')
      else { setPending(intent); setMessage('Vorschlag von Gemini. Bitte vor dem Ausführen prüfen.') }
    } catch (e) { if (!ac.signal.aborted) setMessage((e as Error).message) }
    finally { if (geminiRequest.current === ac) { geminiRequest.current = null; setPlanning(false) } }
  }
  function preview(i:Intent){setPending(i);setMessage('')}
  const openPanel=()=>{setTab(statusOnly?'Status':'Auftrag');setMessage('');setPending(null);setOpen(true)}
  const title=(a:string)=>settings[a as keyof typeof settings]??basic[a as Basic]??targets[a as TargetMode]??({drive_forward:'Vorwärts',drive_backward:'Rückwärts',drive_turn_left:'Links drehen',drive_turn_right:'Rechts drehen'} as Record<string,string>)[a]??'Status anzeigen'
  return <>
    <button className="hr-ai-trigger" aria-label="KI-Assistent öffnen" onClick={openPanel}><Sparkles size={15}/> KI</button>
    {docked && caps?.features?.includes('empty') && <button className="hr-empty" disabled={busy} onClick={()=>{openPanel();setPending({action:'empty',value:true});setTab('Auftrag')}}><Trash2 size={14}/>Staubbehälter entleeren</button>}
    {open && createPortal(<dialog aria-label={'KI-Assistent für ' + (caps?.name || 'den Saugroboter')} className="hr-assistant" ref={dialog} onCancel={()=>setOpen(false)} onClose={e=>{if(!e.currentTarget.open)setOpen(false)}}>
      <header><div><small>{caps?.name || 'Saugroboter'}</small><h2>KI-Assistent</h2></div><button aria-label="Assistent schließen" onClick={()=>setOpen(false)}><X size={18}/></button></header>
      <nav aria-label="Assistentenbereiche">{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{setTab(t);setPending(null);setMessage('')}}>{t}</button>)}</nav>
      <section className="hr-content">
        {tab==='Auftrag'&&<>
          <form onSubmit={e=>{e.preventDefault();if(!planning)localPreview()}}>
            <label htmlFor="hr-input">Was soll {caps?.name?.split(' ')[0] || 'der Roboter'} tun?</label>
            <div><input id="hr-input" maxLength={500} value={text} disabled={planning}
              onChange={e=>{setText(e.target.value);setPending(null);setMessage('')}} placeholder="Zum Beispiel: Reinige die Küche"/>
              <button disabled={planning || busy}>Vorschau</button></div>
          </form>
          {advanced && <div className="hr-gemini"><button type="button" disabled={!caps?.gemini_ready || !text.trim() || busy || planning}
            onClick={()=>void geminiPreview()}>{planning ? 'Gemini liest den Auftrag …' : 'Mit Gemini planen'}</button>
            <small>{caps?.gemini_ready ? 'Sendet deinen Auftragstext an Google.' : 'Auf dem Mac im Bridge-Ordner mit ./homerun gemini einrichten.'}</small></div>}
          <div className="hr-actions">{Object.entries(basic).filter(([a])=>supports(caps,a==='resume'?'start':a as Exclude<Basic,'resume'>)).map(([a,l])=><button key={a} disabled={!allowed(a)||busy} onClick={()=>preview({action:a})}>{l}</button>)}</div>
          {supports(caps,'remote')&&<fieldset><legend>Fernbedienung</legend><div className="hr-pad">{([['forward','↑ Vor'],['turn_left','↶ Links'],['turn_right','Rechts ↷'],['backward','↓ Zurück']] as const).map(([d,l])=><button key={d} disabled={busy||!online||!caps?.remote_directions?.includes(d)} onClick={()=>void send(()=>hr.remote(d as HrDirection),'Fahrimpuls beendet und Stopp gesendet.')}>{l}</button>)}</div></fieldset>}
        </>}
        {tab==='Einstellungen'&&<>
          {!advanced&&<p>Die verbundene Bridge meldet keine erweiterten Geräteeinstellungen.</p>}
          {Object.entries(settings).filter(([key])=>data.controls[key] && (key !== 'empty' || docked)).map(([key,l])=>{
            const c=data.controls[key],v=data.values[key]
            if(c.kind==='trigger')return <div className="hr-setting" key={key}><span>{l}</span><button disabled={!allowed(key)||busy} onClick={()=>preview({action:key,value:true})}>Auswählen</button></div>
            const vals:SettingValue[]=c.kind==='bool'?[true,false]:(c.options??[])
            return <label className="hr-setting" key={key}>{l}<select aria-label={l} disabled={!online||busy} value={pending?.action===key?String(pending.value):v==null?'':String(v)} onChange={e=>{const value=vals.find(o=>String(o)===e.target.value);if(value!==undefined)preview({action:key,value})}}>
              <option value="" disabled>Wählen</option>{vals.map(o=><option value={String(o)} key={String(o)}>{labelValue(key,o)}</option>)}</select></label>
          })}
        </>}
        {tab==='Karte'&&<>
          <fieldset className="hr-target-controls" disabled={busy}><legend>Zielauswahl</legend><div className="hr-actions">{Object.entries(targets).map(([key,l])=><button key={key} aria-pressed={target===key} disabled={!allowed(key)} onClick={()=>{if(key!==target){setTarget(key as TargetMode);setSelection([])}}}>{l}</button>)}</div>
          {map&&<TargetMap key={selectionKey} map={map} mode={target} selected={selection} set={setSelection}/>}
          {savedRooms && <label className="hr-setting"><span>Staubi steht auf dieser Etage der letzten Fahrt.</span><input type="checkbox" checked={confirmedKey === floorKey}
            onChange={e=>setConfirmedKey(e.target.checked ? floorKey : '')}/></label>}
          {!savedRooms && map?.map_source!=='realtime'&&<p>Staubi liefert gerade keine Echtzeitkarte. Du kannst dein Ziel vorbereiten. Starten wird verfügbar, sobald die Livekarte vorliegt.</p>}
          <div className="hr-actions"><button disabled={busy||!allowed('request')} onClick={()=>perform({action:'request',value:'get_both'})}>Karte und Fahrspur anfordern</button>
          <button disabled={busy||!allowed('mapping')} onClick={()=>preview({action:'mapping',value:true})}>Schnellkartierung</button></div>
          {target!=='spot'&&<label className="hr-setting">Durchgänge<select value={passes} onChange={e=>setPasses(Number(e.target.value))}>{[1,2,3,4,5].map(n=><option key={n}>{n}</option>)}</select></label>}
          <button className="hr-submit" disabled={busy||!allowed(target)||!map?.layout_revision||(map.map_source!=='realtime'&&!(savedRooms&&confirmedKey===floorKey))||(target==='rooms'?!selection.length:target==='spot'?selection.length!==2:selection.length!==4||selection[0]===selection[2]||selection[1]===selection[3])}
            onClick={()=>void send(startTarget)}>{targets[target]} starten</button></fieldset>
        </>}
        {tab==='Status'&&<dl className="hr-metrics">{[
          ['Gerätestatus',online&&state?STATE_DE[state.state]:'Offline / ausstehend'],['Akku',state?.battery!=null?state.battery+' %':'–'],
          ['Gereinigte Fläche',state?.clean_area!=null?state.clean_area+' m²':'–'],['Reinigungszeit',state?.clean_time!=null?state.clean_time+' min':'–'],
          ...Object.entries(stats).map(([key,[label,unit]])=>[label,data.metrics[key]==null?'–':key==='fault'&&data.metrics[key]===0?'Keine gemeldet':labelValue(key,data.metrics[key])+' '+unit])
        ].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      </section>
      {pending&&<footer><span>{title(pending.action)}{pending.roomNames?.length ? ' · '+pending.roomNames.join(', ') : ''}{pending.value!==undefined&&data.controls[pending.action]?.kind!=='trigger'&&pending.action in settings?' · '+labelValue(pending.action,pending.value):''}</span><button className="hr-submit" disabled={busy||!allowed(pending.action)} onClick={()=>perform(pending)}>{pending.action in targets ? 'Auf Karte prüfen' : 'Ausführen'}</button></footer>}
      {message&&<p className="hr-feedback" role="status">{message}</p>}
    </dialog>,document.body)}
  </>
}
