import { useState, type FormEvent } from 'react'
import { AtelierDrawing } from '@/components/marketing/AtelierDrawing'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  MarketingLayout,
  SectionHeading,
  FeaturesSection,
  ExamplesSection,
  PricingSection,
  ResourcesSection,
  AboutSection,
  ProcessSection,
  ArchitectureDemo,
} from '@/components/marketing/Marketing'
import { BILLING_INTERVALS, FEATURE_TIER, tierLabel, type FeatureKey } from '@/lib/entitlements'
import '@/styles/marketing-pages.css'

const CONTACT_EMAIL = 'n.zimmermann711@outlook.de'

function PageIntro({ eyebrow, title, text, children, plan = false }: {
  plan?: boolean
  eyebrow: string
  title: string
  text: string
  children?: React.ReactNode
}) {
  return (
    <section className="oa-wrap oa-page-intro">
      <AtelierDrawing plan={plan}/>
      <p className="oa-kicker">{eyebrow}</p>
      <h1>{title}</h1>
      <p className="oa-page-lead">{text}</p>
      {children && <div className="oa-page-actions">{children}</div>}
    </section>
  )
}

const functionDetails: Array<{
  id: string
  title: string
  question: string
  detail: string
  feature: FeatureKey
  capability: string
}> = [
  {
    id: 'architekturkonzepte',
    title: 'Architekturkonzepte erstellen',
    question: 'Wie wird aus einer ersten Richtung eine räumliche Idee?',
    detail: 'Der AI Composer unterstützt den Einstieg in ein Hauskonzept. Räume und Gebäudeform lassen sich anschließend im Atelier weiterentwickeln. Der Entwurf bleibt eine Grundlage für deine nächsten Entscheidungen.',
    feature: 'ai-composer',
    capability: 'AI Composer',
  },
  {
    id: 'grundrisse',
    title: 'Grundrisse visualisieren',
    question: 'Wie hängen Räume, Wege und Nutzungen zusammen?',
    detail: 'Arbeite im 2D-Editor und betrachte die räumliche Wirkung in der 3D-Ansicht. So kannst du Proportionen, Raumfolgen und Einrichtungsideen aus unterschiedlichen Perspektiven prüfen.',
    feature: 'view-3d',
    capability: '2D-Editor und 3D-Ansicht',
  },
  {
    id: 'fassaden',
    title: 'Fassadenvarianten testen',
    question: 'Welche äußere Gestalt passt zu deinem Vorhaben?',
    detail: 'Im Bau-Studio stehen Klinker, Putz, Naturstein und Holz sowie Dachform und Farben im Mittelpunkt. Vergleiche die Wirkung verschiedener Entscheidungen am Gebäudekonzept.',
    feature: 'facade-studio',
    capability: 'Bau-Studio',
  },
  {
    id: 'innenraeume',
    title: 'Innenräume neu denken',
    question: 'Wie kann ein vorhandener Raum besser zu deinem Alltag passen?',
    detail: 'Ordne Möbel und Funktionen im Grundriss neu an und wechsle in die räumliche Ansicht. Auto-Möblieren ergänzt die manuelle Gestaltung um einen Einstieg für leere Räume.',
    feature: 'auto-furnish',
    capability: 'Auto-Möblieren; manuelle Planung bereits in Free',
  },
  {
    id: 'stilrichtungen',
    title: 'Stilrichtungen vergleichen',
    question: 'Was verändert sich durch Material, Farbe und Proportion?',
    detail: 'Untersuche unterschiedliche Material- und Farbentscheidungen im Bau-Studio. Ändere zunächst einen Aspekt und vergleiche die Ansichten, damit die Wirkung deiner Entscheidung erkennbar bleibt.',
    feature: 'facade-studio',
    capability: 'Material- und Farbgestaltung im Bau-Studio',
  },
  {
    id: 'visuals',
    title: 'Präsentationsfähige Visuals erzeugen',
    question: 'Wie lässt sich deine Richtung verständlich weitergeben?',
    detail: 'Nutze die 3D-Ansicht und die vorhandenen PDF- und PNG-Exporte, um deinen Plan zu erläutern. Ergänze die Darstellung um die Ausgangsfrage und die Entscheidungen, die sie zeigen soll.',
    feature: 'export-basic',
    capability: 'PDF- und PNG-Export',
  },
  {
    id: 'projektideen',
    title: 'Projektideen strukturieren',
    question: 'Wie wird aus mehreren Gedanken ein nachvollziehbares Projekt?',
    detail: 'Beginne mit einer Vorlage oder einem leeren Plan. Entwickle Räume, Einrichtung und die räumliche Darstellung in einem Projekt weiter. Lokale Pläne ermöglichen den Einstieg direkt im Browser.',
    feature: 'editor-2d',
    capability: 'Vorlagen, Grundriss und lokale Projektarbeit',
  },
]

