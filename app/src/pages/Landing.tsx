/**
 * Startseite (EPIC L, Runde L2 — Claude, 26.11.2026): markt- und
 * businessorientiert. Basis ist Richtung B aus dem Landing-Labor (Grundriss
 * zeichnet sich → 3D-Haus), dazu Richtung C als Licht-Sektion. Zwei Wege:
 * Bauherren starten kostenlos, Unternehmen fragen eine Demo an.
 *
 * Regeln: nur Funktionen, die es im Produkt gibt; keine erfundenen Kunden,
 * Zitate oder Kennzahlen. Preise kommen aus `PLANS` (lib/entitlements).
 * Bilder: echte Aufnahmen aus dem Atelier (Umgebung „Modell", eigene Assets),
 * `_claude/tools/shots-wk.cjs` mit fester Kamera. Alte Startseite:
 * `_claude/runde6-start/src/pages/Landing.tsx`.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Building2, Check, Cpu, Eye, Factory, Key, Pause, Pencil, Play, Sofa, Users } from 'lucide-react'
import { MarketingLayout } from '@/components/marketing/Marketing'
import { TEMPLATES } from '@/data/templates'
import { PLANS } from '@/lib/entitlements'
import { PlanShowcase } from './landing/PlanShowcase'
import '@/styles/landing.css'
import {ShortcutArt} from '@/components/shortcuts/ShortcutArt'
import '@/components/shortcuts/shortcut-art.css'

const IMG = '/marketing/hero/'

function Picture({ name, alt, eager = false, className }: { name: string; alt: string; eager?: boolean; className?: string }) {
  return (
    <picture className={className}>
      <source type="image/webp" srcSet={`${IMG}${name}-1280.webp 1280w, ${IMG}${name}-1920.webp 1920w`} sizes="(max-width: 860px) 100vw, 60vw" />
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

const FACTS = [
  { k: '3 Ansichten', v: 'Puppenhaus, Ich-Perspektive, Lageplan' },
  { k: 'Morgen bis Nacht', v: 'Tageslicht, Schatten und Lampen' },
  { k: 'Bau-Studio', v: 'Klinker, Putz, Naturstein, Holz, Dachformen' },
  { k: 'Im Browser', v: 'ohne Installation, auch auf dem Tablet' },
]

const STEPS: { icon: ReactNode; title: string; text: string }[] = [
  { icon: <Pencil size={18} />, title: 'Grundriss zeichnen', text: 'Wände ziehen wie auf Papier — oder mit einer Vorlage wie dem Bungalow beginnen. Maße stehen direkt im Plan.' },
  { icon: <Sofa size={18} />, title: 'Einrichten und gestalten', text: 'Möbel aus dem Katalog, Materialien für Böden und Wände, dazu Fassade und Dach des Hauses.' },
  { icon: <Eye size={18} />, title: 'Erleben und zeigen', text: 'Als Puppenhaus von oben, in Augenhöhe durch die Räume oder im Lageplan mit Nachbarschaft — und als Bild festhalten.' },
]

const SEGMENTS: { icon: ReactNode; who: string; text: string }[] = [
  { icon: <Users size={20} />, who: 'Bauherren & Familien', text: 'Grundriss verstehen, Varianten vergleichen und das Licht prüfen — bevor Sie unterschreiben.' },
  { icon: <Key size={20} />, who: 'Makler', text: 'Im Beratungsgespräch gehen Interessenten durch die Räume, auch wenn das Haus noch nicht steht.' },
  { icon: <Building2 size={20} />, who: 'Bauträger & Projektentwickler', text: 'Häuser und Wohnungen mit Möbeln, Fassade und Umgebung zeigen, solange nur Pläne existieren.' },
  { icon: <Factory size={20} />, who: 'Fertighausanbieter', text: 'Hausmodelle im Gespräch live verändern: Grundriss, Fassade, Dachform und Farben.' },
  { icon: <Cpu size={20} />, who: 'Smart-Home-Fachbetriebe', text: 'Geräte im Grundriss planen und zeigen, wie das Zuhause morgens, abends oder bei Abwesenheit reagiert.' },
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

function LightSection() {
  const reduced = useReducedMotion()
  const [i, setI] = useState(2)
  const [auto, setAuto] = useState(true)
  const box = useRef<HTMLElement>(null)
  const [seen, setSeen] = useState(false)
  // Wechsel erst, wenn die Sektion sichtbar ist — spart Bandbreite und Aufmerksamkeit.
  useEffect(() => {
    const el = box.current
    if (!el || !('IntersectionObserver' in window)) { setSeen(true); return }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect() } }, { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!auto || reduced || !seen) return
    const t = window.setInterval(() => setI((v) => (v + 1) % LIGHTS.length), 4200)
    return () => window.clearInterval(t)
  }, [auto, reduced, seen])
  return (
    <section ref={box} className={`lp-light lp-light--${LIGHTS[i].id}`} aria-labelledby="lp-light-title">
      <div className="lp-light-stage">
        {LIGHTS.map((l, k) => (
          <Picture key={l.id} name={`licht-${l.id}`} className={`lp-light-shot${k === i ? ' is-on' : ''}`} alt={k === i ? `Dasselbe Haus um ${l.time} Uhr in OmegaAtelier` : ''} />
        ))}
        <div className="lp-light-veil" aria-hidden="true" />
      </div>
      <div className="lp-wrap lp-light-copy">
        <p className="lp-eyebrow lp-eyebrow--light"><i aria-hidden="true" />Licht, wie es wirklich fällt</p>
        <h2 id="lp-light-title">Wie wohnt es sich<br />um <em>{LIGHTS[i].time}</em>?</h2>
        <p className="lp-lead lp-lead--light">Sonne, Schatten und Lampen folgen der Uhrzeit. Prüfen Sie Ihren Entwurf zu jeder Stunde — bevor die erste Wand steht.</p>
        <div className="lp-light-dial" role="radiogroup" aria-label="Tageszeit">
          {LIGHTS.map((l, k) => (
            <button key={l.id} type="button" role="radio" aria-checked={k === i} onClick={() => { setAuto(false); setI(k) }} className={k === i ? 'is-on' : ''}>
              <span>{l.time}</span>{l.label}
              {k === i && auto && !reduced && seen && <i className="lp-light-progress" aria-hidden="true" />}
            </button>
          ))}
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
    <section className={`lp-light lp-light--${FACADES[i].mood} lp-facade`} aria-labelledby="lp-facade-title">
      <div className="lp-light-stage">
        {FACADES.map((f, k) => (
          <Picture key={f.id} name={`fassade-${f.id}`} className={`lp-light-shot${k === i ? ' is-on' : ''}`} alt={k === i ? `Der Bungalow als gebautes Haus (${f.label}) — Außenansicht aus OmegaAtelier` : ''} />
        ))}
        <div className="lp-light-veil" aria-hidden="true" />
      </div>
      <div className="lp-wrap lp-light-copy">
        <p className="lp-eyebrow lp-eyebrow--light"><i aria-hidden="true" />Fassade, wie gebaut</p>
        <h2 id="lp-facade-title">Von außen —<br /><em>wie im echten Leben.</em></h2>
        <p className="lp-lead lp-lead--light">Aus denselben Außenwänden entsteht das Haus: Fenster und Haustür sitzen dort, wo Sie sie geplant haben — mit Sockel, Dach, Rinne und Garten. Putz oder Klinker, Flach- oder Satteldach: ein Klick.</p>
        <div className="lp-light-dial" role="radiogroup" aria-label="Fassade">
          {FACADES.map((f, k) => (
            <button key={f.id} type="button" role="radio" aria-checked={k === i} onClick={() => setI(k)} className={k === i ? 'is-on' : ''}>
              <span>{f.note}</span>{f.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}

/**
 * Hero mit echtem Film aus dem Atelier: Kamerafahrt um das Puppenhaus, Licht
 * wechselt von Tag zu Abend und zurück (`_claude/tools/film-wk.cjs`, ffmpeg).
 * Das Standbild ist das LCP-Element; der Film lädt erst nach `load`, läuft nur
 * im Sichtbereich, ist anhaltbar (WCAG 2.2.2) und fehlt bei „Bewegung reduzieren".
 */
