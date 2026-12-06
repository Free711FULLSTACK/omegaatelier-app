import {useEffect,useState} from 'react'
import {useAuthStore} from '@/store/useAuthStore'
const labels:Record<string,string>={
 'robot.status':'Status und Akku','robot.capabilities':'Verfügbare Aktionen','robot.rooms':'Räume auflisten','robot.last-cleaning':'Letzte Reinigung',
 'robot.start':'Reinigung starten','robot.pause':'Pausieren','robot.resume':'Fortsetzen','robot.stop':'Beenden','robot.home':'Zur Station','robot.fan':'Saugstärke','robot.water':'Wasserstufe','robot.clean-rooms':'Räume reinigen','robot.clean-zone':'Zone reinigen',
}
type Token={id:string;label:string;scopes:string[];expires:number;revoked:number|null}
async function call(path:string,method='GET',body?:unknown) {
 const session=useAuthStore.getState().session
 if(!session)throw Error('Bitte melde dich erneut an.')
 const r=await fetch('/api/shortcuts/'+path,{method,headers:{Authorization:'Bearer '+session.access_token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(12000)})
 if(!r.ok)throw Error(r.status===503?'Der Kurzbefehle-Dienst wird noch eingerichtet.':'Der Zugriff konnte nicht bestätigt werden.')
 return r.json()
}
export function ShortcutAccess() {
 const owner=useAuthStore(s=>s.ownerId)
 const [tokens,setTokens]=useState<Token[]>([]),[available,setAvailable]=useState<string[]>([]),[online,setOnline]=useState(false)
 const [selected,setSelected]=useState<string[]>(['robot.status']),[name,setName]=useState('Mein iPhone')
 const [key,setKey]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
 const [action,setAction]=useState('robot.status'),[parameters,setParameters]=useState('{}')
 useEffect(()=>{setKey('');setTokens([]);setAvailable([]);setNotice('');if(owner)void refresh()},[owner])
 async function refresh(){try{const d=await call('tokens');setTokens(d.tokens);setOnline(d.bridge.online);setAvailable(d.bridge.actions);setNotice('')}catch(e){setNotice((e as Error).message)}}
 async function create(){setBusy(true);setNotice('');try{const d=await call('tokens','POST',{label:name,scopes:selected});setKey(d.token);await refresh()}catch(e){setNotice((e as Error).message)}finally{setBusy(false)}}
 async function test(){setBusy(true);setNotice('');try{
  const r=await fetch('/api/shortcuts/v1/run',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},body:JSON.stringify({action:'robot.status',parameters:{}}),cache:'no-store',signal:AbortSignal.timeout(25000)})
  const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error==='bridge_offline'?'Dein Mac ist gerade nicht verbunden.':data.error==='result_pending'?'Die Abfrage läuft noch. Der Dienst hat noch kein Ergebnis bestätigt.':'Statusabfrage fehlgeschlagen.')
  setNotice(data.data.speech)
 }catch(e){setNotice((e as Error).message)}finally{setBusy(false)}}
 if(!owner)return <section className="at-panel"><h2>Deinen Roboter per Kurzbefehl erreichen</h2><p>Melde dich mit dem Eigentümerkonto an, um Berechtigungen für deine Kurzbefehle einzurichten.</p></section>
 return <section className="at-panel"><h2>Zugriff für deine Kurzbefehle</h2><p role="status">{online?'Dein Mac ist verbunden.':'Dein Mac ist gerade nicht verbunden.'}</p>
  <button className="at-pill alt" onClick={()=>void refresh()}>Verbindung prüfen</button>
  <form onSubmit={e=>{e.preventDefault();void create()}}><label>Bezeichnung<input className="at-input" value={name} onChange={e=>setName(e.target.value)} maxLength={80} required/></label>
   <fieldset><legend>Erlaubte Aktionen</legend>{Object.entries(labels).map(([id,label])=><label key={id} style={{display:'block',padding:'.35rem 0'}}><input type="checkbox" style={{width:'auto',marginRight:'.5rem'}} checked={selected.includes(id)} disabled={!available.includes(id)} onChange={e=>setSelected(s=>e.target.checked?[...s,id]:s.filter(x=>x!==id))}/>{label}{!available.includes(id)&&' · derzeit nicht verfügbar'}</label>)}</fieldset>
   <p>Der Zugang gilt 90 Tage und kann hier jederzeit widerrufen werden.</p><button className="at-pill" disabled={busy||!online||!selected.length}>Zugang erstellen</button>
  </form>
  {key&&<div className="surface p-4"><h3>Zugang für Apple Kurzbefehle</h3><p>Übertrage diesen Schlüssel jetzt in deinen privaten Kurzbefehl. Beim Verlassen dieser Seite wird er ausgeblendet.</p>
   <label>Zugriffsschlüssel<input className="at-input" type="password" autoComplete="off" readOnly value={key}/></label>
   <button className="at-pill alt" onClick={()=>void navigator.clipboard.writeText(key).then(()=>setNotice('Schlüssel kopiert.')).catch(()=>setNotice('Bitte kopiere den Schlüssel aus dem Feld.'))}>Schlüssel kopieren</button>
   <button className="at-pill alt" disabled={busy||!selected.includes('robot.status')} onClick={()=>void test()}>Status sicher abfragen</button>
  </div>}
  {notice&&<p role="status">{notice}</p>}
  <ul>{tokens.map(t=><li key={t.id} style={{margin:'.6rem 0'}}><strong>{t.label}</strong> · {t.revoked?'Widerrufen':t.expires<Date.now()?'Abgelaufen':'Gültig bis '+new Date(t.expires).toLocaleDateString('de-DE')}<small style={{display:'block'}}>{t.scopes.map(s=>labels[s]??s).join(', ')}</small>{!t.revoked&&<button className="at-pill alt" onClick={()=>void call('tokens/'+t.id,'DELETE').then(()=>{setKey('');return refresh()}).catch(e=>setNotice(e.message))}>Widerrufen</button>}</li>)}</ul>
  <p><a className="at-pill alt" href="/shortcuts/Omega%20Roboterstatus.shortcut" download>Roboterstatus als Kurzbefehl laden</a></p><p>Beim Import deinen persönlichen Zugang einsetzen. „Omega Roboterstatus“ liest den bestätigten Gerätestatus vor.</p>
  <details><summary>HTTPS-Aktion in Apple Kurzbefehle einrichten</summary>
   <label>Aktion<select className="at-input" value={action} onChange={e=>setAction(e.target.value)}>{Object.entries(labels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   <p>Rufe zuerst mit „Inhalte von URL abrufen“ die Adresse https://omegaatelier.de/api/shortcuts/v1/request-id per GET mit deinem Authorization-Header auf. Speichere das Antwortfeld „id“. Verwende anschließend „Inhalte von URL abrufen“ mit POST und JSON als Anfragetext.</p>
   <label>Adresse<input className="at-input" readOnly value="https://omegaatelier.de/api/shortcuts/v1/run"/></label>
   <p>Setze den Header Authorization auf „Bearer “ gefolgt von deinem Schlüssel. Setze Idempotency-Key auf die gespeicherte Auftrags-ID. Bei einem Wiederholungsversuch verwendest du dieselbe ID.</p>
   <label>Parameter als JSON<textarea className="at-input" value={parameters} onChange={e=>setParameters(e.target.value)} rows={3}/></label>
   <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify({action,parameters:(()=>{try{return JSON.parse(parameters)}catch{return 'Ungültiges JSON'}})()},null,2)}</pre>
   <p>Prüfe im Ergebnis zuerst „ok“. Bei true enthält „data“ die Antwort. Für robot.status kannst du „data → speech“ an „Text sprechen“ übergeben. Bei „result_pending“ enthält „job“ die Auftrags-ID. Frage GET /api/shortcuts/v1/jobs/&lt;ID&gt; mit demselben Authorization-Header ab.</p>
   <p>Räume und gespeicherte Zonen benötigen die aktuelle Kartenrevision sowie confirmedFloor=true nach deiner Prüfung der Etage. „robot.rooms“ liefert Raum-IDs und Revision. Parameter für mehrere Räume sind rooms als Zahlenliste und revision. Für eine Zone ist rect ein Rechteck aus vier Kartenkoordinaten.</p>
  </details>
 </section>
}