export function FunctionsPage() {
  return (
    <MarketingLayout title="Funktionen — Omega Atelier">
      <PageIntro
        eyebrow="Möglichkeiten im Atelier"
        plan title="Werkzeuge für räumliche Ideen."
        text="Entwickle einen Grundriss, untersuche seine Wirkung und finde eine klare gestalterische Richtung. Jede Ansicht hilft bei einer anderen Frage."
      >
        <Link className="oa-button" to="/plans">Projekt starten <span aria-hidden="true">↗</span></Link>
        <Link className="oa-text-link" to="/preise">Pakete vergleichen</Link>
      </PageIntro>
      <FeaturesSection />
      <section className="oa-wrap oa-section oa-feature-detail-section" aria-label="Funktionen im Detail">
        <div className="oa-detail-intro">
          <p className="oa-kicker">Im Detail</p>
          <h2>Eine Frage.<br />Das passende Werkzeug.</h2>
          <p className="oa-muted">Die Paketangaben folgen dem bestehenden Funktionsumfang des Ateliers.</p>
        </div>
        <div className="oa-feature-details">
          {functionDetails.map((item, index) => (
            <article className="oa-feature-detail" id={item.id} key={item.id}>
              <div className="oa-feature-detail-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</div>
              <div>
                <p className="oa-detail-question">{item.question}</p>
                <h3>{item.title}</h3>
                <p>{item.detail}</p>
                <p className="oa-capability">{item.capability} <span>Ab {tierLabel(FEATURE_TIER[item.feature])}</span></p>
              </div>
            </article>
          ))}
        </div>
      </section>
      <ProcessSection />
    </MarketingLayout>
  )
}

export function ExamplesPage() {
  return (
    <MarketingLayout title="Beispiele und Konzeptstudien — Omega Atelier">
      <PageIntro
        eyebrow="Räume mit Möglichkeiten"
        title="Was aus einer Idee werden kann."
        text="Vom kompakten Apartment bis zum großzügigen Wohnkonzept: Entdecke sechs Anwendungsszenarien und die Fragen, mit denen ein Entwurf beginnt."
      >
        <Link className="oa-button" to="/plans">Eigene Idee entwickeln <span aria-hidden="true">↗</span></Link>
      </PageIntro>
      <ExamplesSection />
      <section className="oa-wrap oa-section oa-example-method">
        <SectionHeading eyebrow="Ein Konzept bewusst lesen" title="Nicht nur das Bild. Auch die Idee dahinter." text="Die Darstellungen zeigen illustrative Konzepte und Anwendungsszenarien. Sie sind keine realisierten Kundenprojekte." />
        <div className="oa-method-grid">
          <article><span>01</span><h3>Ausgangsfrage</h3><p>Was soll entstehen oder sich verändern? Eine konkrete Frage gibt dem Vergleich eine Richtung.</p></article>
          <article><span>02</span><h3>Gestalterische Entscheidung</h3><p>Achte auf Raumfolge, Proportion und Material. Welche Veränderung macht den entscheidenden Unterschied?</p></article>
          <article><span>03</span><h3>Nächster Schritt</h3><p>Halte fest, was überzeugt und was noch geprüft werden muss. So wird ein Bild zur Gesprächsgrundlage.</p></article>
        </div>
      </section>
      <section className="oa-wrap oa-section oa-page-demo">
        <SectionHeading eyebrow="Ansichten im Zusammenhang" title="Die gleiche Idee. Mehrere Perspektiven." />
        <ArchitectureDemo large />
      </section>
    </MarketingLayout>
  )
}

