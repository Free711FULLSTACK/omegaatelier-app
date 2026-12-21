import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { PLANS, storeTier } from '@/lib/entitlements'
import { AtelierBrand } from '@/ui/AtelierBrand'
import { ArrowUpRight } from 'lucide-react'
import { AccountLink } from '@/components/auth/AccountLink'
import '@/styles/marketing.css'
import '@/styles/signature.css'

const asset = (name: string) => `${import.meta.env.BASE_URL}marketing/${name}.png`
const navigation = [['/funktionen', 'Funktionen'], ['/beispiele', 'Beispiele'], ['/ressourcen', 'Ressourcen'], ['/preise', 'Preise'], ['/ueber-uns', 'Über uns'], ['/kontakt', 'Kontakt']]

export function Brand({ monogram = false }: { monogram?: boolean }) {
  return <Link className="oa-brand" to="/" aria-label="Omega Atelier – Startseite">{monogram ? <span className="oa-brand-monogram" aria-hidden="true">Ω</span> : <span className="oa-logo-art"><img src="/atelier/logo.webp" alt="" width="1254" height="1254" /></span>}<span>OMEGA<small>ATELIER</small></span></Link>
}

export function MarketingLayout({ children, title, invitation }: { children: ReactNode; title?: string; /** ersetzt die Einladung oben im Footer (Startseite: Sie-Form) */ invitation?: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const location = useLocation()
  const landing = location.pathname === '/'
  const navId = useId()
  const menuButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (menuOpen) document.getElementById(navId)?.querySelector<HTMLAnchorElement>('a')?.focus()
  }, [menuOpen, navId])
  useEffect(() => {
    setMenuOpen(false)
    const oldTitle = document.title
    document.title = title ? (/Omega Atelier/i.test(title) ? title : `${title} | Omega Atelier`) : 'Omega Atelier'
    document.body.classList.add('oa-marketing-body')
    document.documentElement.classList.add('oa-marketing-html')
    const frame = window.requestAnimationFrame(() => {
      let anchor = location.hash.slice(1)
      try { anchor = decodeURIComponent(anchor) } catch { /* use the literal fragment */ }
      const target = document.getElementById(anchor)
      if (target) target.scrollIntoView({ behavior: 'instant' as ScrollBehavior })
      else window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
    })
    return () => { window.cancelAnimationFrame(frame); document.body.classList.remove('oa-marketing-body'); document.documentElement.classList.remove('oa-marketing-html'); document.title = oldTitle }
  }, [location.pathname, location.hash, title])
  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape' && menuOpen) { setMenuOpen(false); menuButton.current?.focus() } }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [menuOpen])
  return <div className={`oa-site${location.pathname === '/' ? ' oa-site--signature' : ''}`}>
    <a className="oa-skip" href="#main-content">Zum Inhalt springen</a>
    <header className="oa-header"><div className="oa-wrap oa-header-inner">{landing ? <AtelierBrand/> : <Brand monogram />}
      <nav id={navId} className={`oa-navigation ${menuOpen ? 'is-open' : ''}`} aria-label="Hauptnavigation">{navigation.filter(([path])=>!landing || !['/ressourcen','/ueber-uns'].includes(path)).map(([path, label]) => <NavLink key={path} to={path} onClick={() => setMenuOpen(false)}>{label}</NavLink>)}
        {landing && <a href="#unternehmen" onClick={()=>setMenuOpen(false)}>Für Unternehmen</a>}
        {landing && <Link className="rh-menu-app" to="/app">Atelier öffnen ↗</Link>}
      </nav>
      <AccountLink header />
      {landing && <Link className="rh-open" to="/app">Atelier öffnen <ArrowUpRight size={16} aria-hidden/></Link>}
      <button ref={menuButton} className="oa-menu-button" aria-expanded={menuOpen} aria-controls={navId} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? 'Schließen' : 'Menü'}<span aria-hidden="true">{menuOpen ? '−' : '+'}</span></button>
    </div></header>
    <main id="main-content" tabIndex={-1}>{children}</main>
    <footer className="oa-footer"><div className="oa-wrap">{invitation ?? <div className="oa-footer-invitation"><div><p className="oa-kicker">Deine nächste Idee</p><h2>Gib ihr einen<br /><em>Raum.</em></h2></div><Link to="/plans" className="oa-button oa-button--light">Projekt starten <span aria-hidden="true">↗</span></Link></div>}
      <div className="oa-footer-grid"><div><Brand /><p>Architektonisches Denken.<br />Neue visuelle Möglichkeiten.</p></div><nav aria-label="Footer Plattform"><span>PLATTFORM</span><Link to="/funktionen">Funktionen</Link><Link to="/app/kurzbefehle">Apple Kurzbefehle</Link><Link to="/beispiele">Beispiele</Link><Link to="/preise">Preise</Link><AccountLink /></nav><nav aria-label="Footer Atelier"><span>ATELIER</span><Link to="/ressourcen">Ressourcen</Link><Link to="/ueber-uns">Über uns</Link><Link to="/kontakt">Kontakt</Link></nav><div className="oa-footer-note"><span>GEDACHT FÜR DEN NÄCHSTEN SCHRITT.</span><p>Von einer ersten Vorstellung<br />zu einer klaren Perspektive.</p><span className="oa-footer-line" aria-hidden="true" /></div></div>
      <div className="oa-footer-bottom"><span>© {new Date().getFullYear()} Omega Atelier</span><nav aria-label="Rechtliche Informationen"><Link to="/impressum">Impressum</Link><Link to="/datenschutz">Datenschutz</Link><Link to="/agb">AGB</Link><Link to="/open-source">Open Source</Link><Link to="/kontakt">Kontakt</Link></nav></div>
    </div></footer>
  </div>
}

