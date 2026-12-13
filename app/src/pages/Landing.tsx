import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, Eye, Pause, Pencil, Play, Sofa } from 'lucide-react'
import { MarketingLayout } from '@/components/marketing/Marketing'
import { TEMPLATES } from '@/data/templates'
import { PLANS } from '@/lib/entitlements'
import { AtelierHero } from './landing/AtelierHero'
import { PlanShowcase } from './landing/PlanShowcase'
import '@/styles/landing.css'
import {ShortcutArt} from '@/components/shortcuts/ShortcutArt'
import '@/components/shortcuts/shortcut-art.css'

const IMG = '/marketing/hero/'

function Picture({ name, alt, eager = false, className }: { name: string; alt: string; eager?: boolean; className?: string }) {
  return (
    <picture className={className}>
      <source type="image/webp" srcSet={`${IMG}${name}-1280.webp 1280w, ${IMG}${name}-1920.webp 1920w`} sizes={name === 'haus-tag' ? '(max-width: 860px) 100vw, 60vw' : '100vw'} />
      <img src={`${IMG}${name}-1920.jpg`} alt={alt} width={1920} height={1080} loading={eager ? 'eager' : 'lazy'} decoding="async" {...(eager ? { fetchpriority: 'high' } : {})} />
    </picture>
  )
}

/** Echter Grundriss der Vorlage „Bungalow 142 m²" (cm), zeichnet sich Wand für Wand. */
function PlanDrawing({ className }: { className?: string }) {
  const d = useMemo(() => {
    const plan = TEMPLATES.find((t) => t.id === 'house-bungalow')?.build()
    const floor = plan?.floors.find((f) => f.id === plan.activeFloorId) ?? plan?.floors[0]
    if (!floor) return null
    const xs = floor.walls.flatMap((w) => [w.a.x, w.b.x]), ys = floor.walls.flatMap((w) => [w.a.y, w.b.y])
    const x0 = Math.min(...xs) - 60, y0 = Math.min(...ys) - 60
    return {
      viewBox: `${x0} ${y0} ${Math.max(...xs) - x0 + 60} ${Math.max(...ys) - y0 + 60}`,
      walls: [...floor.walls].sort((p, q) => q.thickness - p.thickness),
      rooms: floor.rooms.filter((r) => r.zoneType !== 'outdoor' && r.polygon.length > 2).map((r) => ({
        id: r.id, name: r.name,
        x: r.polygon.reduce((s, p) => s + p.x, 0) / r.polygon.length,
        y: r.polygon.reduce((s, p) => s + p.y, 0) / r.polygon.length,
      })),
    }
  }, [])
  if (!d) return null
  return (
    <svg className={className} viewBox={d.viewBox} role="img" aria-label="Grundriss der Vorlage Bungalow 142 m²" preserveAspectRatio="xMidYMid meet">
      {d.walls.map((w, i) => (
        <line key={w.id} x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y} pathLength={1}
          className={`lp-wall lp-wall--${w.subtype ?? 'wall'}`}
          style={{ strokeWidth: w.subtype === 'window' ? 4 : w.subtype === 'door' ? 2 : Math.max(8, w.thickness * 0.9), ['--i' as string]: i } as CSSProperties} />
      ))}
      {d.rooms.map((r, i) => <text key={r.id} x={r.x} y={r.y} className="lp-room" style={{ ['--i' as string]: i } as CSSProperties}>{r.name}</text>)}
    </svg>
  )
}

function useReducedMotion(): boolean {
  const [r, setR] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const m = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!m) return
    const on = () => setR(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return r
}

/** Sanftes Einblenden beim Scrollen; ohne JS/IntersectionObserver bleibt alles sichtbar. */
function useReveal(root: React.RefObject<HTMLElement>) {
  useEffect(() => {
    const el = root.current
    if (!el || !('IntersectionObserver' in window)) return
    el.dataset.rv = 'on'
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target) }
    }), { rootMargin: '0px 0px -8% 0px', threshold: 0.12 })
    el.querySelectorAll('.lp-rv').forEach((n) => io.observe(n))
    return () => io.disconnect()
  }, [root])
}

