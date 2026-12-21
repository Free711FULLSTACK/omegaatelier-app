import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check } from 'lucide-react'
import { MarketingLayout } from '@/components/marketing/Marketing'
import { TEMPLATES } from '@/data/templates'
import { PLANS } from '@/lib/entitlements'
import { RoomHero } from './landing/RoomHero'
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

const STEPS: { title: string; text: string }[] = [
  { title: 'Grundriss zeichnen', text: 'Gib deine Maße ein, zeichne Wände oder starte mit einer Vorlage.' },
  { title: 'Einrichten und gestalten', text: 'Platziere Möbel im Raum und probiere verschiedene Böden und Wandfarben aus.' },
  { title: 'Erleben und zeigen', text: 'Geh in 3D durch deinen Entwurf und speichere deine Lieblingsansicht als Bild.' },
]

const FAQ: { q: string; a: string }[] = [
  { q: 'Muss ich etwas installieren?', a: 'Nein. Omega Atelier läuft direkt im Browser. Du kannst es auch als App auf deinem Gerät ablegen.' },
  { q: 'Wie öffne ich meinen Grundriss in 3D?', a: 'Zeichne Wände oder wähle eine Vorlage. Wechsle dann in die 3D-Ansicht, um dein Modell von oben oder auf Augenhöhe zu erkunden.' },
  { q: 'Was kostet OmegaAtelier?', a: `Der Einstieg ist kostenlos. ${PLANS.filter((p) => p.price > 0).map((p) => `${p.name} kostet ${p.price} €`).join(', ')} im Monat. Lösungen für Unternehmen bieten wir auf Anfrage an.` },
  { q: 'Gibt es eine Version für Unternehmen?', a: 'Ja. Wir richten eigene Hausmodelle, Fassaden und Materialien für dein Unternehmen ein und passen die Oberfläche an eure Marke an.' },
  { q: 'Wo werden meine Entwürfe gespeichert?', a: 'Als Gast speicherst du deine Pläne in diesem Browser. Exportiere wichtige Entwürfe, bevor du die Browserdaten löschst.' },
]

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
              onChange={(e) => {setRevealing(false);setSplit(Number(e.target.value))}}
              aria-label="Vergleich Grundriss und 3D-Ansicht"
              aria-valuetext={`${split} % Grundriss`}
            />
          </>
        )}
      </div>
      <figcaption><span>Bungalow · 142 m²</span>
        {compare&&<div className="lp-views" role="group" aria-label="Ansicht vergleichen">
          {['Plan','Vergleich','3D'].map((name,i)=><button key={name} aria-pressed={split===100-50*i}
            onClick={()=>{setRevealing(!reduced);setSplit(100-50*i)}}>{name}</button>)}
        </div>}
      </figcaption>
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
        <div><p className="oa-kicker">Dein nächstes Projekt</p><h2>Vom Plan<br /><em>zum Raum.</em></h2></div>
        <Link to="/start" className="oa-button oa-button--light">Kostenlos starten <span aria-hidden="true">↗</span></Link>
      </div>
    }>
      <div className="lp" ref={root}>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />

        <RoomHero />

        {/* ── Vorführung: Grundriss im Bild, Tageszeit, Smart Home, Rundgang (Runde 7) ── */}
        <PlanShowcase />

        {/* ── Ablauf: Grundriss zeichnet sich → 3D-Puppenhaus (startet im Sichtbereich) ── */}
        <section className="lp-section lp-section--tint" aria-labelledby="lp-steps">
          <div className="lp-wrap lp-how">
            <div className="lp-rv">
              <p className="lp-eyebrow"><i aria-hidden="true" />So funktioniert es</p>
              <h2 id="lp-steps">Vom Grundriss<br /><em>zur Einrichtung.</em></h2>
              <ol className="lp-how-steps">
                {STEPS.map((s, k) => (
                  <li key={s.title}><div className="lp-step-icon" aria-hidden="true">0{k+1}</div><div><h3>{s.title}</h3><p>{s.text}</p></div></li>
                ))}
              </ol>
            </div>
            <ComparePlate />
          </div>
        </section>

        <AtelierHero />

        <section className="lp-shortcuts" aria-labelledby="lp-shortcuts-title"><div className="lp-wrap lp-shortcuts-grid">
          <div className="lp-shortcuts-copy lp-rv"><p className="lp-eyebrow lp-eyebrow--light"><i aria-hidden="true"/>Apple Kurzbefehle</p><h2 id="lp-shortcuts-title">Dein Zuhause.<br/><em>Auf ein Wort.</em></h2><p>Öffne dein Atelier mit Siri oder lege deine Projekte auf die Aktionstaste deines iPhones.</p><Link className="lp-btn lp-btn--light" to="/app/kurzbefehle">Kurzbefehle entdecken <ArrowRight size={16} aria-hidden="true"/></Link><span className="lp-shortcuts-note">Mit Anleitung und signierten Kurzbefehlen für dein iPhone.</span></div>
          <ShortcutArt/>
        </div></section>

        {/* ── Für Unternehmen ── */}
        <section className="lp-biz" id="unternehmen" aria-labelledby="lp-biz-title">
          <div className="lp-wrap lp-biz-grid">
            <div className="lp-rv">
              <p className="lp-eyebrow lp-eyebrow--light"><i aria-hidden="true" />Für Unternehmen</p>
              <h2 id="lp-biz-title">Dein Hausmodell <em>im Kundengespräch.</em></h2>
              <p className="lp-lead lp-lead--light">Zeig im Gespräch, wie ein anderer Boden wirkt oder wo abends die Sonne steht. Wir richten das Atelier für dein Unternehmen ein.</p>
              <ul className="lp-biz-list">
                <li><Check size={16} aria-hidden="true" />Deine Hausmodelle und Grundrisse, fertig eingerichtet</li>
                <li><Check size={16} aria-hidden="true" />Fassaden, Dächer und Materialien aus deinem Sortiment</li>
                <li><Check size={16} aria-hidden="true" />Dein Logo und deine Markenfarben</li>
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
            <h2 id="lp-prices">Kostenlos <em>loslegen.</em></h2>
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
              <ul><li><Check size={14} aria-hidden="true" />Mit deinem Sortiment</li><li><Check size={14} aria-hidden="true" />In deinen Markenfarben</li><li><Check size={14} aria-hidden="true" />Für Website, Beratung und Messe</li></ul>
              <Link className="lp-textlink" to="/kontakt?thema=unternehmen">Demo anfragen →</Link>
            </article>
          </div>
          <p className="lp-small">{paid.length ? 'Alle Leistungen vergleichen' : ''} <Link className="lp-textlink" to="/preise">Zur Preisübersicht →</Link></p>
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