export function SectionHeading({ eyebrow, title, text }: { eyebrow: string; title: string; text?: string }) {
  return <div className="oa-section-heading"><div><p className="oa-kicker">{eyebrow}</p><h2>{title}</h2></div>{text && <p>{text}</p>}</div>
}

function Reveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!ref.current || !('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setVisible(true); return }
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect() } }, { threshold: .08 })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return <div ref={ref} className={`oa-reveal ${visible ? 'is-visible' : ''} ${className}`}>{children}</div>
}

const stages = [
  { name: 'Skizze', image: 'sketch', label: 'Die erste räumliche Idee', alt: 'Architekturskizze eines zweigeschossigen Atelierhauses' },
  { name: 'Grundriss', image: 'floor-plan', label: 'Räume und Wege verstehen', alt: 'Illustrierter Grundriss der Atelierhaus-Konzeptstudie' },
  { name: 'Fassade', image: 'facade', label: 'Dem Entwurf Charakter geben', alt: 'Fassadenansicht der Atelierhaus-Konzeptstudie' },
  { name: 'Schnitt', image: 'section', label: 'Zusammenhänge sichtbar machen', alt: 'Schematische Schnittzeichnung der Atelierhaus-Konzeptstudie' },
  { name: 'Render', image: 'render', label: 'Eine Vorstellung wird ein Bild', alt: 'KI-Konzeptbild eines modernen Atelierhauses mit warmem Innenlicht' },
]

function LineDrawing() {
  return <svg className="oa-line-drawing" viewBox="0 0 600 380" aria-hidden="true" fill="none"><g stroke="currentColor" strokeWidth="1"><path className="oa-draw" d="M60 287L235 192L526 228L343 336Z M60 287V166L235 72L526 112V228 M235 72V192 M343 336V208L526 112 M60 166L343 208 M64 239L344 282L523 183 M117 178V293 M175 186V303 M233 194V313 M289 201V325 M388 184V314 M434 159V289 M479 137V264" /><path d="M30 317L340 365L554 247 M36 134L236 29L558 81 M235 20V346 M30 210L560 289" strokeDasharray="4 6" opacity=".4" /></g></svg>
}