const STEPS: { icon: ReactNode; title: string; text: string }[] = [
  { icon: <Pencil size={18} />, title: 'Grundriss zeichnen', text: 'Wände ziehen wie auf Papier — oder mit einer Vorlage wie dem Bungalow beginnen. Maße stehen direkt im Plan.' },
  { icon: <Sofa size={18} />, title: 'Einrichten und gestalten', text: 'Möbel aus dem Katalog, Materialien für Böden und Wände, dazu Fassade und Dach des Hauses.' },
  { icon: <Eye size={18} />, title: 'Erleben und zeigen', text: 'Als Puppenhaus von oben, in Augenhöhe durch die Räume oder im Lageplan mit Nachbarschaft — und als Bild festhalten.' },
]

const FAQ: { q: string; a: string }[] = [
  { q: 'Muss ich etwas installieren?', a: 'Nein. OmegaAtelier läuft im Browser, am Rechner wie auf dem Tablet. Auf Wunsch legen Sie es wie eine App auf Ihrem Gerät ab.' },
  { q: 'Wie komme ich vom Grundriss zum 3D-Haus?', a: 'Sie zeichnen Wände und Räume im Plan oder starten mit einer Vorlage. Die 3D-Ansicht entsteht daraus automatisch — als Puppenhaus, in Augenhöhe oder im Lageplan.' },
  { q: 'Was kostet OmegaAtelier?', a: `Der Einstieg ist kostenlos. ${PLANS.filter((p) => p.price > 0).map((p) => `${p.name} kostet ${p.price} €`).join(', ')} im Monat. Lösungen für Unternehmen bieten wir auf Anfrage an.` },
  { q: 'Können Sie OmegaAtelier für mein Unternehmen einrichten?', a: 'Ja. Wir richten Ihre Hausmodelle, Fassaden und Materialien ein und passen das Erscheinungsbild an Ihre Marke an. Umfang und Preis klären wir in einem kurzen Gespräch.' },
  { q: 'Wo werden meine Entwürfe gespeichert?', a: 'Ohne Konto bleiben Ihre Entwürfe lokal in Ihrem Browser gespeichert.' },
]

const LIGHTS = [
  { id: 'morgen', label: 'Morgen', time: '08:00' },
  { id: 'tag', label: 'Tag', time: '15:00' },
  { id: 'abend', label: 'Abend', time: '19:00' },
  { id: 'nacht', label: 'Nacht', time: '23:00' },
] as const

/** Wait for the selected photograph before uncovering it. Only one fixed
 * camera for all exposures, so the floor and walls stay aligned. */
function Projection({ frames, index }: { frames: {name:string; alt:string}[]; index:number }) {
  const stage = useRef<HTMLDivElement>(null)
  const [shown, show] = useState(index)
  useEffect(() => {
    const photo = stage.current?.querySelectorAll('img')[index]
    if (!photo || shown === index) return
    let stale = false
    const reveal = () => { if (!stale && photo.naturalWidth) show(index) }
    if (photo.complete) reveal()
    else photo.addEventListener('load', reveal)
    return () => { stale = true; photo.removeEventListener('load', reveal) }
  },[index,shown])
  return <div className="lp-light-stage" ref={stage}>
    {frames.map(({name,alt}, k) => <Picture key={name} name={name}
      className={'lp-light-shot' + (k === shown ? ' is-on' : '')} alt={k === shown ? alt : ''}/>)}
    <div className="lp-light-veil" aria-hidden="true"/>
  </div>
}

function Dial({ label, options, index, select, running = false }: {
  label:string; options:{ title:string; label:string }[]; index:number; select:(index:number)=>void; running?:boolean
}) {
  return <div className="lp-light-dial" role="radiogroup" aria-label={label} onKeyDown={e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const n = options.length
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? n-1 :
      ['ArrowDown','ArrowRight'].includes(e.key) ? (index+1)%n :
      ['ArrowLeft','ArrowUp'].includes(e.key) ? (index+n-1)%n : null
    if (next === null) return
    e.preventDefault()
    select(next)
    e.currentTarget.querySelectorAll('button')[next]?.focus()
  }}>
    {options.map((item,k) => <button key={item.title} type="button" role="radio" aria-checked={k === index}
      tabIndex={k === index ? 0 : -1} onClick={() => select(k)} className={k === index ? 'is-on' : ''}>
      <span>{item.title}</span>{item.label}
      {k === index && running && <i className="lp-light-progress" aria-hidden="true"/>}
    </button>)}
  </div>
}