type ArticleSection = { title: string; text: string }
type ResourceArticle = { slug: string; category: string; title: string; intro: string; sections: ArticleSection[]; takeaway: string }

const articles: ResourceArticle[] = [
  {
    slug: 'skizze-zum-architekturkonzept',
    category: 'Konzeptentwicklung',
    title: 'Wie aus einer Skizze ein Architekturkonzept entsteht',
    intro: 'Eine Skizze muss nicht perfekt gezeichnet sein. Sie soll eine Frage sichtbar machen: Wie möchte ich wohnen? Welche Bereiche gehören zusammen? Was fehlt im bestehenden Raum?',
    sections: [
      { title: 'Mit Beziehungen beginnen', text: 'Schreibe zuerst auf, welche Situation du verändern möchtest. Markiere dann die wichtigsten Bereiche und ihre Verbindung. Wo kommst du an? Welche Wege wiederholen sich? Welche Räume brauchen Nähe, welche Abstand? Die erste Zeichnung darf aus wenigen Linien bestehen, solange diese Beziehungen erkennbar werden.' },
      { title: 'Fakten und Ideen unterscheiden', text: 'Bestehende Maße, Fenster, Türen und relevante Einschränkungen gehören in die Ausgangslage. Gewünschte Raumfolgen, Möbel oder neue Öffnungen sind zunächst Varianten. Kennzeichne offene Annahmen. Diese Trennung verhindert, dass eine schöne Darstellung mit einem geprüften Bestand verwechselt wird.' },
      { title: 'Eine Frage pro Variante', text: 'Verändere zunächst einen wesentlichen Aspekt: beispielsweise die Lage des Wohnbereichs oder den Bezug zum Garten. So wird deutlich, welche Entscheidung die räumliche Wirkung verändert. Mehrere gleichzeitig geänderte Dinge lassen sich schwerer vergleichen.' },
      { title: 'Vom Bild zurück zur Absicht', text: 'Prüfe das entstandene Konzept an deiner ursprünglichen Frage. Hilft die Anordnung im Alltag? Passt die Atmosphäre? Was bleibt ungeklärt? Ein Konzept ist eine Grundlage für das nächste Gespräch; technische und bauliche Fragen müssen anschließend passend zum Projekt geprüft werden.' },
    ],
    takeaway: 'Beginne mit einer klaren Frage und einer einfachen Zeichnung. Genauigkeit entsteht durch nachvollziehbare Entscheidungen, nicht durch möglichst viele Details im ersten Schritt.',
  },
  {
    slug: 'stilrichtungen-moderner-hauskonzepte',
    category: 'Gestaltung',
    title: 'Welche Stilrichtungen moderne Hauskonzepte prägen',
    intro: 'Ein Stil entsteht durch das Zusammenspiel von Form, Material, Licht und Detail. Einzelne Schlagwörter helfen bei der Orientierung, ersetzen aber keine konkrete Beschreibung.',
    sections: [
      { title: 'Zeitgenössisch und reduziert', text: 'Klare Baukörper, sorgfältig gesetzte Öffnungen und wenige Materialien lenken den Blick auf Proportionen. Entscheidend ist nicht, möglichst viel wegzulassen, sondern Übergänge und Details bewusst zu gestalten. Auch ein schlichtes Haus braucht eine nachvollziehbare Ordnung.' },
      { title: 'Warm und naturverbunden', text: 'Holz, mineralische Oberflächen und ruhige Naturtöne können einer klaren Form eine wohnliche Atmosphäre geben. Die Wirkung hängt von Maßstab, Licht und Kombination ab. Ein Material allein bestimmt noch keinen Stil; betrachte deshalb immer das Zusammenspiel.' },
      { title: 'Urban und kompakt', text: 'Bei begrenzten Flächen gewinnen klare Wege, integrierte Funktionen und gut nutzbare Übergänge an Bedeutung. Gestaltung und Alltag sollten dabei gemeinsam betrachtet werden. Ein stimmiges Konzept nutzt den verfügbaren Raum bewusst, statt ihn nur mit mehr Funktionen zu füllen.' },
      { title: 'Skulptural und großzügig', text: 'Unterschiedliche Volumen, Blickachsen und räumliche Höhen können ein Konzept prägen. Solche Ideen sollten früh mit Grundstück, Nutzung und realen Anforderungen abgeglichen werden. Prüfe, welche räumliche Wirkung tatsächlich zu deinem Vorhaben passt.' },
    ],
    takeaway: 'Vergleiche Referenzen anhand konkreter Merkmale: Proportionen, Materialien und Lichtstimmung. Mit diesen Antworten entsteht eine präzisere Richtung als mit einem Stilnamen allein.',
  },
  {
    slug: 'grundriss-fassade-visualisierung',
    category: 'Planung verstehen',
    title: 'Grundriss, Fassade, Visualisierung: Was zuerst wichtig ist',
    intro: 'Grundriss, Fassade und Visualisierung zeigen unterschiedliche Seiten derselben Idee. Keine dieser Ansichten beantwortet alle Fragen allein.',
    sections: [
      { title: 'Mit dem Alltag beginnen', text: 'Halte fest, wer die Räume nutzt und was dort passieren soll. Wege, Rückzug, gemeinsames Leben, Stauraum und der Bezug nach draußen bilden eine sinnvolle Grundlage für die erste Raumordnung. Der Grundriss macht diese Beziehungen sichtbar.' },
      { title: 'Die äußere Gestalt mitdenken', text: 'Fenster und Türen gehören sowohl zum Raum als auch zur Fassade. Eine Änderung im Grundriss kann die äußere Ordnung beeinflussen. Deshalb ist es sinnvoll, beide Ansichten früh nebeneinander zu betrachten und Entscheidungen regelmäßig abzugleichen.' },
      { title: 'Die Visualisierung gezielt einsetzen', text: 'Ein Bild kann zeigen, wie Proportionen, Materialien und Licht zusammenspielen. Es hilft bei einer konkreten Frage besonders gut: Wirkt der Eingang verständlich? Ist die Materialkombination ruhig? Wie verändert eine Öffnung den Raumeindruck?' },
      { title: 'Zurückprüfen statt nur weiterverfeinern', text: 'Ein überzeugendes Bild ist kein Ersatz für die Prüfung von Maßen, Konstruktion oder Genehmigungsfähigkeit. Notiere offene Fragen und führe die visuelle Entscheidung wieder auf Grundriss und Rahmenbedingungen zurück. So bleibt das Konzept nachvollziehbar.' },
    ],
    takeaway: 'Beginne mit Nutzung und räumlichen Beziehungen. Entwickle die äußere Gestalt parallel und setze Bilder dort ein, wo sie eine konkrete Entscheidung verständlicher machen.',
  },
  {
    slug: 'projekt-fuer-ai-visualisierung-vorbereiten',
    category: 'Projektvorbereitung',
    title: 'So bereitest du dein Projekt für eine AI-Visualisierung vor',
    intro: 'Eine gute Vorbereitung macht deine Absicht verständlicher. Was ist vorhanden, was soll sich verändern und welche Frage soll die Darstellung beantworten?',
    sections: [
      { title: 'Die Ausgangslage sammeln', text: 'Nutze nur Unterlagen, die du verwenden darfst. Hilfreich können eine einfache Skizze, Fotos des Raums oder vorhandene Pläne sein. Kennzeichne bekannte Maße und offene Annahmen getrennt. Entferne personenbezogene Angaben, die für die Gestaltung nicht gebraucht werden.' },
      { title: 'Die Aufgabe beschreiben', text: 'Statt „Bitte moderner machen“ hilft eine konkrete Formulierung: „Der Wohnbereich soll heller wirken, einen ruhigen Arbeitsplatz aufnehmen und seine vorhandenen Fenster behalten.“ Halte fest, welche Elemente unverändert bleiben müssen und welche Entscheidungen offen sind.' },
      { title: 'Referenzen erklären', text: 'Ergänze wenige passende Beispiele und schreibe dazu, was dir daran wichtig ist: die Holzfarbe, die Fensterproportion, die Raumstimmung oder die Möblierung. So werden Referenzen zur Orientierung statt zur bloßen Bildsammlung.' },
      { title: 'Das Ergebnis prüfen', text: 'Vergleiche das Konzept mit Ausgangslage und Aufgabenstellung. Wurden feste Elemente verändert? Sind räumliche Beziehungen plausibel? Welche Details müssen fachlich überprüft werden? AI-Visualisierungen können ungenaue oder widersprüchliche Details enthalten; behandle sie als Grundlage für Prüfung und Gespräch.' },
      { title: 'Einen nächsten Schritt festhalten', text: 'Wähle eine Richtung und notiere die offenen Entscheidungen. Für bauliche Maßnahmen sind je nach Vorhaben geeignete Fachleute und belastbare Planungsunterlagen erforderlich. Eine klar formulierte Ausgangslage erleichtert auch dieses Gespräch.' },
    ],
    takeaway: 'Formuliere Ausgangslage, Ziel und feste Rahmenbedingungen getrennt. So kannst du später prüfen, ob eine Darstellung deine eigentliche Frage beantwortet.',
  },
]