export function ArchitectureDemo({ large = false }: { large?: boolean }) {
  const [active, setActive] = useState(4)
  const [requested, setRequested] = useState(4)
  const [visited, setVisited] = useState([4])
  const [ready, setReady] = useState<number[]>([])
  const [playing, setPlaying] = useState(false)
  const [inView, setInView] = useState(false)
  const [pageVisible, setPageVisible] = useState(true)
  const [material, setMaterial] = useState('Naturstein')
  const [reduced, setReduced] = useState(true)
  const ref = useRef<HTMLDivElement>(null)
  const stageId = useId()
  useEffect(() => { setVisited(items => items.includes(requested) ? items : [...items, requested]) }, [requested])
  useEffect(() => { if (ready.includes(requested)) setActive(requested) }, [requested, ready])
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => { setReduced(media.matches); setPlaying(!media.matches && !large) }
    update(); media.addEventListener('change', update)
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: .12 })
    if (ref.current) observer.observe(ref.current)
    const visibility = () => setPageVisible(!document.hidden)
    document.addEventListener('visibilitychange', visibility)
    return () => { media.removeEventListener('change', update); observer.disconnect(); document.removeEventListener('visibilitychange', visibility) }
  }, [large])
  useEffect(() => {
    if (!playing || !inView || !pageVisible || reduced) return
    const timer = window.setInterval(() => setRequested(value => (value + 1) % stages.length), 6500)
    return () => window.clearInterval(timer)
  }, [playing, inView, pageVisible, reduced])
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduced || e.pointerType !== 'mouse' || !ref.current) return
    const r = e.currentTarget.getBoundingClientRect()
    ref.current.style.setProperty('--oa-move-x', `${((e.clientX - r.left) / r.width - .5) * 5}px`)
    ref.current.style.setProperty('--oa-move-y', `${((e.clientY - r.top) / r.height - .5) * 4}px`)
  }
  const reset = () => { ref.current?.style.setProperty('--oa-move-x', '0px'); ref.current?.style.setProperty('--oa-move-y', '0px') }
  return <div ref={ref} className={`oa-demo ${large ? 'oa-demo--large' : ''} ${playing && !reduced ? 'is-playing' : ''}`} onPointerMove={onMove} onPointerLeave={reset}>
    <div className="oa-demo-toolbar"><span className="oa-demo-monogram" aria-hidden="true">Ω</span><span>Atelierhaus <span className="oa-demo-toolbar-muted">/ Konzept 01</span></span><span className="oa-demo-badge">Konzeptvorschau</span></div>
    <div className="oa-demo-body">
      {large && <aside className="oa-demo-parameters"><p className="oa-demo-smalltitle">PROJEKTPARAMETER</p><span>Projekttyp</span><div className="oa-demo-value">Atelierhaus</div><span>Stilrichtung</span><div className="oa-demo-value">Zeitgenössisch</div><label htmlFor={`${stageId}-material`}>Materialnotiz</label><select id={`${stageId}-material`} value={material} onChange={e => setMaterial(e.target.value)}><option>Naturstein</option><option>Holz</option><option>Sichtbeton</option></select><p className="oa-demo-annotation">Studie für Raum, Form und Licht. Die Materialnotiz wird lokal vorgemerkt.</p><div className="oa-material-swatches" aria-hidden="true"><i /><i /><i /></div></aside>}
      <div className="oa-demo-main"><div className="oa-demo-canvas" id={stageId} aria-busy={!ready.includes(requested)} aria-label={`Konzeptansicht: ${stages[active].name}`}>
          {stages.map((stage, i) => visited.includes(i) && <img key={stage.name} className={`oa-demo-image ${active === i ? 'is-active' : ''} ${i === 4 ? 'is-render' : ''}`} src={asset(stage.image)} alt={stage.alt} aria-hidden={active !== i} onLoad={() => setReady(items => items.includes(i) ? items : [...items, i])} width={i === 4 ? 1672 : 1536} height={i === 4 ? 941 : 1024} loading={i === 4 && !large ? 'eager' : 'lazy'} decoding="async" />)}
          <div className="oa-demo-canvas-meta"><span>{String(active + 1).padStart(2, '0')} / 05</span><span>ATELIERHAUS</span></div>
          {active !== 4 && <LineDrawing />}
          {!large && <div className="oa-floating-note"><span className="oa-note-dot" /><div><span>VOM GEDANKEN ZUM KONZEPT</span><strong>{stages[active].label}</strong></div></div>}
        </div>
        <div className="oa-demo-controls"><div className="oa-demo-stages" role="group" aria-label="Architekturansicht wählen">{stages.map((stage, i) => <button key={stage.name} aria-pressed={requested === i} aria-controls={stageId} onClick={() => { setRequested(i); setPlaying(false) }}><span>{String(i + 1).padStart(2, '0')}</span>{stage.name}</button>)}</div><button className="oa-play-button" aria-label={playing ? 'Animation pausieren' : 'Animation abspielen'} aria-pressed={playing} disabled={reduced} onClick={() => setPlaying(!playing)}>{playing ? 'Ⅱ' : '▷'}</button></div>
      </div>
      {large && <aside className="oa-demo-result"><p className="oa-demo-smalltitle">ERGEBNISVORSCHAU</p><img src={asset('render')} alt="Konzeptbild des Atelierhauses" width="1672" height="941" loading="lazy" /><h3>Atelierhaus</h3><p>Klare Volumen.<br />Natürliches Licht.</p><div className="oa-demo-result-detail"><span>Materialnotiz</span><strong>{material}</strong><span>Ausarbeitung</span><strong>Konzeptstudie</strong></div><p className="oa-demo-annotation">Illustrative Vorschau — keine Live-Generierung und kein Ausführungsplan.</p></aside>}
    </div>
    {large && <div className="oa-demo-status"><span>OMEGA ATELIER / KONZEPTARBEITSPLATZ</span><span>Skizze → Plan → Visualisierung</span></div>}
  </div>
}

