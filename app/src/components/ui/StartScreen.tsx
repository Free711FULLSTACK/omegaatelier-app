import { ProjectEntry } from '@/atelier/ProjectEntry'
import { useSelectionMotion } from '@/ui/useSelectionMotion'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, Box, Clock3, Play, Plus, ScanLine, X } from 'lucide-react'
import { AccountLink } from '@/components/auth/AccountLink'
import { PlanStudy } from '@/atelier/PlanStudy'
import { uuid } from '@/lib/utils'
import { activateDraft, archiveDraft } from '@/atelier/drafts'
import { usePlanStore, loadLocalPlan } from '@/store/usePlanStore'
import { useUIStore } from '@/store/useUIStore'
import { createDemoPlan } from '@/data/demoPlan'
import { createBlankPlan } from '@/data/templates'
import type { PlanDocument } from '@/types'
import './startScreen.css'

const brands = [
  'Philips Hue', 'Apple Home', 'Google Home', 'Aqara', 'IKEA', 'Eve', 'Sonos', 'Shelly',
  'SwitchBot', 'Govee', 'Nuki', 'Lockin', 'Bosch', 'Tuya', 'Smart Life', 'Osaio', 'Arenti',
  'FRITZ!Box', 'Netatmo', 'Home Assistant', 'Loxone', 'Homey', 'Matter',
]

function Promo() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  return <>
    <button className="start-film" onClick={() => { setOpen(true); dialog.current?.showModal() }}>
      <Play size={14} fill="currentColor" aria-hidden/>Demo-Video<span>0:50</span>
    </button>
    <dialog ref={dialog} className="start-film-dialog" aria-label="Omega Atelier Demo-Video"
      onClose={() => setOpen(false)} onClick={e => { if (e.target === e.currentTarget) dialog.current?.close() }}>
      <button onClick={() => dialog.current?.close()} aria-label="Schließen"><X aria-hidden/></button>
      {open && <video controls muted playsInline preload="metadata" poster="/omega-promo-poster.png"
        autoPlay={!matchMedia('(prefers-reduced-motion: reduce)').matches}>
        <source src="/omega-promo.mp4" type="video/mp4"/>
        <source src="/omega-promo.webm" type="video/webm"/>
      </video>}
    </dialog>
  </>
}

export function StartScreen() {
  const go = useNavigate()
  const saved = useMemo(() => loadLocalPlan(), [])
  const demo = useMemo(createDemoPlan, [])
  const [study,setStudy]=useState('Abend')
  const modes=useSelectionMotion<HTMLDivElement>(study)
  const [error, setError] = useState('')
  function start(plan: PlanDocument, view?: '2d' | '3d') {
    try {
      // Preserve the last session before the editor replaces its local snapshot.
      if (saved && plan !== saved) archiveDraft(saved)
      const doc = plan === demo ? { ...plan, id: uuid() } : plan
      activateDraft(doc)
      usePlanStore.getState().loadDocument(doc)
      if (view) useUIStore.getState().setViewMode(view)
      go('/plan/local')
    } catch { setError('Der Entwurf konnte nicht gesichert werden. Prüfe den freien Speicher in deinem Browser.') }
  }
  const floor = demo.floors[0]
  return <div className="omega-start">
    <header>
      <Link to="/" className="start-brand" aria-label="Omega Atelier – Startseite"><b aria-hidden>Ω</b>Omega Atelier</Link>
      {__HAS_PROMO__ && <Promo/>}
      <AccountLink className="start-account"/>
    </header>
    <main>
      <div className="start-intro">
        <h1>Was planst du?</h1>
        {saved && <button className="start-resume" onClick={() => start(saved)}>
          <Clock3 size={19} aria-hidden/><span>Fortsetzen<strong>{saved.title}</strong></span><ArrowUpRight size={18} aria-hidden/>
        </button>}
      </div>
      <ProjectEntry/>
      {error && <p role="alert">{error}</p>}
      <section className="start-demo" aria-labelledby="start-example">
        <div className="start-print" data-mode={study}>
          <img alt="" src="/atelier/demo-day.webp" className="print-day"/>
          <img alt="" src="/atelier/demo-evening.webp" className="print-evening"/>
          <PlanStudy floor={floor}/>
          <div className="study-modes ui-selection" role="group" ref={modes} aria-label="Vorschau der Demo-Wohnung">
            {['Plan','Tag','Abend'].map(label=><button key={label} aria-pressed={study===label} onClick={()=>setStudy(label)}>{label}</button>)}
          </div>
        </div>
        <div className="start-copy">
          <p>{floor.rooms.length} Bereiche · {floor.furniture.length} Möbel · {floor.devices.length} Geräte</p>
          <h2 id="start-example">Demo-Wohnung</h2>
          <p>Richte die Wohnung ein und spaziere vom Wohnzimmer auf die Terrasse.</p>
          <div className="start-actions">
            <button onClick={() => start(demo,'2d')}>Grundriss öffnen<ArrowRight size={17} aria-hidden/></button>
            <button onClick={() => start(demo,'3d')}><Box size={17} aria-hidden/>Sofort in 3D</button>
          </div>
        </div>
      </section>
      <div className="start-choices">
        <button onClick={() => start(createBlankPlan(),'2d')}>
          <Plus aria-hidden/><span><strong>Neuer Plan</strong>Mit einer leeren Fläche beginnen</span><ArrowUpRight aria-hidden/>
        </button>
        <Link to="/saugroboter"><ScanLine aria-hidden/><span><strong>Roboterkarte</strong>Reinigung in der Simulation testen</span><ArrowUpRight aria-hidden/></Link>
      </div>
      <details><summary>Smart-Home-Marken im Katalog</summary><p>{brands.join(' · ')}</p></details>
    </main>
    <footer>
      <Link to="/app">Mein Atelier</Link><Link to="/impressum">Impressum</Link>
      <Link to="/datenschutz">Datenschutz</Link><Link to="/agb">AGB</Link>
      <Link to="/open-source">Open-Source-Lizenzen</Link>
    </footer>
  </div>
}
