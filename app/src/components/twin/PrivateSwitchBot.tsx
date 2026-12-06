import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from './privateApi'
import { useAuthStore } from '@/store/useAuthStore'
import { connections, guessRoom, type Control, type Device, type Overview } from './connections'
import { readVault, writeVault } from './privateVault'

/* Meine Geräte & Verbindungen (Claude, Runde 15): SwitchBot und Govee hängen am eigenen Konto,
   Schlüssel liegen nur serverseitig. Türöffner brauchen immer eine zweite, ausdrückliche Bestätigung. */

const destination = '/app/mein-zwilling'
export function PrivateTwinLink() {
  const user = useAuthStore(s => s.user)
  return user?.email_confirmed_at ? <Link className="at-pill" to={destination}>Meine Geräte &amp; Verbindungen</Link> : null
}

const LABEL: Record<Control, string> = { on: 'An', off: 'Aus', press: 'Drücken', volumeUp: 'Lauter', volumeDown: 'Leiser', channelUp: 'Kanal +', channelDown: 'Kanal −', brightnessUp: 'Heller', brightnessDown: 'Dunkler', brightness: 'Helligkeit', color: 'Farbe' }
const VALUE: Record<string, string> = { power: 'Strom', battery: 'Batterie', temperature: 'Temperatur', humidity: 'Luftfeuchte', brightness: 'Helligkeit', powerSwitch: 'Schalter', lightLevel: 'Licht', moveDetected: 'Bewegung', openState: 'Öffnung', lockState: 'Schloss', slidePosition: 'Position', version: 'Firmware', online: 'Online', colorRgb: 'Farbe' }
const keyOf = (d: Device) => d.source + ':' + d.id

function RoomPhoto({ id, owner }: { id: string; owner: string }) {
  const [url,setUrl] = useState('')
  const [error,setError] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    let objectUrl = ''
    api('photo', owner, controller.signal, id).then(r => r.blob()).then(blob => {
      if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl) }
    }).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [id,owner])
  return <figure>{url ? <img src={url} alt={'Private Referenzaufnahme '+id} style={{ maxWidth:'100%',maxHeight:480,objectFit:'contain' }}/> : error ? 'Bild nicht verfügbar.' : 'Bild wird geladen …'}<figcaption>{id}</figcaption></figure>
}

function MacPhotos({ owner }: { owner: string }) {
  const [photos,setPhotos] = useState<string[]>([]), [open,setOpen] = useState(false)
  useEffect(() => {
    const c = new AbortController()
    api('overview', owner, c.signal).then(r => r.json()).then(o => { if (!c.signal.aborted) setPhotos(Array.isArray(o.photos) ? o.photos : []) }).catch(() => {})
    return () => c.abort()
  }, [owner])
  if (!photos.length) return null
  return <section className="at-panel"><h2>Meine Referenzbilder</h2><p>Liegen nur auf deinem Mac.</p>
    <button className="at-pill alt" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Bilder schließen':photos.length+' Bilder ansehen'}</button>
    {open && <div className="at-grid">{photos.map(id=><RoomPhoto key={id} id={id} owner={owner}/>)}</div>}</section>
}

function DoorDialog({ device, onClose }: { device: Device; onClose: () => void }) {
  const [busy,setBusy] = useState(false), [msg,setMsg] = useState('')
  return <div className="oh-dialog" role="dialog" aria-modal="true" aria-labelledby="door-title">
    <div className="oh-dialog-card">
      <h3 id="door-title">{device.name}: Haustür öffnen?</h3>
      <p>Der SwitchBot drückt den Türsummer. Die Haustür ist danach für jeden offen, der davorsteht.</p>
      {msg && <p role="status">{msg}</p>}
      <div className="at-row">
        <button className="at-pill alt" onClick={onClose}>Abbrechen</button>
        <button className="at-pill oh-danger" disabled={busy} onClick={async () => {
          setBusy(true); setMsg('')
          try { await connections.command(device, 'press', { confirm: 'TUER_OEFFNEN' }); setMsg('Türsummer wurde gedrückt.'); window.setTimeout(onClose, 1400) }
          catch (e) { setMsg(e instanceof Error ? e.message : 'Hat nicht geklappt.') }
          finally { setBusy(false) }
        }}>{busy ? 'Wird gesendet …' : 'Ja, Tür jetzt öffnen'}</button>
      </div>
    </div>
  </div>
}