const process = [
  ['Skizze', 'Eine Idee bekommt Konturen.', 'Halte fest, was dein Projekt ausmacht: erste Linien, Wünsche und räumliche Beziehungen.', 'sketch'],
  ['Grundriss', 'Aus Linien werden Räume.', 'Ordne Flächen und Wege. Eine verständliche Raumaufteilung macht Entscheidungen greifbarer.', 'floor-plan'],
  ['Fassade', 'Der Entwurf zeigt Charakter.', 'Untersuche Öffnungen, Proportionen und die Wirkung der Gebäudehülle.', 'facade'],
  ['Materialkonzept', 'Oberflächen verändern die Wirkung.', 'Denke Materialien, Farben und Licht zusammen. So entsteht eine schlüssige gestalterische Richtung.', 'section'],
  ['Visualisierung', 'Das Konzept wird erlebbar.', 'Führe deine Entscheidungen zu einer klaren visuellen Vorstellung zusammen.', 'render'],
]

export function ProcessSection() {
  const [selected, setSelected] = useState(0)
  const id = useId()
  return <section className="oa-section oa-process oa-wrap" id="prozess"><Reveal><SectionHeading eyebrow="01 / DER PROZESS" title="Von Idee zu Konzept." text="Nicht alles muss am Anfang feststehen. Ein klarer nächster Schritt reicht." /><div className="oa-process-track" role="group" aria-label="Prozessschritt auswählen">{process.map(([name], i) => <button key={name} aria-pressed={selected === i} aria-controls={id} onClick={() => setSelected(i)}><span>{String(i + 1).padStart(2, '0')}</span><strong>{name}</strong><i aria-hidden="true" /></button>)}</div><div className="oa-process-detail" id={id}><div className="oa-process-visual"><img src={asset(process[selected][3])} alt={`Konzeptillustration zum Schritt ${process[selected][0]}`} width="1536" height="1024" loading="lazy" /></div><div aria-live="polite"><span className="oa-kicker">{process[selected][0]}</span><h3>{process[selected][1]}</h3><p>{process[selected][2]}</p><Link to="/funktionen" className="oa-text-link">Die Möglichkeiten entdecken <span aria-hidden="true">↗</span></Link></div></div></Reveal></section>
}

const features = [
  ['Architekturkonzepte erstellen', 'Erste Ideen im 2D-Editor aufbauen und als räumliches Konzept weiterdenken.'],
  ['Grundrisse visualisieren', 'Räume, Wege und Proportionen in der 2D- und 3D-Ansicht nachvollziehen.'],
  ['Fassadenvarianten testen', 'Im Bau-Studio Materialien, Farben und Dachformen untersuchen.'],
  ['Innenräume neu denken', 'Möblierung und Raumwirkung im Zusammenhang betrachten.'],
  ['Stilrichtungen vergleichen', 'Gestalterische Richtungen anhand von Formen und Materialien abwägen.'],
  ['Präsentationsfähige Visuals erzeugen', 'Ansichten als PNG oder PDF exportieren und Ideen verständlich präsentieren.'],
  ['Projektideen strukturieren', 'Entwürfe als Projekte organisieren und schrittweise weiterentwickeln.'],
]

