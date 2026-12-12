import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, Bot, ChevronLeft, ChevronRight,
  House, Map, Pause, Play, Ruler,
} from 'lucide-react'
import './atelier-hero.css'

const views = [
  { title: 'Haus am Feld', note: 'Architekturstudie', image: '/atelier/render.webp', alt: 'Zweigeschossiges Haus mit Holzlamellen und raumhohen Fenstern im Abendlicht' },
  { title: 'Haus am Feld', note: 'Entwurfsskizze', image: '/atelier/sketch.webp', alt: 'Perspektivische Bleistiftskizze des Hauses' },
  { title: 'Bungalow 142 m²', note: 'Aufnahme aus dem Editor', image: '/marketing/hero/film-poster-1600.webp', alt: 'Der eingerichtete Bungalow als offenes 3D-Modell' },
]

const entries = [
  { icon: Ruler, title: 'Grundriss', detail: 'Mit einer Vorlage beginnen', url: '/konfigurator' },
  { icon: House, title: 'Smart Home', detail: 'Wohnszenen ausprobieren', url: '/app/smart-home' },
  { icon: Bot, title: 'Roboterkarte', detail: 'Eine Reinigung planen', url: '/saugroboter' },
  { icon: Map, title: 'Lageplan', detail: 'Das Viertel in 3D erkunden', url: '/app?vorlage=omega&ansicht=lageplan' },
]

/** The tour downloads only when requested. A failed video leaves the poster in place. */
function Tour() {
  const film = useRef<HTMLVideoElement>(null)
  const [paused, setPaused] = useState(true)
  const [failed, setFailed] = useState(false)
  const [size] = useState(() => matchMedia('(max-width: 900px)').matches ? 960 : 1600)
  useEffect(() => {
    const node = film.current
    if (!node) return
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) void node.play().catch(() => {})
    const observer = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) node.pause() })
    observer.observe(node)
    return () => { observer.disconnect(); node.pause() }
  }, [])
  if (failed) return null
  return <>
    <video muted playsInline ref={film} preload="none" aria-hidden="true"
      onPlaying={() => setPaused(false)} onPause={() => setPaused(true)} onError={() => setFailed(true)}>
      <source src={`/marketing/hero/film-${size}.webm`} type="video/webm" />
      <source src={`/marketing/hero/film-${size}.mp4`} type="video/mp4" />
    </video>
    <button className="oa-tour-control" aria-label={paused ? 'Film abspielen' : 'Film pausieren'}
      onClick={() => paused ? void film.current?.play().catch(() => setFailed(true)) : film.current?.pause()}>
      {paused ? <Play size={18} /> : <Pause size={18} />}
    </button>
  </>
}

export function AtelierHero() {
  const [index, setIndex] = useState(0)
  const view = views[index]
  const step = (delta: number) => setIndex(i => (i + delta + views.length) % views.length)
  return <>
    <section className="oa-cover" aria-labelledby="lp-title" data-view={index}>
      <div className="oa-cover-art" key={index}>
        <img src={view.image} alt={view.alt} {...{fetchpriority: 'high'}} />
        {index === 2 && <Tour />}
      </div>
      <div className="oa-cover-copy oa-wrap">
        <p className="oa-cover-kicker">3D-Planung &amp; Smart Home</p>
        <h1 id="lp-title">Räume planen.<br /><em>Zuhause erleben.</em></h1>
        <p className="oa-cover-lead">Zeichnen Sie Ihren Grundriss, richten Sie ihn in 3D ein und testen Sie, wie Licht und Geräte zusammenspielen.</p>
        <div className="oa-cover-actions">
          <Link to="/app">Kostenlos starten <ArrowRight size={17} /></Link>
          <a href="#unternehmen">Für Unternehmen <ArrowDownRight size={16} /></a>
        </div>
      </div>
      <div className="oa-cover-controls oa-wrap" role="group" aria-label="Projektansichten">
        <div className="oa-cover-count" aria-hidden="true">0{index + 1}<i><span style={{ width: (index + 1) / views.length * 100 + '%' }} /></i>0{views.length}</div>
        <p aria-live="polite" aria-atomic="true">{view.title}<span>{view.note}</span></p>
        <button aria-label="Vorherige Ansicht" onClick={() => step(-1)}><ChevronLeft size={18} /></button>
        <button aria-label="Nächste Ansicht" onClick={() => step(1)}><ChevronRight size={18} /></button>
      </div>
    </section>
    <nav className="oa-entry" aria-label="Direkt ausprobieren">
      <div className="oa-wrap">{entries.map(({icon: Icon, title, detail, url}) =>
        <Link key={url} to={url}><Icon size={25} strokeWidth={1.4} /><div>{title}<span>{detail}</span></div><ArrowUpRight size={16} /></Link>
      )}</div>
    </nav>
  </>
}