function LightSection() {
  const reduced = useReducedMotion()
  const [i, setI] = useState(2)
  const [auto, setAuto] = useState(!reduced)
  const box = useRef<HTMLElement>(null)
  const [seen, setSeen] = useState(false)
  const running = auto && seen
  useEffect(() => { if (reduced) setAuto(false) },[reduced])
  useEffect(() => {
    const el = box.current
    if (!el || !('IntersectionObserver' in window)) return
    let inView = false
    const update = () => setSeen(inView && !document.hidden)
    const io = new IntersectionObserver(([e]) => {
      inView = e.intersectionRatio >= .32
      update()
    }, { threshold: .32 })
    io.observe(el)
    document.addEventListener('visibilitychange',update)
    return () => { io.disconnect(); document.removeEventListener('visibilitychange',update) }
  }, [])
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setI(v => (v+1)%LIGHTS.length),4200)
    return () => window.clearInterval(timer)
  }, [running])
  return (
    <section ref={box} id="licht" className={`lp-light lp-light--${LIGHTS[i].id}`} aria-labelledby="lp-light-title" data-playing={running}>
      <Projection frames={LIGHTS.map(l => ({name:'licht-'+l.id,alt:`Dasselbe Haus um ${l.time} Uhr in OmegaAtelier`}))} index={i}/>
      <div className="lp-wrap lp-light-copy lp-rv">
        <p className="lp-eyebrow lp-eyebrow--light"><i aria-hidden="true" />Licht, wie es wirklich fällt</p>
        <h2 id="lp-light-title">Wie wohnt es sich<br />um <em key={i}>{LIGHTS[i].time}</em>?</h2>
        <p className="lp-lead lp-lead--light">Sonne, Schatten und Lampen folgen der Uhrzeit. Prüfen Sie Ihren Entwurf zu jeder Stunde, bevor die erste Wand steht.</p>
        <div className="lp-exposure" onFocus={e => { if (e.target.getAttribute('role') === 'radio') setAuto(false) }}>
          <Dial label="Tageszeit" index={i} select={k => { setI(k); setAuto(false) }}
            options={LIGHTS.map(l => ({title:l.time,label:l.label}))} running={running}/>
          <button type="button" className="lp-auto" aria-label={auto ? 'Lichtwechsel anhalten' : 'Lichtwechsel abspielen'} onClick={() => setAuto(!auto)}>
            {auto ? <Pause size={15} fill="currentColor"/> : <Play size={15} fill="currentColor"/>}
          </button>
        </div>
      </div>
    </section>
  )
}

/**
 * Fassade (Claude, Runde 9): dieselbe Vorlage als gebautes Haus — Aufnahmen aus dem
 * Render-Bereich des Ateliers (`_claude/tools/facade-wk.cjs`), Stil per Klick wie in der App.
 */
const FACADES = [
  { id: 'putz', label: 'Putz · Flachdach', note: 'Moderner Bungalow', mood: 'tag' },
  { id: 'klinker', label: 'Klinker · Satteldach', note: 'Münsterländer Klassiker', mood: 'tag' },
  { id: 'abend', label: 'Am Abend', note: 'Licht in den Fenstern', mood: 'nacht' },
] as const
function FacadeSection() {
  const [i, setI] = useState(0)
  return (
    <section id="fassade" className={`lp-light lp-light--${FACADES[i].mood} lp-facade`} aria-labelledby="lp-facade-title">
      <Projection index={i} frames={FACADES.map(f => ({ name:'fassade-'+f.id, alt:`Der Bungalow als gebautes Haus (${f.label}) in OmegaAtelier` }))}/>
      <div className="lp-wrap lp-light-copy lp-rv">
        <p className="lp-eyebrow lp-eyebrow--light"><i aria-hidden="true" />Fassade, wie gebaut</p>
        <h2 id="lp-facade-title">Von außen —<br /><em>wie im echten Leben.</em></h2>
        <p className="lp-lead lp-lead--light">Aus denselben Außenwänden entsteht das Haus: Fenster und Haustür sitzen dort, wo Sie sie geplant haben — mit Sockel, Dach, Rinne und Garten. Putz oder Klinker, Flach- oder Satteldach: ein Klick.</p>
        <Dial label="Fassade" index={i} select={setI} options={FACADES.map(f => ({title:f.note,label:f.label}))}/>
      </div>
    </section>
  )
}

const JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'OmegaAtelier',
  applicationCategory: 'DesignApplication',
  operatingSystem: 'Web',
  inLanguage: 'de',
  description: '3D-Hausplanung im Browser: Grundriss zeichnen, einrichten und als begehbares 3D-Haus mit Licht zu jeder Tageszeit erleben.',
  offers: PLANS.map((p) => ({ '@type': 'Offer', name: p.name, price: String(p.price), priceCurrency: 'EUR' })),
}

/**
 * Vorher-Nachher (Runde 15): Die Platte zeichnet erst den Grundriss und baut das
 * Haus daraus auf (Intro wie bisher). Danach wird sie zum Vergleich — ein Regler
 * schiebt die Grenze zwischen Plan und 3D. Bedienung: ziehen, tippen oder Pfeiltasten
 * (natives Range-Element, daher Tastatur und Screenreader ohne Zusatzlogik).
 */
function ComparePlate() {
  const reduced = useReducedMotion()
  const [compare, setCompare] = useState(reduced)
  const [split, setSplit] = useState(reduced ? 50 : 100)
  /** Nur das einmalige Aufziehen des Reglers ist animiert — beim Ziehen folgt die Kante dem Finger direkt. */
  const [revealing, setRevealing] = useState(false)
  const fig = useRef<HTMLElement>(null)
  useEffect(() => {
    if (reduced) { setCompare(true); setSplit(50); return }
    const el = fig.current
    if (!el) return
    // Start erst, wenn das Intro tatsächlich gelaufen ist (die Platte pausiert außerhalb des Sichtfelds).
    const plan = el.querySelector('.lp-plate-plan:not(.lp-cmp-plan)')
    const timers: number[] = []
    // animationend bubbelt auch von den Wandlinien hoch — nur das Ende des Plan-Schrumpfens zählt.
    const go = (e: Event) => {
      if (e.target !== plan || (e as AnimationEvent).animationName !== 'lp-key') return
      plan?.removeEventListener('animationend', go)
      setCompare(true); setRevealing(true)
      timers.push(window.setTimeout(() => setSplit((v) => (v === 100 ? 50 : v)), 60))
      timers.push(window.setTimeout(() => setRevealing(false), 60 + 400))
    }
    plan?.addEventListener('animationend', go)
    return () => { plan?.removeEventListener('animationend', go); timers.forEach((t) => window.clearTimeout(t)) }
  }, [reduced])
  // Klassen am Rahmen, nicht an der figure: useReveal setzt dort `is-in` imperativ, React würde es beim Re-Render löschen.
  return (
    <figure ref={fig} className="lp-plate lp-rv">
      <div className={`lp-plate-frame${compare ? ' is-compare' : ''}${revealing ? ' is-revealing' : ''}`} style={{ ['--split' as string]: `${split}%` } as CSSProperties}>
        <Picture name="haus-tag" className="lp-plate-render" alt="Dasselbe Haus als 3D-Puppenhaus bei Tageslicht in OmegaAtelier" />
        <PlanDrawing className="lp-plate-plan" />
        {compare && (
          <>
            <div className="lp-cmp-clip" aria-hidden="true"><PlanDrawing className="lp-plate-plan lp-cmp-plan" /></div>
            <span className="lp-cmp-tag lp-cmp-tag--a" aria-hidden="true">Grundriss</span>
            <span className="lp-cmp-tag lp-cmp-tag--b" aria-hidden="true">3D</span>
            <span className="lp-cmp-handle" aria-hidden="true"><i /></span>
            <input
              className="lp-cmp-range" type="range" min={0} max={100} step={1} value={split}
              onChange={(e) => setSplit(Number(e.target.value))}
              aria-label="Vergleich Grundriss und 3D-Ansicht"
              aria-valuetext={`${split} % Grundriss`}
            />
          </>
        )}
      </div>
      <figcaption><span>Grundriss · Bungalow 142 m²</span><span>{compare ? 'Regler ziehen · Plan ↔ 3D' : '→ 3D-Puppenhaus · 15:00'}</span></figcaption>
    </figure>
  )
}