export function ResourcesPage() {
  return (
    <MarketingLayout title="Ressourcen — Omega Atelier">
      <PageIntro
        eyebrow="Gedanken aus dem Atelier"
        plan title="Gute Entwürfe beginnen mit guten Fragen."
        text="Orientierung für die frühe Projektphase. Verständliche Einführungen zu Skizzen, räumlichen Zusammenhängen und der Vorbereitung deiner Idee."
      />
      <ResourcesSection />
      <section className="oa-wrap oa-section oa-reading-route">
        <SectionHeading eyebrow="Ein sinnvoller Einstieg" title="Von der Frage zur Richtung." />
        <ol className="oa-reading-list">
          {articles.map((article, index) => (
            <li key={article.slug}>
              <span className="oa-reading-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <div><p className="oa-kicker">{article.category}</p><Link to={`/ressourcen/${article.slug}`}>{article.title}<span aria-hidden="true">↗</span></Link></div>
            </li>
          ))}
        </ol>
      </section>
    </MarketingLayout>
  )
}

export function ResourceArticlePage() {
  const { slug } = useParams<{ slug: string }>()
  const article = articles.find((item) => item.slug === slug)

  if (!article) {
    return (
      <MarketingLayout title="Beitrag nicht gefunden — Omega Atelier">
        <PageIntro eyebrow="Ressourcen" title="Dieser Beitrag ist hier nicht zu finden." text="In unserer Übersicht findest du alle verfügbaren Einführungen zur frühen Entwurfsphase.">
          <Link className="oa-button" to="/ressourcen">Zu den Ressourcen <span aria-hidden="true">↗</span></Link>
        </PageIntro>
      </MarketingLayout>
    )
  }

  const nextArticle = articles[(articles.indexOf(article) + 1) % articles.length]

  return (
    <MarketingLayout title={`${article.title} — Omega Atelier`}>
      <article className="oa-wrap oa-article">
        <header className="oa-article-header">
          <Link className="oa-text-link" to="/ressourcen"><span aria-hidden="true">←</span> Alle Ressourcen</Link>
          <p className="oa-kicker">{article.category}</p>
          <h1>{article.title}</h1>
          <p className="oa-article-lead">{article.intro}</p>
        </header>
        <div className="oa-article-layout">
          <nav className="oa-article-toc" aria-label="In diesem Beitrag">
            <p className="oa-kicker">In diesem Beitrag</p>
            <ol>{article.sections.map((section, index) => <li key={section.title}><a href={`#abschnitt-${index + 1}`}>{section.title}</a></li>)}</ol>
          </nav>
          <div className="oa-article-body">
            {article.sections.map((section, index) => (
              <section id={`abschnitt-${index + 1}`} key={section.title}>
                <p className="oa-article-step" aria-hidden="true">{String(index + 1).padStart(2, '0')}</p>
                <h2>{section.title}</h2>
                <p>{section.text}</p>
              </section>
            ))}
            <aside className="oa-article-takeaway"><p className="oa-kicker">Für dein Projekt</p><p>{article.takeaway}</p><Link className="oa-text-link" to="/plans">Eigene Idee entwickeln <span aria-hidden="true">↗</span></Link></aside>
          </div>
        </div>
        <footer className="oa-article-next"><p className="oa-kicker">Weiterdenken</p><Link to={`/ressourcen/${nextArticle.slug}`}>{nextArticle.title}<span aria-hidden="true">↗</span></Link></footer>
      </article>
    </MarketingLayout>
  )
}

