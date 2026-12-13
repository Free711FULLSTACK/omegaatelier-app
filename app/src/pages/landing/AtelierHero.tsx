import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, Bot, ChevronLeft, ChevronRight,
  House, Map, Pause, Play, Ruler, Plus,
} from 'lucide-react'
import { useHouseSequence } from './HouseSequence'
import './atelier-hero.css'

const views = [
  { label: 'Haus', title: 'Haus am Feld', note: 'Architekturstudie', image: '/atelier/render.webp', alt: 'Zweigeschossiges Haus mit Holzlamellen und raumhohen Fenstern im Abendlicht' },
  { label: 'Skizze', title: 'Haus am Feld', note: 'Entwurfsskizze', image: '/atelier/sketch.webp', alt: 'Perspektivische Bleistiftskizze des Hauses' },
  { label: 'Film', title: 'Bungalow 142 m²', note: 'Aufnahme aus dem Editor', image: '/marketing/hero/film-poster-1600.webp', alt: 'Der eingerichtete Bungalow als offenes 3D-Modell' },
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
  const [painted, setPainted] = useState(false)
  const [failed, setFailed] = useState(false)
  const [size] = useState(() => matchMedia('(max-width: 900px)').matches ? 960 : 1600)
  useEffect(() => {
    const node = film.current
    if (!node) return
    const preference = matchMedia('(prefers-reduced-motion: reduce)')
    if (!preference.matches) void node.play().catch(() => {})
    const pause = () => { if (preference.matches || document.hidden) node.pause() }
    preference.addEventListener('change', pause)
    document.addEventListener('visibilitychange', pause)
    const observer = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) node.pause() })
    observer.observe(node)
    return () => {
      observer.disconnect()
      preference.removeEventListener('change', pause)
      document.removeEventListener('visibilitychange', pause)
      node.pause()
    }
  }, [])
  if (failed) return <p className="oa-tour-error" role="status">Film nicht verfügbar. Das Titelbild bleibt sichtbar.</p>
  return <>
    <video muted playsInline ref={film} preload="none" data-painted={painted} aria-hidden="true"
      onPlaying={() => { setPainted(true); setPaused(false) }} onEnded={() => setPaused(true)} onPause={() => setPaused(true)} onError={() => setFailed(true)}>
      <source src={`/marketing/hero/film-${size}.webm`} type="video/webm" />
      <source src={`/marketing/hero/film-${size}.mp4`} type="video/mp4" />
    </video>
    <button className="oa-tour-control" aria-label={paused ? 'Film abspielen' : 'Film pausieren'}
      onClick={() => paused ? void film.current?.play().catch(() => setFailed(true)) : film.current?.pause()}>
      {paused ? <Play size={18} /> : <Pause size={18} />}
    </button>
  </>
}

function HouseStudy({ poster, screen, active }: Pick<ReturnType<typeof useHouseSequence>, 'poster' | 'screen'> & {active: boolean}) {
  return <div className="oa-study" aria-hidden={!active}>
    <img ref={poster} src={views[0].image} width="1500" height="844" alt={views[0].alt} {...{fetchpriority: 'high'}} />
    <canvas className="oa-projection" ref={screen} width="1500" height="844" aria-hidden="true"/>
    <a tabIndex={active ? undefined : -1} className="oa-study-link oa-study-material" href="#fassade" aria-label="Fassaden vergleichen">
      <Plus size={16}/><span>Fassade</span>
    </a>
    <a tabIndex={active ? undefined : -1} className="oa-study-link oa-study-light" href="#licht" aria-label="Tageslicht testen">
      <Plus size={16}/><span>Licht</span>
    </a>
  </div>
}

export function AtelierHero() {
  const [index, setIndex] = useState(0)
  const swipe = useRef<{ x:number; y:number } | null>(null)
  const view = views[index]
  const house = useHouseSequence(index === 0)
  const step = (delta: number) => setIndex(i => (i + delta + views.length) % views.length)
  return <>
    <section className="oa-cover" aria-labelledby="lp-title" data-view={index}
      onTouchStart={e => {
        const t = e.touches[0]
        swipe.current = e.touches.length === 1 && !(e.target as Element).closest('a,button,input') ? { x:t.clientX, y:t.clientY } : null
      }}
      onTouchCancel={() => { swipe.current = null }}
      onTouchEnd={e => {
        const from = swipe.current
        swipe.current = null
        if (!from || e.touches.length) return
        const dx = e.changedTouches[0].clientX - from.x, dy = e.changedTouches[0].clientY - from.y
        if (Math.abs(dx) >= 55 && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1)
      }}>
      <div className="oa-cover-art">
        <HouseStudy active={index === 0} poster={house.poster} screen={house.screen} />
        {index !== 0 && <img key={index} src={view.image} alt={view.alt} />}
        {index === 2 && <Tour />}
      </div>
      <div className="oa-cover-copy oa-wrap">
        <p className="oa-cover-kicker">3D-Hausplanung &amp; Smart Home</p>
        <h1 id="lp-title">
          <span><span>Vom Grundriss</span></span>{' '}
          <span><em>zum Zuhause.</em></span>
        </h1>
        <p className="oa-cover-lead">Richten Sie Räume ein, vergleichen Sie Fassaden und erleben Sie Ihr Zuhause bei Tageslicht und am Abend.</p>
        <div className="oa-cover-actions">
          <Link to="/app">Kostenlos planen <ArrowRight size={17} /></Link>
          <a href="#unternehmen">Für Unternehmen <ArrowDownRight size={16} /></a>
        </div>
        <p className="oa-cover-access">Direkt im Browser · Ohne Anmeldung starten</p>
      </div>
      <div className="oa-cover-controls oa-wrap" role="group" aria-label="Projektansichten"
        onKeyDown={event => {
          if (event.altKey || event.metaKey || event.ctrlKey || event.target instanceof HTMLInputElement) return
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? views.length - 1
            : event.key === 'ArrowLeft' ? (index + views.length - 1) % views.length
            : event.key === 'ArrowRight' ? (index + 1) % views.length : null
          if (next === null) return
          event.preventDefault()
          setIndex(next)
          if ((event.target as Element).closest('.oa-view-picks')) {
            event.currentTarget.querySelectorAll<HTMLButtonElement>('.oa-view-picks button')[next]?.focus()
          }
        }}>
        {house.transport}
        {(index !== 0 || !house.transport) && <div className="oa-cover-count" aria-hidden="true">0{index + 1}<i><span style={{ width: (index + 1) / views.length * 100 + '%' }} /></i>0{views.length}</div>}
        <p aria-live="polite" aria-atomic="true">
          <span className="oa-view-index">{index + 1} von {views.length}</span>{view.title}<span>{view.note}</span>
        </p>
        <div className="oa-view-picks">
          {views.map(({ label, image }, i) => <button key={label} aria-pressed={i === index}
            onClick={() => setIndex(i)} aria-label={label + ' zeigen'} title={label + ' zeigen'}>
            <img src={i === 2 ? '/marketing/hero/film-poster-960.webp' : image} alt="" width="58" height="40" />
            {i === 2 && <Play size={14} fill="currentColor" aria-hidden />}
          </button>)}
        </div>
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