function DeviceRow({ d, rooms, room, onRoom }: { d: Device; rooms: Array<{ id: string; name: string }>; room: string; onRoom: (r: string) => void }) {
  const [busy,setBusy] = useState(false), [msg,setMsg] = useState(''), [values,setValues] = useState<Record<string, string | number | boolean> | null>(null)
  const [door,setDoor] = useState(false), [bright,setBright] = useState(60)
  async function run(c: Control, value?: number | string) {
    setBusy(true); setMsg('')
    try { await connections.command(d, c, value !== undefined ? { value } : {}); setMsg(LABEL[c] + ' gesendet') }
    catch (e) { setMsg(e instanceof Error ? e.message : 'Hat nicht geklappt.') }
    finally { setBusy(false) }
  }
  return <li className={'oh-dev' + (d.door ? ' oh-dev-door' : '')}>
    <div className="oh-dev-head"><strong>{d.name}</strong><small>{d.source === 'switchbot' ? 'SwitchBot' : 'Govee'} · {d.ir ? 'Infrarot · ' : ''}{d.type}</small></div>
    {rooms.length > 0 && <label className="oh-dev-room">Raum <select value={room} onChange={e => onRoom(e.target.value)}>
      <option value="">– kein Raum –</option>{rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
    <div className="at-row">
      {d.door ? <button className="at-pill oh-danger" onClick={() => setDoor(true)}>Tür öffnen …</button>
        : d.controls.filter(c => c !== 'brightness' && c !== 'color').map(c => <button key={c} className="at-pill alt" disabled={busy} onClick={() => void run(c)}>{LABEL[c]}</button>)}
      {d.controls.includes('brightness') && <label className="oh-range">Helligkeit <input type="range" min={1} max={100} value={bright} onChange={e => setBright(+e.target.value)} onPointerUp={() => void run('brightness', bright)} onKeyUp={() => void run('brightness', bright)} /></label>}
      {d.controls.includes('color') && <input type="color" aria-label={'Farbe ' + d.name} defaultValue="#ffb36b" onChange={e => void run('color', e.target.value)} />}
      {!d.ir && <button className="at-pill alt" disabled={busy} onClick={async () => { setBusy(true); setMsg(''); try { setValues((await connections.status(d)).values) } catch (e) { setMsg(e instanceof Error ? e.message : 'Status nicht lesbar.') } finally { setBusy(false) } }}>Status</button>}
    </div>
    {values && <dl className="oh-values">{Object.entries(values).map(([k, v]) => <div key={k}><dt>{VALUE[k] ?? k}</dt><dd>{typeof v === 'boolean' ? (v ? 'Ja' : 'Nein') : String(v)}</dd></div>)}{!Object.keys(values).length && <div>Keine Zustandswerte.</div>}</dl>}
    {d.ir && <small>Infrarot hat keine Rückmeldung: Ob das Gerät wirklich an ist, sieht nur der Raum selbst.</small>}
    {msg && <small role="status">{msg}</small>}
    {door && <DoorDialog device={d} onClose={() => setDoor(false)} />}
  </li>
}

function Panel({ uid, owner }: { uid: string; owner: string | null }) {
  const [info,setInfo] = useState<Overview | null>(null)
  const [devices,setDevices] = useState<Device[]>([]), [problems,setProblems] = useState<string[]>([])
  const [rooms,setRooms] = useState<Array<{ id: string; name: string }>>([])
  const [assign,setAssign] = useState<Record<string, string>>({})
  const [busy,setBusy] = useState(false), [error,setError] = useState('')
  const [edit,setEdit] = useState<'switchbot' | 'govee' | null>(null)
  const saveTimer = useRef(0)
  async function load() {
    setBusy(true); setError('')
    try {
      const o = await connections.overview(); setInfo(o)
      if (o.switchbot.connected || o.govee.connected) { const r = await connections.devices(); setDevices(r.devices); setProblems(r.problems) }
      else { setDevices([]); setProblems([]) }
    } catch (e) { setError(e instanceof Error ? e.message : 'Verbindungen konnten nicht geladen werden.') }
    finally { setBusy(false) }
  }
  useEffect(() => {
    void load()
    readVault(uid).then(v => { if (!v) return; setAssign(v.data.deviceRooms ?? {}); setRooms((v.data.floor?.rooms ?? []).map(r => ({ id: r.id, name: r.name }))) }).catch(() => {})
  }, [uid])
  function setRoom(d: Device, room: string) {
    setAssign(a => {
      const next = { ...a, [keyOf(d)]: room }
      window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => { void writeVault(uid, { deviceRooms: next }).catch(() => setError('Raumzuordnung konnte nicht gespeichert werden.')) }, 600)
      return next
    })
  }
  const roomOf = (d: Device) => assign[keyOf(d)] ?? guessRoom(d.name, rooms) ?? ''
  const groups = useMemo(() => {
    const out = new Map<string, Device[]>()
    for (const d of devices.filter(x => x.group !== 'hub')) { const r = assign[keyOf(d)] ?? guessRoom(d.name, rooms) ?? ''; out.set(r, [...(out.get(r) ?? []), d]) }
    return [...out.entries()].sort(([a], [b]) => (a ? rooms.findIndex(r => r.id === a) : 99) - (b ? rooms.findIndex(r => r.id === b) : 99))
  }, [devices, assign, rooms])
  async function connect(kind: 'switchbot' | 'govee', form: HTMLFormElement) {
    const v = new FormData(form)
    setBusy(true); setError('')
    try {
      if (kind === 'switchbot') await connections.connectSwitchBot(String(v.get('token') ?? ''), String(v.get('secret') ?? ''))
      else await connections.connectGovee(String(v.get('key') ?? ''))
      form.reset(); setEdit(null); await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Verbindung fehlgeschlagen.') }
    finally { setBusy(false) }
  }
  const card = (kind: 'switchbot' | 'govee', title: string, hint: string) => {
    const state = info?.[kind]
    return <article className="oh-conn">
      <h3>{title} {state?.connected && <span className="oh-ok">verbunden</span>}</h3>
      {state?.connected ? <p>{state.devices ?? 0} Geräte · seit {state.since ? new Date(state.since).toLocaleDateString('de-DE') : '–'}</p> : <p>{hint}</p>}
      {(!state?.connected || edit === kind) && <form className="space-y-2" onSubmit={e => { e.preventDefault(); void connect(kind, e.currentTarget) }}>
        {kind === 'switchbot' ? <>
          <label className="block">Open Token<input className="at-input" name="token" type="password" autoComplete="off" maxLength={600} required /></label>
          <label className="block">Secret Key<input className="at-input" name="secret" type="password" autoComplete="off" maxLength={200} required /></label>
        </> : <label className="block">API-Schlüssel<input className="at-input" name="key" type="password" autoComplete="off" maxLength={200} required /></label>}
        <button className="at-pill" disabled={busy}>Privat verbinden</button>
      </form>}
      {state?.connected && <div className="at-row">
        <button className="at-pill alt" onClick={() => setEdit(edit === kind ? null : kind)}>{edit === kind ? 'Schließen' : 'Schlüssel ändern'}</button>
        <button className="at-pill alt" disabled={busy} onClick={async () => { if (!confirm(title + ' von diesem Konto trennen? Der Schlüssel wird gelöscht.')) return; setBusy(true); try { await connections.disconnect(kind); await load() } catch (e) { setError(e instanceof Error ? e.message : 'Trennen fehlgeschlagen.') } finally { setBusy(false) } }}>Trennen</button>
      </div>}
    </article>
  }
  const roomName = (id: string) => rooms.find(r => r.id === id)?.name ?? 'Ohne Raum'
  return <>
    <h1>Meine Geräte &amp; Verbindungen</h1>
    <section className="at-panel"><h2>Verbindungen</h2>
      <p className="oh-sub">Gehören nur zu diesem Konto. Die Schlüssel werden geprüft, serverseitig abgelegt und nie wieder an einen Browser zurückgegeben.</p>
      {error && <p role="alert">{error}</p>}
      <div className="oh-conns">
        {card('switchbot', 'SwitchBot', 'SwitchBot-App → Profil → Einstellungen → Entwickleroptionen: Token und Secret Key hier einfügen.')}
        {card('govee', 'Govee', 'Den API-Schlüssel schickt Govee per E-Mail, sobald der Antrag durch ist.')}
      </div>
    </section>
    {devices.length > 0 && <section className="at-panel"><h2>Geräte nach Raum</h2>
      {problems.map((p, i) => <p key={i} role="status">{p}</p>)}
      {groups.map(([room, list]) => <div key={room || 'none'} className="oh-room-group"><h3>{room ? roomName(room) : 'Ohne Raum'}</h3>
        <ul className="oh-devs">{list.map(d => <DeviceRow key={keyOf(d)} d={d} rooms={rooms} room={roomOf(d)} onRoom={r => setRoom(d, r)} />)}</ul></div>)}
      <button className="at-pill alt" disabled={busy} onClick={() => void load()}>{busy ? 'Lädt …' : 'Aktualisieren'}</button>
    </section>}
    {busy && !devices.length && <p role="status">Verbindungen werden geladen …</p>}
    {owner && <MacPhotos owner={owner} />}
  </>
}

export function PrivateSwitchBot() {
  const user = useAuthStore(s => s.user), owner = useAuthStore(s => s.ownerId), initialized = useAuthStore(s => s.initialized)
  if (!initialized) return <p role="status">Konto wird geladen …</p>
  if (!user) return <><h1>Meine Geräte</h1><Link className="at-pill" to="/login?weiter=mein-zwilling">Mit meinem Konto anmelden</Link></>
  if (!user.email_confirmed_at) return <><h1>Meine Geräte</h1><p>Bestätige zuerst deine E-Mail-Adresse.</p></>
  return <Panel key={user.id} uid={user.id} owner={owner === user.id ? owner : null} />
}