export function FeaturesSection() {
  return <section className="oa-section oa-features" id="funktionen"><div className="oa-wrap"><Reveal><SectionHeading eyebrow="02 / DIE MÖGLICHKEITEN" title="Mehr Perspektiven. Klarere Entscheidungen." text="Werkzeuge, die deiner Idee Form geben — vom ersten Raum bis zur gestalterischen Variante." /><div className="oa-feature-grid">{features.map(([title, text], i) => <article className={`oa-feature ${i === 0 ? 'oa-feature--lead' : ''}`} key={title}><span className="oa-feature-number">0{i + 1} /</span>{i === 0 && <LineDrawing />}<div><h3>{title}</h3><p>{text}</p></div></article>)}</div><div className="oa-section-tail"><span>Der Funktionsumfang richtet sich nach dem gewählten Paket.</span><Link className="oa-text-link" to="/preise">Pakete vergleichen ↗</Link></div></Reveal></div></section>
}

export function CompareSection() {
  const [split, setSplit] = useState(50)
  const id = useId()
  return <section className="oa-section oa-wrap" id="vergleich"><Reveal><SectionHeading eyebrow="03 / DER PERSPEKTIVWECHSEL" title="Weniger vorstellen. Mehr sehen." text="Eine gemeinsame visuelle Grundlage macht die nächste Entscheidung leichter." /><div className="oa-compare"><div className="oa-compare-image" style={{ '--oa-split': `${split}%` } as CSSProperties}><img src={asset('render')} alt="Visualisiertes Konzept des Atelierhauses" width="1672" height="941" loading="lazy" /><div className="oa-compare-before"><img src={asset('sketch')} alt="Ausgangsskizze der Atelierhaus-Konzeptstudie" width="1536" height="1024" loading="lazy" /></div><span className="oa-compare-label oa-compare-label--left">SKIZZE</span><span className="oa-compare-label oa-compare-label--right">KONZEPTBILD</span><span className="oa-compare-divider" aria-hidden="true"><b>↔</b></span></div><label className="oa-compare-control" htmlFor={id}><span>Skizze und Konzeptbild vergleichen</span><input id={id} type="range" min="0" max="100" value={split} onChange={e => setSplit(Number(e.target.value))} aria-valuetext={`${split} Prozent Skizze sichtbar`} /><span>{split}% Skizze</span></label></div><div className="oa-compare-columns"><article><p className="oa-kicker">KLASSISCHER PROZESS</p><h3>Viele Schritte bis zum gemeinsamen Bild.</h3><ul><li>Aufwendige erste Varianten</li><li>Kosten für wiederholte Ausarbeitung</li><li>Viele Abstimmungsschleifen</li><li>Räume bleiben zunächst abstrakt</li></ul></article><article><p className="oa-kicker">MIT OMEGA ATELIER</p><h3>Eine Idee, die sich besprechen lässt.</h3><ul><li>Varianten früh erkunden</li><li>Raumwirkung klar visualisieren</li><li>Entscheidungen visuell vorbereiten</li><li>Konzepte verständlich präsentieren</li></ul></article></div><p className="oa-caption">Illustrative Konzeptstudie. Ergebnisse ersetzen keine fachliche Planung oder Prüfung.</p></Reveal></section>
}

