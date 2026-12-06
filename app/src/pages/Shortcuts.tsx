import {AlexaCompanion} from '@/components/shortcuts/AlexaCompanion'
import { ShortcutAccess } from '@/components/twin/ShortcutAccess'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, ArrowUpRight, Copy, Check } from 'lucide-react'
import { sceneUrl } from '@/features/robomap/scenes'
import {ShortcutArt,ShortcutGlyph} from '@/components/shortcuts/ShortcutArt'
import '@/components/shortcuts/shortcut-art.css'
import './shortcuts.css'

const downloads = [
  ['action-button', 'Omega Action Button', 'Öffnet ein Auswahlmenü für Atelier, Projekte, Wohnung und Geräte.'],
  ['atelier', 'Omega Atelier', 'Springt direkt in dein Atelier.'],
  ['projekte', 'Omega Projekte', 'Öffnet deine Entwurfsübersicht.'],
  ['profil', 'Omega Wohnung', 'Öffnet dein Profil mit deiner Wohnung nach der Anmeldung.'],
  ['geraete', 'Omega Geraete', 'Öffnet deine verbundenen Geräte im persönlichen Konto.'],
] as const

export default function ShortcutsPage() {
  const [name,setName] = useState('')
  const [copied,setCopied] = useState(false)
  const [issue,setIssue] = useState('')
  const runUrl = sceneUrl(name.trim())
  async function copy() {
    setIssue('')
    try { await navigator.clipboard.writeText(runUrl); setCopied(true) }
    catch { setIssue('Kopieren ist hier gesperrt. Du kannst den angezeigten Link markieren und kopieren.') }
  }
  return <section className="oa-shortcuts">
    <header className="sc-hero"><div className="sc-hero-copy"><p className="sc-eyebrow">OMEGA ATELIER / APPLE KURZBEFEHLE</p><h1>Dein Zuhause.<br/><em>Ein Impuls.</em></h1><p>Dein Atelier öffnen. Lieblingsszenen aufrufen. Deinen Roboter mit einem persönlichen Zugang erreichen.</p><a className="at-pill" href="#kurzbefehle-laden">Deinen Kurzbefehl wählen <ArrowUpRight size={16}/></a><span className="sc-hero-note">Für Siri, Aktionstaste und deinen Home-Bildschirm.</span></div><ShortcutArt/></header>
    <div className="sc-section-heading" id="kurzbefehle-laden"><div><p className="sc-eyebrow">01 / DEINE SCHNELLZUGRIFFE</p><h2>Ein kleiner Weg ins Atelier.</h2></div><span>Signiert · Ohne Zugriffsschlüssel</span></div>
    <div className="sc-grid">{downloads.map(([id,title,description])=><article className={`at-panel sc-download sc-download--${id}`} key={id}>
      <ShortcutGlyph kind={id}/><h2>{title.replace('Geraete','Geräte')}</h2><p>{description}</p>
      <a className="at-pill" href={'/shortcuts/'+encodeURIComponent(title)+'.shortcut'} download><Download size={16}/> Kurzbefehl laden</a>
    </article>)}</div>
    <section className="at-panel"><h2>Auf deinem iPhone einrichten</h2>
      <ol><li>Lade einen Kurzbefehl und öffne die Datei in der App „Kurzbefehle“.</li><li>Prüfe die enthaltenen Aktionen und tippe auf „Kurzbefehl hinzufügen“.</li><li>Starte ihn einmal. Melde dich auf Omega Atelier mit deinem Konto an, wenn du dazu aufgefordert wirst.</li></ol>
      <p>Die Dateien sind mit Apples Kurzbefehle-Werkzeug signiert. Bei „Omega Action Button“ öffnet sich zuerst die Auswahl.</p>
      <details><summary>Aktionstaste, Siri und Home-Bildschirm</summary>
        <p>Auf einem iPhone mit Aktionstaste öffnest du Einstellungen → Aktionstaste → Kurzbefehl und wählst „Omega Action Button“. Halte die Taste zum Start gedrückt.</p>
        <p>Sage zum Beispiel „Siri, Omega Wohnung“. Du kannst den Namen in Kurzbefehle anpassen. Über die Details des Kurzbefehls kannst du ihn zum Home-Bildschirm hinzufügen.</p>
      </details>
      <details><summary>NFC, Fokus und persönliche Automationen</summary>
        <p>Öffne Kurzbefehle → Automation → Neue Automation. Wähle den auf deinem Gerät verfügbaren Auslöser, etwa NFC, Tageszeit oder einen Fokuswechsel, und füge die Aktion „Kurzbefehl ausführen“ hinzu. Wähle anschließend deinen Omega-Kurzbefehl. Die möglichen Bestätigungen hängen vom Auslöser und deiner iOS-Version ab.</p>
        <p>Die hier angebotenen Kurzbefehle öffnen die Website. Für Abläufe bei gesperrtem Bildschirm verwendest du passende Geräteaktionen aus der jeweiligen Hersteller-App.</p>
      </details>
      <a href="https://support.apple.com/de-de/guide/shortcuts/welcome/ios" target="_blank" rel="noreferrer">Apple-Handbuch für Kurzbefehle <ArrowUpRight size={14}/></a>
    </section>
    <section className="at-panel"><h2>Vorhandene Szene aufrufen</h2>
      <p>Trage den exakten Namen eines Kurzbefehls ein, den du bereits in der Apple-App eingerichtet hast. Beim Öffnen des Links wird dieser Kurzbefehl ausgeführt.</p>
      <label htmlFor="shortcut-name">Name in Apple Kurzbefehle</label>
      <input id="shortcut-name" className="at-input" value={name} maxLength={150} onChange={e=>{setName(e.target.value);setCopied(false)}} placeholder="Zum Beispiel Abendlicht"/>
      {name.trim() && <><label htmlFor="shortcut-url">Aufruflink</label><input id="shortcut-url" className="at-input" readOnly value={runUrl}/>
        <div className="at-row"><button className="at-pill alt" onClick={()=>void copy()}>{copied?<Check size={16}/>:<Copy size={16}/>} {copied?'Kopiert':'Link kopieren'}</button>
          <a className="at-pill" href={runUrl}>Diesen Kurzbefehl jetzt ausführen <ArrowUpRight size={16}/></a></div></>}
      {issue && <p role="status">{issue}</p>}
    </section>
    <ShortcutAccess/>
    <AlexaCompanion/>
    <section className="at-panel"><h2>Geräte und Roboter</h2>
      <p>Dein Mac verbindet die persönlichen Roboter-Kurzbefehle mit der vorhandenen Philips-Steuerung. Dafür muss er eingeschaltet und mit dem Internet verbunden sein. Die Einrichtung für deinen privaten Zugang findest du oben.</p>
      <p>In der Geräteansicht kannst du deine Cloud-Verbindungen prüfen. Die persönliche Robotersteuerung erreichst du über dein Profil.</p>
      <div className="at-row"><Link className="at-pill alt" to="/app/mein-zwilling">Geräte öffnen</Link><Link className="at-pill alt" to="/app/profil">Wohnung und Roboter öffnen</Link></div>
    </section>
  </section>
}
