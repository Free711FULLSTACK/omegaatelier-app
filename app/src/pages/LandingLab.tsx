/**
 * Landing-Labor (EPIC L, Runde L1 — Claude, 22.11.2026).
 *
 * Drei Richtungen für die neue Startseite nebeneinander, damit Nico eine
 * wählt; die gewählte wird in L2 zur echten Startseite. Nur im Dev-Server
 * erreichbar (`/lab/landing`, Route in App.tsx). Alle Bilder sind echte
 * Aufnahmen aus OmegaAtelier (Umgebung „Modell", eigene Assets — anders als
 * die Stadtmodelle lizenzrechtlich unbedenklich), aufgenommen mit
 * `_claude/tools/shots-wk.cjs`, farbkorrigiert, WebP + JPEG.
 *
 * Bewegung ist leise und fällt bei „Bewegung reduzieren" komplett weg.
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { TEMPLATES } from '@/data/templates'
import '@/styles/landing-lab.css'

type Dir = 'a' | 'b' | 'c'
type Light = 'morgen' | 'tag' | 'abend' | 'nacht'

const LIGHTS: { id: Light; label: string; time: string }[] = [
  { id: 'morgen', label: 'Morgen', time: '08:00' },
  { id: 'tag', label: 'Tag', time: '15:00' },
  { id: 'abend', label: 'Abend', time: '19:00' },
  { id: 'nacht', label: 'Nacht', time: '23:00' },
]

const DIRS: { id: Dir; name: string; line: string; pro: string; con: string }[] = [
  {
    id: 'a', name: 'A · Abendlicht', line: 'Dunkel, filmisch, ein einziges großes Bild.',
    pro: 'Sofort hochwertig; das Produktbild trägt die Seite; stärkster erster Eindruck.',
    con: 'Bruch zur hellen Papierwelt der übrigen Seiten; braucht sehr gute Renderings.',
  },
  {
    id: 'b', name: 'B · Linie & Licht', line: 'Hell, redaktionell — aus dem Grundriss wird ein Raum.',
    pro: 'Führt die bestehende Marke (Papier, Serif, Bronze) weiter; erklärt das Produkt in 3 Sekunden.',
    con: 'Leiser; wirkt erst mit der Zeichnungsanimation, nicht im Standbild.',
  },
  {
    id: 'c', name: 'C · Tageszeit', line: 'Zum Anfassen: dasselbe Haus von Morgen bis Nacht.',
    pro: 'Zeigt das Alleinstellungsmerkmal (echtes Licht) interaktiv, ohne 3D zu laden.',
    con: 'Vier Bilder statt einem (≈ 600 KB); ohne Interaktion weniger dramatisch als A.',
  },
]

const img = (name: string, w: 1280 | 1920 = 1920) => `/marketing/lab/${name}-${w}`

function Picture({ name, alt, eager = false, className }: { name: string; alt: string; eager?: boolean; className?: string }) {
  return (
    <picture className={className}>
      <source type="image/webp" srcSet={`${img(name, 1280)}.webp 1280w, ${img(name)}.webp 1920w`} sizes="100vw" />
      <img
        src={`${img(name)}.jpg`} alt={alt} width={1920} height={1080}
        loading={eager ? 'eager' : 'lazy'} decoding="async"
        {...(eager ? { fetchpriority: 'high' } : {})}
      />
    </picture>
  )
}

/** Echter Grundriss der Vorlage „Einfamilienhaus" als Linienzeichnung (cm-Koordinaten). */
function usePlanDrawing() {
  return useMemo(() => {
    const plan = TEMPLATES.find((t) => t.id === 'house-family')?.build()
    const floor = plan?.floors.find((f) => f.id === plan.activeFloorId) ?? plan?.floors[0]
    if (!floor) return null
    const walls = floor.walls
    const xs = walls.flatMap((w) => [w.a.x, w.b.x]), ys = walls.flatMap((w) => [w.a.y, w.b.y])
    const pad = 60
    const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad
    const w = Math.max(...xs) - x0 + pad, h = Math.max(...ys) - y0 + pad
    // Außenwände zuerst, dann innen — so „wächst" die Zeichnung von außen nach innen.
    const sorted = [...walls].sort((p, q) => q.thickness - p.thickness)
    const rooms = floor.rooms
      .filter((r) => r.zoneType !== 'outdoor' && r.polygon.length > 2)
      .map((r) => {
        const cx = r.polygon.reduce((s, p) => s + p.x, 0) / r.polygon.length
        const cy = r.polygon.reduce((s, p) => s + p.y, 0) / r.polygon.length
        return { id: r.id, name: r.name, cx, cy }
      })
    return { viewBox: `${x0} ${y0} ${w} ${h}`, walls: sorted, rooms }
  }, [])
}