const examples = [
  { title: 'Modernes Einfamilienhaus', category: 'NEUBAU', image: 'render', idea: 'Offenes Wohnen mit Bezug zum Garten.', style: 'Zeitgenössisch', result: 'Räumliche Konzeptvisualisierung', use: 'Frühe Entwurfsphase' },
  { title: 'Interior Redesign', category: 'INTERIOR', image: 'floor-plan', idea: 'Bestehende Räume anders nutzen.', style: 'Warm Minimalism', result: 'Raum- und Möblierungsidee', use: 'Renovierung & Einrichtung' },
  { title: 'Fassadenmodernisierung', category: 'BESTAND', image: 'facade', idea: 'Einer Gebäudehülle neuen Ausdruck geben.', style: 'Reduziert & natürlich', result: 'Gestalterische Fassadenstudie', use: 'Modernisierung' },
  { title: 'Apartment-Konzept', category: 'WOHNEN', image: 'section', idea: 'Raumzusammenhänge verständlich machen.', style: 'Urban & klar', result: 'Konzept für räumliche Beziehungen', use: 'Wohnraumplanung' },
  { title: 'Tiny House / Kompakthaus', category: 'KOMPAKT', image: 'sketch', idea: 'Weniger Fläche bewusst gestalten.', style: 'Funktional & reduziert', result: 'Studie zu Volumen und Nutzung', use: 'Kompakte Wohnkonzepte' },
  { title: 'Luxury Villa Concept', category: 'RESIDENZ', image: 'render', idea: 'Großzügige Räume mit klarer Haltung.', style: 'Zeitlose Eleganz', result: 'Visuelle Entwurfsrichtung', use: 'Hochwertige Wohnkonzepte' },
]

export function ExamplesSection() {
  return <section className="oa-section oa-examples" id="beispiele"><div className="oa-wrap"><Reveal><SectionHeading eyebrow="04 / DIE ANWENDUNGEN" title="Jede Idee beginnt anders." text="Sechs mögliche Aufgabenstellungen. Ein gemeinsamer Anspruch: Architektur verständlich machen." /><div className="oa-example-grid">{examples.map((example, i) => <article className="oa-example" key={example.title}><div className={`oa-example-image oa-example-image--${example.image}`}><img src={asset(example.image)} alt={example.image === 'render' ? 'Konzeptvisualisierung der Atelierhaus-Studie' : `Illustration aus der Atelierhaus-Studie: ${stages.find(s => s.image === example.image)?.name ?? 'Zeichnung'}`} width={example.image === 'render' ? 1672 : 1536} height={example.image === 'render' ? 941 : 1024} loading="lazy" /><span>{String(i + 1).padStart(2, '0')} / {example.category}</span></div><h3>{example.title}</h3><dl><div><dt>Ausgangsidee</dt><dd>{example.idea}</dd></div><div><dt>Stilrichtung</dt><dd>{example.style}</dd></div><div><dt>Zielbild</dt><dd>{example.result}</dd></div><div><dt>Einsatzbereich</dt><dd>{example.use}</dd></div></dl></article>)}</div><p className="oa-caption">Anwendungsszenarien, keine Kundenreferenzen. Alle gezeigten Bilder stammen aus derselben KI-Konzeptstudie „Atelierhaus“ und illustrieren den Arbeitsprozess.</p></Reveal></div></section>
}

export function WorkspaceSection() {
  return <section className="oa-section oa-workspace"><div className="oa-wrap"><Reveal><SectionHeading eyebrow="05 / DEIN ATELIER" title="Ein Ort für den nächsten Entwurf." text="Parameter, Zeichnung und Zielbild zusammen betrachten. So bleibt die gestalterische Idee im Blick." /><ArchitectureDemo large /><p className="oa-caption">Interaktive Gestaltungsvorschau. Wechsle zwischen Skizze, Grundriss, Fassade, Schnitt und Render.</p></Reveal></div></section>
}

export const resources = [
  { slug: 'skizze-zum-architekturkonzept', title: 'Wie aus einer Skizze ein Architekturkonzept entsteht', type: 'PROZESS' },
  { slug: 'stilrichtungen-moderner-hauskonzepte', title: 'Welche Stilrichtungen moderne Hauskonzepte prägen', type: 'GESTALTUNG' },
  { slug: 'grundriss-fassade-visualisierung', title: 'Grundriss, Fassade, Visualisierung: Was zuerst wichtig ist', type: 'GRUNDLAGEN' },
  { slug: 'projekt-fuer-ai-visualisierung-vorbereiten', title: 'So bereitest du dein Projekt für eine AI-Visualisierung vor', type: 'PROJEKTSTART' },
]

