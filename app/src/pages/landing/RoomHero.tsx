import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, Box, Check, CirclePlay, Lightbulb, Map, PanelsTopLeft, ScanLine } from 'lucide-react'
import { VillaStudy } from './VillaStudy'
import './room-hero.css'

const paths = [
  { icon: PanelsTopLeft, title: 'Grundriss', detail: 'Vorlage auswählen', url: '/konfigurator' },
  { icon: Lightbulb, title: 'Smart Home', detail: 'Szenen ausprobieren', url: '/app/smart-home' },
  { icon: ScanLine, title: 'Roboterkarte', detail: 'Reinigung planen', url: '/saugroboter' },
  { icon: Map, title: 'Lageplan', detail: 'Umgebung in 3D', url: '/app?vorlage=omega&ansicht=lageplan' },
]

export function RoomHero() {
  return <div className="rh">
    <section className="rh-main oa-wrap" aria-labelledby="lp-title">
      <div className="rh-copy">
        <p className="rh-kicker"><Box size={17} aria-hidden/> Raumplanung &amp; Smart Home</p>
        <h1 id="lp-title"><span>Dein Zuhause.</span> <em>In 3D geplant.</em></h1>
        <p className="rh-lead">Zeichne den Grundriss, richte die Räume ein und geh durch dein Haus, bevor die erste Wand steht.</p>
        <div className="rh-actions">
          <Link to="/app/erstellen/raum">Kostenlos planen <ArrowRight size={18} aria-hidden/></Link>
          <a href="#vorfuehrung"><CirclePlay size={19} aria-hidden/>Demo testen</a>
        </div>
        <p className="rh-meta"><Check size={15} aria-hidden/>Ohne Anmeldung <Check size={15} aria-hidden/>Direkt im Browser</p>
      </div>
      <VillaStudy/>
    </section>
    <nav className="oa-entry oa-wrap" aria-label="Direkt ausprobieren">
      {paths.map(({icon: Icon,title,detail,url})=><Link key={url} to={url}>
        <i><Icon size={23} strokeWidth={1.7} aria-hidden/></i>
        <div>{title}<span>{detail}</span></div><ArrowUpRight size={16} aria-hidden/>
      </Link>)}
    </nav>
  </div>
}