function PlanDrawing({ className, style }: { className?: string; style?: CSSProperties }) {
  const d = usePlanDrawing()
  if (!d) return null
  return (
    <svg className={className} style={style} viewBox={d.viewBox} role="img" aria-label="Grundriss der Vorlage Einfamilienhaus" preserveAspectRatio="xMidYMid meet">
      {d.walls.map((w, i) => (
        <line
          key={w.id} x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y} pathLength={1}
          className={`ll-wall ll-wall--${w.subtype ?? 'wall'}`}
          style={{ strokeWidth: w.subtype === 'window' ? 4 : w.subtype === 'door' ? 2 : Math.max(8, w.thickness * 0.9), ['--i' as string]: i } as CSSProperties}
        />
      ))}
      {d.rooms.map((r, i) => (
        <text key={r.id} x={r.cx} y={r.cy} className="ll-room" style={{ ['--i' as string]: i } as CSSProperties}>{r.name}</text>
      ))}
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

/* ── A · Abendlicht ─────────────────────────────────────────────────────── */
function HeroAbendlicht() {
  return (
    <section className="ll-a" aria-labelledby="ll-a-title">
      <Picture name="puppenhaus-abend" className="ll-a-media" eager alt="Aufgeschnittenes Einfamilienhaus im Abendlicht, Ansicht Puppenhaus in OmegaAtelier" />
      <div className="ll-a-veil" aria-hidden="true" />
      <div className="ll-a-sweep" aria-hidden="true" />
      <div className="ll-a-copy">
        <p className="ll-overline"><i aria-hidden="true" />OmegaAtelier · Architektur im Browser</p>
        <h1 id="ll-a-title">Ihr Zuhause.<br /><em>Bevor es gebaut ist.</em></h1>
        <p className="ll-lead">Grundriss zeichnen, Räume einrichten und im echten Licht durchs Haus gehen — direkt im Browser, ohne Installation.</p>
        <div className="ll-cta">
          <Link className="ll-btn ll-btn--light" to="/konfigurator">Entwurf beginnen <span aria-hidden="true">→</span></Link>
          <Link className="ll-link ll-link--light" to="/beispiele">Beispiele ansehen</Link>
        </div>
      </div>
      <ul className="ll-a-facts" aria-label="Auf einen Blick">
        <li><b>2D → 3D</b><span>sofort, ohne Export</span></li>
        <li><b>1 : 1</b><span>begehbar in Augenhöhe</span></li>
        <li><b>Morgen bis Nacht</b><span>Tageslicht und Kunstlicht</span></li>
      </ul>
    </section>
  )
}

/* ── B · Linie & Licht ──────────────────────────────────────────────────── */
function HeroLinie() {
  return (
    <section className="ll-b" aria-labelledby="ll-b-title">
      <div className="ll-b-copy">
        <p className="ll-overline ll-overline--dark"><i aria-hidden="true" />Vom Grundriss zum Raum</p>
        <h1 id="ll-b-title">Aus einer Linie<br />wird ein <em>Zuhause.</em></h1>
        <p className="ll-lead ll-lead--dark">Zeichnen Sie Wände wie auf Papier. OmegaAtelier baut daraus sofort ein begehbares Haus — mit Möbeln, Material und Licht.</p>
        <div className="ll-cta">
          <Link className="ll-btn" to="/konfigurator">Mit einem Grundriss beginnen <span aria-hidden="true">→</span></Link>
          <Link className="ll-link" to="/funktionen">So funktioniert es</Link>
        </div>
      </div>
      <figure className="ll-b-plate">
        <div className="ll-b-frame">
          <Picture name="puppenhaus-tag" className="ll-b-render" eager alt="Dasselbe Haus als 3D-Puppenhaus bei Tageslicht" />
          <PlanDrawing className="ll-b-plan" />
        </div>
        <figcaption><span>Grundriss · Einfamilienhaus</span><span>→ Puppenhaus · 15:00</span></figcaption>
      </figure>
    </section>
  )
}

/* ── C · Tageszeit ──────────────────────────────────────────────────────── */
function HeroTageszeit() {
  const reduced = useReducedMotion()
  const [i, setI] = useState(2)
  const [auto, setAuto] = useState(true)
  useEffect(() => {
    if (!auto || reduced) return
    const t = window.setInterval(() => setI((v) => (v + 1) % LIGHTS.length), 4200)
    return () => window.clearInterval(t)
  }, [auto, reduced])
  const pick = (k: number) => { setAuto(false); setI(k) }
  return (
    <section className={`ll-c ll-c--${LIGHTS[i].id}`} aria-labelledby="ll-c-title">
      <div className="ll-c-stage">
        {LIGHTS.map((l, k) => (
          <Picture key={l.id} name={`puppenhaus-${l.id}`} eager={k === 2} className={`ll-c-shot${k === i ? ' is-on' : ''}`} alt={k === i ? `Dasselbe Haus am ${l.label === 'Nacht' ? 'Abend spät' : l.label} — Licht in OmegaAtelier` : ''} />
        ))}
        <div className="ll-c-veil" aria-hidden="true" />
      </div>
      <div className="ll-c-copy">
        <p className="ll-overline"><i aria-hidden="true" />Licht, wie es wirklich fällt</p>
        <h1 id="ll-c-title">Wie wohnt es sich<br />um <em>{LIGHTS[i].time}</em>?</h1>
        <p className="ll-lead">Sonne, Schatten und Lampen folgen der Uhrzeit — prüfen Sie Ihren Entwurf zu jeder Stunde, bevor die erste Wand steht.</p>
        <div className="ll-cta">
          <Link className="ll-btn ll-btn--light" to="/konfigurator">Eigenes Haus ausprobieren <span aria-hidden="true">→</span></Link>
        </div>
      </div>
      <div className="ll-c-dial" role="radiogroup" aria-label="Tageszeit">
        {LIGHTS.map((l, k) => (
          <button key={l.id} type="button" role="radio" aria-checked={k === i} onClick={() => pick(k)} className={k === i ? 'is-on' : ''}>
            <span>{l.time}</span>{l.label}
            {k === i && auto && !reduced && <i className="ll-c-progress" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </section>
  )
}

export default function LandingLab() {
  const [dir, setDir] = useState<Dir>(() => (new URLSearchParams(window.location.search).get('d') as Dir) || 'a')
  useEffect(() => {
    const u = new URL(window.location.href)
    u.searchParams.set('d', dir)
    window.history.replaceState(null, '', u)
  }, [dir])
  const meta = DIRS.find((d) => d.id === dir)!
  return (
    <div className="ll-root">
      <header className="ll-bar">
        <strong>Landing-Labor <span>EPIC L · Runde L1</span></strong>
        <nav aria-label="Richtungen">
          {DIRS.map((d) => (
            <button key={d.id} type="button" aria-pressed={dir === d.id} onClick={() => setDir(d.id)}>{d.name}</button>
          ))}
        </nav>
      </header>
      <main key={dir}>
        {dir === 'a' && <HeroAbendlicht />}
        {dir === 'b' && <HeroLinie />}
        {dir === 'c' && <HeroTageszeit />}
      </main>
      <aside className="ll-notes" aria-label="Einordnung">
        <div><h2>{meta.name}</h2><p>{meta.line}</p></div>
        <dl>
          <div><dt>Stärke</dt><dd>{meta.pro}</dd></div>
          <div><dt>Preis</dt><dd>{meta.con}</dd></div>
          <div><dt>Gemeinsam</dt><dd>Echte Produktbilder statt Stock · Bewegung nur leise, aus bei „Bewegung reduzieren" · Ziel L4: LCP &lt; 2,5 s, Lighthouse ≥ 90, Kontrast AA.</dd></div>
        </dl>
      </aside>
    </div>
  )
}