export function PricingPage() {
  return (
    <MarketingLayout title="Preise und Pakete — Omega Atelier">
      <PageIntro eyebrow="Pakete und Möglichkeiten" plan title="Der passende Rahmen für dein Projekt." text="Beginne mit den Grundlagen oder vertiefe dein Konzept mit weiteren Werkzeugen. Vergleiche die enthaltenen Funktionen in Ruhe." />
      <PricingSection />
      <section className="oa-wrap oa-section oa-pricing-questions">
        <SectionHeading eyebrow="Vor dem Start" title="Klarheit bei der Auswahl." />
        <div className="oa-faq-list">
          <details open><summary>Kann ich ohne Konto beginnen?</summary><p>Du kannst im Atelier mit einem lokalen Plan starten. Dieser bleibt in deinem Browser. Für kontobezogene Cloud-Funktionen ist eine verfügbare Anmeldung erforderlich.</p><Link className="oa-text-link" to="/plans">Lokales Projekt starten <span aria-hidden="true">↗</span></Link></details>
          <details><summary>Was passiert bei einer Anfrage zu Pro oder Max?</summary><p>Du gelangst zum Kontaktbriefing mit dem gewählten Paket. Dort kannst du eine Anfrage als E-Mail-Entwurf vorbereiten. Dadurch wird kein kostenpflichtiges Abonnement abgeschlossen und keine Zahlung ausgelöst.</p></details>
          <details><summary>Welches Paket passt zu meiner Idee?</summary><p>Free umfasst die grundlegende 2D- und 3D-Planung. Pro ergänzt unter anderem Auto-Möblieren, Etagen-Ansichten und Sonnenstudien. Max enthält zusätzlich AI Composer, Bau-Studio und die aufgeführten Verbindungen zu realen Geräten.</p></details>
          <details><summary>Sind die Visualisierungen fertige Baupläne?</summary><p>Die Darstellungen unterstützen die Ideenfindung und das Gespräch über dein Vorhaben. Technische, statische und genehmigungsrechtliche Fragen müssen passend zum Projekt fachlich geprüft werden.</p></details>
        </div>
      </section>
      <section className="oa-wrap oa-section oa-contact-strip"><div><p className="oa-kicker">Noch eine offene Frage?</p><h2>Beschreibe uns dein Vorhaben.</h2></div><Link className="oa-button oa-button--outline" to="/kontakt">Anfrage vorbereiten <span aria-hidden="true">↗</span></Link></section>
    </MarketingLayout>
  )
}