export function ResourcesSection() {
  return <section className="oa-section oa-wrap" id="ressourcen"><Reveal><SectionHeading eyebrow="06 / PERSPEKTIVEN" title="Gute Ideen brauchen gute Grundlagen." text="Gedanken und praktische Orientierung für deinen nächsten Entwurf." /><div className="oa-resource-list">{resources.map((resource, i) => <Link className="oa-resource" key={resource.slug} to={`/ressourcen/${resource.slug}`}><span className="oa-resource-number">0{i + 1}</span><span className="oa-resource-type">{resource.type}</span><h3>{resource.title}</h3><span aria-hidden="true">↗</span></Link>)}</div></Reveal></section>
}

export function AboutSection() {
  return <section className="oa-section oa-about" id="ueber-uns"><div className="oa-wrap"><Reveal className="oa-about-grid"><div className="oa-about-image"><img src={asset('facade')} alt="Fassadenstudie als Ausdruck architektonischer Klarheit" width="1536" height="1024" loading="lazy" /><span>FORM. LICHT. PERSPEKTIVE.</span></div><div><p className="oa-kicker">07 / ÜBER OMEGA ATELIER</p><h2>Architektonisch denken.<br /><em>Weiter sehen.</em></h2><p>Omega Atelier verbindet architektonisches Denken mit moderner Visualisierung. Wir helfen dabei, frühe Ideen schneller zu prüfen, Räume verständlicher zu machen und Entwürfe so darzustellen, dass Entscheidungen leichter fallen.</p><Link className="oa-text-link" to="/ueber-uns">Das Atelier kennenlernen ↗</Link></div></Reveal></div></section>
}

export function PricingSection() {
  return <section className="oa-section oa-wrap" id="preise"><Reveal><SectionHeading eyebrow="08 / DIE PAKETE" title="Raum für deinen Anspruch." text="Wähle den Umfang, der zu deinem Projekt passt. Klar gegliedert, ohne Umwege." /><div className="oa-pricing">{PLANS.map((plan, i) => <article className="oa-price-row" key={plan.tier}><div className="oa-price-name"><span className="oa-kicker">0{i + 1} / {plan.tier === 'free' ? 'DER EINSTIEG' : plan.tier === 'pro' ? 'MEHR PERSPEKTIVEN' : 'DAS GANZE ATELIER'}</span><h3>{plan.name}</h3><p>{plan.tagline}</p></div><div className="oa-price-amount"><strong>{plan.price} €</strong><span>/ Monat</span></div><ul>{plan.points.map(point => <li key={point}>{point.replace('✨ ', '')}</li>)}</ul><div className="oa-price-actions"><Link className={`oa-button ${i !== 1 ? 'oa-button--outline' : ''}`} to={plan.tier === 'free' ? '/plans' : `/kontakt?paket=${plan.tier}`}>{plan.tier === 'free' ? 'Projekt starten' : plan.tier === 'pro' ? 'Passendes Paket wählen' : 'Anfrage senden'} <span aria-hidden="true">↗</span></Link>{plan.tier !== 'free' && <Link className="oa-text-link" to="/plans" onClick={() => storeTier(plan.tier)}>{plan.name} lokal nutzen ↗</Link>}</div></article>)}</div><p className="oa-caption">Die lokale Paketwahl nutzt den vorhandenen Browser-Modus und schließt kein kostenpflichtiges Abonnement ab. Pro und Max können außerdem angefragt werden. Cloud-Funktionen benötigen eine eingerichtete Cloud-Anbindung.</p></Reveal></section>
}

export function TrustSection() {
  return <section className="oa-trust oa-wrap"><Reveal className="oa-trust-grid"><article><span>01 /</span><h3>Datenschutz im Blick.</h3><p>Wie mit Daten umgegangen wird, steht transparent in unserer Datenschutzerklärung.</p><Link to="/datenschutz" className="oa-text-link">Datenschutz lesen ↗</Link></article><article><span>02 /</span><h3>Ein klarer Prozess.</h3><p>Von der ersten Idee bis zur Visualisierung bleiben Annahmen und Entwurfsschritte nachvollziehbar.</p></article><article><span>03 /</span><h3>Viele Einsatzbereiche.</h3><p>Für Immobilien, Renovierung, Interior und Architekturkonzepte — mit Raum für deine eigene Richtung.</p></article></Reveal></section>
}
