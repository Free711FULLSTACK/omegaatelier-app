import { Elevation } from './Elevation'
import { useFilmRecovery } from './useFilmRecovery'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDownRight, ArrowRight,  ChevronLeft, ChevronRight,
  Pause, Play, Plus,
} from 'lucide-react'
import { useHouseSequence } from './HouseSequence'
import './atelier-hero.css'

const views = [
  { label: 'Haus', title: 'Haus am Feld', note: 'Architekturstudie', image: '/atelier/render.webp', alt: 'Zweigeschossiges Haus mit Holzlamellen und raumhohen Fenstern im Abendlicht' },
  { label: 'Skizze', title: 'Haus am Feld', note: 'Entwurfsskizze', image: '/atelier/sketch.webp', alt: 'Perspektivische Bleistiftskizze des Hauses' },
  { label: 'Film', title: 'Bungalow 142 m²', note: 'Aufnahme aus dem Editor', image: '/marketing/hero/film-poster-1600.webp', alt: 'Der eingerichtete Bungalow als offenes 3D-Modell' },
]

/** The tour downloads only when requested. A failed video leaves the poster in place. */
function Tour() {
  const film = useRef<HTMLVideoElement>(null)
  const [paused, setPaused] = useState(true)
  const [painted, setPainted] = useState(false)
  const {events,failed,retry}=useFilmRecovery()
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
  return <>
    <video muted playsInline ref={film} {...events} preload="none" data-painted={painted&&!failed} aria-hidden="true"
      onPlaying={() => { setPainted(true); setPaused(false) }} onEnded={() => setPaused(true)} onPause={e=>{events.onPause(e);setPaused(true)}}>
      <source src={`/marketing/hero/film-${size}.mp4`} type="video/mp4" />
      <source src={`/marketing/hero/film-${size}.webm`} type="video/webm" />
    </video>
    {failed?<p className="oa-tour-error" role="status">Film unterbrochen. <button onClick={()=>{if(film.current)retry(film.current)}}>Erneut versuchen</button></p>:<button className="oa-tour-control" aria-label={paused ? 'Film abspielen' : 'Film pausieren'}
      onClick={() => paused ? void film.current?.play().catch(() => setPaused(true)) : film.current?.pause()}>
      {paused ? <Play size={18} /> : <Pause size={18} />}
    </button>}
  </>
}

function HouseStudy({ poster, screen, active }: Pick<ReturnType<typeof useHouseSequence>, 'poster' | 'screen'> & {active: boolean}) {
  return <div className="oa-study" aria-hidden={!active}>
    <img ref={poster} src={views[0].image} width="1500" height="844" alt={views[0].alt} {...{fetchpriority: 'high'}} />
    <canvas className="oa-projection" ref={screen} width="1500" height="844" aria-hidden="true"/>
    <Elevation/>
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
    <section className="oa-cover" id="architektur" aria-labelledby="house-title" data-view={index}
      onTouchStart={e => {
        const t = e.touches[0]
        swipe.current = e.touches.length === 1 && !(e.target as Element).closest('a:not(.oa-study-link),button,input') ? { x:t.clientX, y:t.clientY } : null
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
        <p className="oa-cover-kicker">Raumplanung in 3D</p>
        <h1 id="house-title">
          <span><span>Dein Raum.</span></span>{' '}
          <span><em>Dein Licht.</em></span>
        </h1>
        <p key={index} className="oa-cover-lead">{index===0?'Zeichne deinen Grundriss, richte ihn ein und erlebe, wie sich das Licht im Raum verändert.':index===2?'Fliege über den Bungalow und gehe danach auf Augenhöhe durch die Zimmer.':'Vom ersten Strich bis zur Fassade. Erkunde das Haus am Feld aus drei Perspektiven.'}</p>
        <div className="oa-cover-actions">
          <Link to="/start">Kostenlos planen <ArrowRight size={18}/></Link>
          <a href={index===2?'#vorfuehrung':'#modell'}>{index===2?'Zum Bungalow':'Modell erkunden'} <ArrowDownRight size={17}/></a>
          <div className="cover-links">
            <Link to="/app">Mein Atelier</Link>
            <a href="#unternehmen">Für Unternehmen</a>
          </div>
        </div>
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
  </>
}