export function AboutPage() {
  return (
    <MarketingLayout title="Über Omega Atelier">
      <PageIntro eyebrow="Über Omega Atelier" title="Raum für Ideen. Klarheit für Entscheidungen." text="Wir betrachten Architektur als Zusammenspiel von Nutzung, Proportion und Atmosphäre. Verständliche Bilder machen dieses Zusammenspiel besprechbar." />
      <AboutSection />
      <section className="oa-wrap oa-section oa-about-principles">
        <SectionHeading eyebrow="Unsere Haltung" title="Vom Gedanken zum gemeinsamen Verständnis." />
        <div className="oa-method-grid">
          <article><span>01</span><h3>Ideen verständlich machen.</h3><p>Wir richten den Blick auf das, was eine räumliche Idee ausmacht: Beziehungen, Proportionen und Atmosphäre.</p></article>
          <article><span>02</span><h3>Varianten bewusst vergleichen.</h3><p>Unterschiedliche Richtungen werden dann hilfreich, wenn ihre Unterschiede klar erkennbar sind.</p></article>
          <article><span>03</span><h3>Entscheidungen vorbereiten.</h3><p>Ein gutes Konzept schafft eine gemeinsame Grundlage für die nächsten Schritte und macht offene Fragen sichtbar.</p></article>
        </div>
      </section>
      <section className="oa-wrap oa-section oa-contact-strip"><div><p className="oa-kicker">Deine nächste Idee</p><h2>Beginnen wir mit einer guten Frage.</h2></div><Link className="oa-button" to="/kontakt">Kontakt aufnehmen <span aria-hidden="true">↗</span></Link></section>
    </MarketingLayout>
  )
}