const FILM = '/marketing/hero/film'
function HeroFilm() {
  const reduced = useReducedMotion()
  const video = useRef<HTMLVideoElement>(null)
  const [src, setSrc] = useState<{ webm: string; mp4: string } | null>(null)
  const [playing, setPlaying] = useState(false)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (reduced) return
    const go = () => {
      const w = window.matchMedia('(max-width: 900px)').matches ? 960 : 1600
      setSrc({ webm: `${FILM}-${w}.webm`, mp4: `${FILM}-${w}.mp4` })
    }
    if (document.readyState === 'complete') { const t = window.setTimeout(go, 250); return () => window.clearTimeout(t) }
    window.addEventListener('load', go, { once: true })
    return () => window.removeEventListener('load', go)
  }, [reduced])
  useEffect(() => {
    const el = video.current
    if (!el || !src) return
    el.load()
    el.play().catch(() => {})
  }, [src])
  useEffect(() => {
    const el = video.current
    if (!el || !src || !('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !paused) el.play().catch(() => {}); else el.pause() }, { threshold: 0.15 })
    io.observe(el)
    return () => io.disconnect()
  }, [src, paused])
  const toggle = () => {
    const el = video.current
    if (!el) return
    if (el.paused) { setPaused(false); el.play().catch(() => {}) } else { setPaused(true); el.pause() }
  }
  return (
    <section className="lp-film" aria-labelledby="lp-title">
      <picture className="lp-film-poster">
        <source type="image/webp" srcSet={`${FILM}-poster-960.webp 960w, ${FILM}-poster-1600.webp 1600w`} sizes="100vw" />
        <img src={`${FILM}-poster-1600.jpg`} alt="Bungalow als 3D-Puppenhaus in OmegaAtelier" width={1600} height={900} decoding="async" {...{ fetchpriority: 'high' }} />
      </picture>
      {!reduced && (
        <video ref={video} className={`lp-film-video${playing ? ' is-on' : ''}`} muted loop playsInline preload="none" aria-hidden="true" onPlaying={() => setPlaying(true)}>
          {src && <><source src={src.webm} type="video/webm" /><source src={src.mp4} type="video/mp4" /></>}
        </video>
      )}
      <div className="lp-film-veil" aria-hidden="true" />
      <div className="lp-wrap lp-film-copy">
        <p className="lp-eyebrow lp-eyebrow--light"><i aria-hidden="true" />3D-Hausplanung im Browser</p>
        <h1 id="lp-title">Häuser zeigen,<br /><em>bevor sie stehen.</em></h1>
        <p className="lp-lead">OmegaAtelier macht aus einem Grundriss ein begehbares 3D-Haus — mit Möbeln, Fassade, Nachbarschaft und Licht zu jeder Tageszeit.<span className="lp-hide-sm"> Für Bauherren, die sicher entscheiden wollen. Für Unternehmen, die überzeugend verkaufen wollen.</span></p>
        <div className="lp-cta">
          <Link className="lp-btn lp-btn--light" to="/konfigurator">Kostenlos starten <ArrowRight size={16} aria-hidden="true" /></Link>
          <a className="lp-btn lp-btn--glass" href="#unternehmen">Für Unternehmen</a>
        </div>
        <ul className="lp-micro" aria-label="Auf einen Blick"><li><Check size={14} aria-hidden="true" />Einstieg kostenlos</li><li><Check size={14} aria-hidden="true" />Keine Installation</li><li><Check size={14} aria-hidden="true" />Echte 3D-Ansicht</li></ul>
      </div>
      <ul className="lp-film-chips" aria-hidden="true">
        <li style={{ ['--d' as string]: '0s' } as CSSProperties}><i />Live-3D aus dem Grundriss</li>
        <li style={{ ['--d' as string]: '1.4s' } as CSSProperties}>Tageszeit <b>15:00 → 19:00</b></li>
        <li style={{ ['--d' as string]: '2.8s' } as CSSProperties}>Ansicht <b>Puppenhaus</b></li>
      </ul>
      <p className="lp-film-caption">Echte Aufnahme aus OmegaAtelier<span className="lp-hide-sm"> · Vorlage Bungalow 142 m²</span></p>
      {!reduced && (
        <button type="button" className="lp-film-toggle" onClick={toggle} aria-label={paused ? 'Film abspielen' : 'Film anhalten'}>
          {paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
        </button>
      )}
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
  // Sprungmarke (#unternehmen) auch bei Navigation innerhalb der App anfahren.
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if (id) window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 60)
  }, [])
  const paid = PLANS.filter((p) => p.price > 0)
  return (
    <MarketingLayout title="3D-Hausplanung im Browser — Häuser zeigen, bevor sie stehen" invitation={
      <div className="oa-footer-invitation">
        <div><p className="oa-kicker">Ihr nächstes Projekt</p><h2>Vom Plan<br /><em>zum Raum.</em></h2></div>
        <Link to="/konfigurator" className="oa-button oa-button--light">Kostenlos starten <span aria-hidden="true">↗</span></Link>
      </div>
    }>
      <div className="lp" ref={root}>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />

        {/* ── Hero: echter Film aus dem Atelier ── */}
        <HeroFilm />

        <ul className="lp-facts lp-wrap lp-rv" aria-label="Funktionen im Überblick">
          {FACTS.map((f) => <li key={f.k}><b>{f.k}</b><span>{f.v}</span></li>)}
        </ul>

        {/* ── Vorführung: Grundriss im Bild, Tageszeit, Smart Home, Rundgang (Runde 7) ── */}
        <PlanShowcase />

        <section className="lp-shortcuts" aria-labelledby="lp-shortcuts-title"><div className="lp-wrap lp-shortcuts-grid">
          <div className="lp-shortcuts-copy"><p className="lp-eyebrow lp-eyebrow--light"><i aria-hidden="true"/>Apple Kurzbefehle</p><h2 id="lp-shortcuts-title">Ihr Zuhause.<br/><em>Auf ein Wort.</em></h2><p>Vom ersten Entwurf in den Alltag. Öffnen Sie Ihr Atelier mit Siri, legen Sie Ihre Projekte auf die Aktionstaste und rufen Sie eigene Szenen auf.</p><Link className="lp-btn lp-btn--light" to="/app/kurzbefehle">Kurzbefehle entdecken <ArrowRight size={16} aria-hidden="true"/></Link><span className="lp-shortcuts-note">Signierte Downloads und eine geführte Einrichtung für Ihr iPhone.</span></div>
          <ShortcutArt/>
        </div></section>

        {/* ── Nutzen ── */}
        <section className="lp-section lp-wrap" aria-labelledby="lp-value">
          <div className="lp-head lp-rv">
            <p className="lp-eyebrow"><i aria-hidden="true" />Warum OmegaAtelier</p>
            <h2 id="lp-value">Pläne versteht kaum jemand.<br /><em>Räume versteht jeder.</em></h2>
          </div>
          <div className="lp-values">
            <article className="lp-rv"><span>01</span><h3>Sicherer entscheiden</h3><p>Wie groß wirkt das Wohnzimmer wirklich? Passt der Esstisch? Wo steht abends die Sonne? Fragen, die ein Plan offen lässt, beantwortet das begehbare Modell.</p></article>
            <article className="lp-rv"><span>02</span><h3>Überzeugender verkaufen</h3><p>Interessenten sehen das Haus, bevor es steht — mit Einrichtung, Fassade und Umgebung. Das schafft Vertrauen im Gespräch.</p></article>
            <article className="lp-rv"><span>03</span><h3>Weniger Missverständnisse</h3><p>Alle sehen dasselbe Bild: Maße, Möbel, Materialien und Licht. Änderungen am Grundriss stehen sofort auch in 3D.</p></article>
          </div>
        </section>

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

        {/* ── Zielgruppen ── */}
        <section className="lp-section lp-wrap" aria-labelledby="lp-who">
          <div className="lp-head lp-rv">
            <p className="lp-eyebrow"><i aria-hidden="true" />Für wen</p>
            <h2 id="lp-who">Ein Werkzeug,<br /><em>viele Gespräche.</em></h2>
          </div>
          <div className="lp-segments">
            {SEGMENTS.map((s) => <article key={s.who} className="lp-rv"><div className="lp-seg-icon" aria-hidden="true">{s.icon}</div><h3>{s.who}</h3><p>{s.text}</p></article>)}
          </div>
        </section>

        {/* ── Für Unternehmen ── */}
        <section className="lp-biz" id="unternehmen" aria-labelledby="lp-biz-title">
          <div className="lp-wrap lp-biz-grid">
            <div className="lp-rv">
              <p className="lp-eyebrow lp-eyebrow--light"><i aria-hidden="true" />Für Unternehmen</p>
              <h2 id="lp-biz-title">Ihr Hausmodell als begehbares Erlebnis — <em>in Ihrer Marke.</em></h2>
              <p className="lp-lead lp-lead--light">Für Fertighausanbieter, Bauträger und Makler richten wir OmegaAtelier auf Ihr Angebot ein: für die Website, das Beratungsgespräch und den Messestand.</p>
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