export function LandingPage() {
  const root = useRef<HTMLDivElement>(null)
  useReveal(root)
  useEffect(() => {
    const meta = document.querySelector('meta[name="description"]')
    const prev = meta?.getAttribute('content')
    meta?.setAttribute('content', 'OmegaAtelier macht aus einem Grundriss ein begehbares 3D-Haus — mit Möbeln, Fassade, Umgebung und Licht zu jeder Tageszeit. Für Bauherren, Makler, Bauträger und Fertighausanbieter.')
    return () => { if (prev != null) meta?.setAttribute('content', prev) }
  }, [])
  // MarketingLayout handles in-page navigation and initial scroll restoration.
  const paid = PLANS.filter((p) => p.price > 0)
  return (
    <MarketingLayout title="3D-Hausplanung und Smart Home im Browser" invitation={
      <div className="oa-footer-invitation">
        <div><p className="oa-kicker">Ihr nächstes Projekt</p><h2>Vom Plan<br /><em>zum Raum.</em></h2></div>
        <Link to="/konfigurator" className="oa-button oa-button--light">Kostenlos starten <span aria-hidden="true">↗</span></Link>
      </div>
    }>
      <div className="lp" ref={root}>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />

        <AtelierHero />

        {/* ── Vorführung: Grundriss im Bild, Tageszeit, Smart Home, Rundgang (Runde 7) ── */}
        <PlanShowcase />

        {/* ── Für Unternehmen ── */}
        <section className="lp-biz" id="unternehmen" aria-labelledby="lp-biz-title">
          <div className="lp-wrap lp-biz-grid">
            <div className="lp-rv">
              <p className="lp-eyebrow lp-eyebrow--light"><i aria-hidden="true" />Für Unternehmen</p>
              <h2 id="lp-biz-title">Ihr Hausmodell <em>im Kundengespräch.</em></h2>
              <p className="lp-lead lp-lead--light">Zeigen Sie Interessenten, wie ein anderer Boden wirkt oder wo abends die Sonne steht. Wir richten das Atelier mit Ihren Grundrissen, Materialien und Markenfarben ein.</p>
              <ul className="lp-biz-list">
                <li><Check size={16} aria-hidden="true" />Ihre Hausmodelle und Grundrisse, fertig eingerichtet</li>
                <li><Check size={16} aria-hidden="true" />Fassaden, Dächer und Materialien aus Ihrem Sortiment</li>
                <li><Check size={16} aria-hidden="true" />Ihr Logo, Ihre Farben, Ihre Sprache</li>
                <li><Check size={16} aria-hidden="true" />Läuft im Browser — ohne Installation beim Kunden</li>
              </ul>
              <div className="lp-cta">
                <Link className="lp-btn lp-btn--light" to="/kontakt?thema=unternehmen">Demo anfragen <ArrowRight size={16} aria-hidden="true" /></Link>
                <span className="lp-note">Umfang und Preis auf Anfrage</span>
              </div>
            </div>
            <div className="lp-compare lp-rv" role="table" aria-label="Klassische Visualisierung und OmegaAtelier im Vergleich">
              <div role="row" className="lp-compare-head"><span role="columnheader">Klassische Visualisierung</span><span role="columnheader">OmegaAtelier</span></div>
              <div role="row"><span role="cell">Jede Ansicht ist ein eigener Auftrag</span><span role="cell">Ein Modell, jede Perspektive</span></div>
              <div role="row"><span role="cell">Grundriss ändert sich — neue Bilder</span><span role="cell">Änderungen sofort sichtbar</span></div>
              <div role="row"><span role="cell">Feste Uhrzeit im Bild</span><span role="cell">Licht von Morgen bis Nacht</span></div>
              <div role="row"><span role="cell">Standbild im Exposé</span><span role="cell">Begehbar im Gespräch</span></div>
            </div>
          </div>
        </section>

        <section className="lp-shortcuts" aria-labelledby="lp-shortcuts-title"><div className="lp-wrap lp-shortcuts-grid">
          <div className="lp-shortcuts-copy lp-rv"><p className="lp-eyebrow lp-eyebrow--light"><i aria-hidden="true"/>Apple Kurzbefehle</p><h2 id="lp-shortcuts-title">Ihr Zuhause.<br/><em>Auf ein Wort.</em></h2><p>Vom ersten Entwurf in den Alltag. Öffnen Sie Ihr Atelier mit Siri, legen Sie Ihre Projekte auf die Aktionstaste und rufen Sie eigene Szenen auf.</p><Link className="lp-btn lp-btn--light" to="/app/kurzbefehle">Kurzbefehle entdecken <ArrowRight size={16} aria-hidden="true"/></Link><span className="lp-shortcuts-note">Signierte Downloads und eine geführte Einrichtung für Ihr iPhone.</span></div>
          <ShortcutArt/>
        </div></section>

        {/* ── Ablauf: Grundriss zeichnet sich → 3D-Puppenhaus (startet im Sichtbereich) ── */}
        <section className="lp-section lp-section--tint" aria-labelledby="lp-steps">
          <div className="lp-wrap lp-how">
            <div className="lp-rv">
              <p className="lp-eyebrow"><i aria-hidden="true" />So funktioniert es</p>
              <h2 id="lp-steps">Aus einer Linie<br /><em>wird ein Zuhause.</em></h2>
              <ol className="lp-how-steps">
                {STEPS.map((s, k) => (
                  <li key={s.title}><div className="lp-step-icon" aria-hidden="true">{s.icon}</div><div><span>Schritt {k + 1}</span><h3>{s.title}</h3><p>{s.text}</p></div></li>
                ))}
              </ol>
            </div>
            <ComparePlate />
          </div>
        </section>

        <LightSection />
        <FacadeSection />

        {/* ── Preise ── */}
        <section className="lp-section lp-wrap" aria-labelledby="lp-prices">
          <div className="lp-head lp-rv">
            <p className="lp-eyebrow"><i aria-hidden="true" />Preise</p>
            <h2 id="lp-prices">Kostenlos beginnen.<br /><em>Erweitern, wenn es passt.</em></h2>
          </div>
          <div className="lp-plans">
            {PLANS.map((p) => (
              <article key={p.tier} className={`lp-rv${p.tier === 'pro' ? ' is-featured' : ''}`}>
                <h3>{p.name}</h3>
                <p className="lp-price"><strong>{p.price} €</strong><span>/ Monat</span></p>
                <ul>{p.points.filter((x) => !x.startsWith('Alles aus')).slice(0, 4).map((x) => <li key={x}><Check size={14} aria-hidden="true" />{x.replace('✨ ', '')}</li>)}</ul>
                <Link className="lp-textlink" to={p.tier === 'free' ? '/app' : '/kontakt?paket=' + p.tier}>
                  {p.tier === 'free' ? 'Kostenlos starten' : p.name + ' anfragen'} →
                </Link>
              </article>
            ))}
            <article className="lp-rv lp-plan-biz">
              <h3>Unternehmen</h3>
              <p className="lp-price"><strong>Auf Anfrage</strong></p>
              <ul><li><Check size={14} aria-hidden="true" />Eingerichtet auf Ihr Sortiment</li><li><Check size={14} aria-hidden="true" />In Ihrer Marke</li><li><Check size={14} aria-hidden="true" />Für Website, Beratung und Messe</li></ul>
              <Link className="lp-textlink" to="/kontakt?thema=unternehmen">Demo anfragen →</Link>
            </article>
          </div>
          <p className="lp-small">{paid.length ? 'Alle Leistungen der Pakete:' : ''} <Link className="lp-textlink" to="/preise">Preise im Detail ansehen →</Link></p>
        </section>

        {/* ── FAQ ── */}
        <section className="lp-section lp-section--tint" aria-labelledby="lp-faq">
          <div className="lp-wrap lp-faq-grid">
            <div className="lp-head lp-rv">
              <p className="lp-eyebrow"><i aria-hidden="true" />Häufige Fragen</p>
              <h2 id="lp-faq">Kurz <em>beantwortet.</em></h2>
            </div>
            <div className="lp-faq">
              {FAQ.map((f) => <details key={f.q} className="lp-rv"><summary>{f.q}</summary><p>{f.a}</p></details>)}
            </div>
          </div>
        </section>
      </div>
    </MarketingLayout>
  )
}