export function ContactPage() {
  const [searchParams] = useSearchParams()
  const requestedPackage = searchParams.get('paket')
  const interval = BILLING_INTERVALS.find(p => p.id === searchParams.get('laufzeit'))
  const packageName = requestedPackage === 'pro' ? (interval ? 'Pro · ' + interval.label : 'Pro') : requestedPackage === 'max' ? 'Max' : ''
  // „Demo anfragen" von der Startseite (Für Unternehmen)
  const isBusiness = searchParams.get('thema') === 'unternehmen'
  const [draftHref, setDraftHref] = useState('')

  function prepareDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    const email = String(data.get('email') ?? '').trim()
    const projectType = String(data.get('projectType') ?? '')
    const message = String(data.get('message') ?? '').trim()
    if (!name || !email || !message) return
    const subject = isBusiness ? 'Demo-Anfrage: Omega Atelier für Unternehmen' : packageName ? `Anfrage zu Omega Atelier ${packageName}` : `Projektidee: ${projectType}`
    const body = [
      'Hallo Omega Atelier,',
      '',
      message,
      '',
      `Projektart: ${projectType}`,
      ...(packageName ? [`Gewünschtes Paket: ${packageName}`] : []),
      '',
      `Name: ${name}`,
      `E-Mail: ${email}`,
    ].join('\n')
    const href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    setDraftHref(href)
  }

  return (
    <MarketingLayout title="Kontakt — Omega Atelier">
      <PageIntro eyebrow="Kontakt" title="Lass uns deine Idee verstehen." text="Beschreibe kurz, was entstehen oder sich verändern soll. Eine Ausgangssituation, ein Ziel und deine wichtigsten Fragen genügen für den ersten Überblick." />
      <section className="oa-wrap oa-section oa-contact-layout" aria-label="Projektanfrage vorbereiten">
        <aside className="oa-contact-info">
          <p className="oa-kicker">Ein direkter Austausch</p>
          <h2>Dein nächster Schritt.</h2>
          <p>Das Briefing hilft dir, deine Idee zu ordnen. Anschließend kannst du den vorbereiteten Entwurf in deinem E-Mail-Programm öffnen. Du prüfst und versendest die Nachricht dort selbst.</p>
          <a className="oa-contact-address" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}<span aria-hidden="true">↗</span></a>
          <div className="oa-contact-note"><p className="oa-kicker">Eine gute Ausgangslage</p><p>Was ist vorhanden?<br />Was möchtest du verändern?<br />Welche Entscheidung möchtest du vorbereiten?</p></div>
          <p className="oa-muted">Deine Angaben werden hier nicht gespeichert oder automatisch versendet.</p>
        </aside>
        <form className="oa-briefing-form" onSubmit={prepareDraft} onChange={() => setDraftHref('')}>
          {packageName && <div className="oa-package-selection"><span>Anfrage für</span><strong>Omega Atelier {packageName}</strong><Link className="oa-text-link" to="/preise">Pakete vergleichen</Link></div>}
          {isBusiness && !packageName && <div className="oa-package-selection"><span>Anfrage für</span><strong>Demo für Unternehmen</strong><Link className="oa-text-link" to="/#unternehmen">Leistungen ansehen</Link></div>}
          <div className="oa-form-pair">
            <div className="oa-field"><label htmlFor="contact-name">Name <span aria-hidden="true">*</span></label><input id="contact-name" name="name" autoComplete="name" required maxLength={120} placeholder="Dein Name" /></div>
            <div className="oa-field"><label htmlFor="contact-email">E-Mail-Adresse <span aria-hidden="true">*</span></label><input id="contact-email" name="email" type="email" autoComplete="email" required maxLength={254} placeholder="name@beispiel.de" /></div>
          </div>
          <div className="oa-field"><label htmlFor="contact-project">Projektart</label><select id="contact-project" name="projectType" defaultValue={isBusiness ? 'Unternehmen / Demo' : packageName ? 'Frage zum Paket' : 'Neubau'}><option>Unternehmen / Demo</option><option>Neubau</option><option>Renovierung</option><option>Interior</option><option>Immobilie</option><option>Andere Projektidee</option><option>Frage zum Paket</option></select></div>
          <div className="oa-field"><label htmlFor="contact-message">Deine Idee oder Frage <span aria-hidden="true">*</span></label><textarea id="contact-message" name="message" defaultValue={interval && requestedPackage==='pro' ? 'Welche Konditionen und wie viele Credits sind bei Omega Atelier Pro (' + interval.label + ') enthalten?' : ''} rows={7} required maxLength={1800} aria-describedby="contact-message-help" placeholder="Die Ausgangssituation, dein Ziel und die Fragen, die du klären möchtest …" /><p id="contact-message-help" className="oa-field-help">Bis zu 1.800 Zeichen. Bitte keine vertraulichen Dokumente oder sensiblen Angaben einfügen.</p></div>
          <p className="oa-form-privacy">Mit * markierte Angaben werden für den Entwurf benötigt. Informationen zur Verarbeitung deiner Nachricht findest du in der <Link to="/datenschutz">Datenschutzerklärung</Link>.</p>
          <button className="oa-button" type="submit">E-Mail-Entwurf erstellen <span aria-hidden="true">↗</span></button>
          <div className="oa-draft-status" role="status" aria-live="polite">
            {draftHref && <><p>Dein Entwurf ist vorbereitet. Öffne ihn in deinem E-Mail-Programm oder verwende die direkte Adresse. Du prüfst und versendest die Nachricht dort selbst. Es wurde noch keine Nachricht versendet.</p><a className="oa-text-link" href={draftHref}>E-Mail-Entwurf öffnen <span aria-hidden="true">↗</span></a></>}
          </div>
        </form>
      </section>
    </MarketingLayout>
  )
}
