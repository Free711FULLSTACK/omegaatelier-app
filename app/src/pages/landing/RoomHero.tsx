import { StudyMark } from './StudyMark'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, CirclePlay } from 'lucide-react'
import { VillaStudy } from './VillaStudy'
import './room-hero.css'

const paths = [
  { title: 'Grundriss', detail: 'Bungalow erkunden', url: '#vorfuehrung' },
  { title: 'Smart Home', detail: 'Szenen ausprobieren', url: '/app/smart-home' },
  { title: 'Roboterkarte', detail: 'Reinigung planen', url: '/saugroboter' },
  { title: 'Lageplan', detail: 'Umgebung in 3D', url: '/app?vorlage=omega&ansicht=lageplan' },
]

export function RoomHero() {
  return <div className="rh">
    <section id="modell" className="rh-main oa-wrap" aria-labelledby="lp-title">
      <div className="rh-copy">
        <p className="rh-kicker"><i aria-hidden/> Modellstudie · Villa am Wasser</p>
        <h2 id="lp-title"><span>Zwei Etagen.</span> <em>Ein Schnitt.</em></h2>
        <p className="rh-lead">Drehe die Villa und trenne die Geschosse. Sieh ins Wohnzimmer oder prüfe, wie Eiche, Kalkstein und Graphit in der Abendsonne wirken.</p>
        <div className="rh-actions">
          <Link to="/start">Eigenen Plan zeichnen <ArrowRight size={18} aria-hidden/></Link>
          <a href="#architektur"><CirclePlay size={19} aria-hidden/>Haus am Feld</a>
        </div>
      </div>
      <VillaStudy/>
    </section>
    <nav className="oa-entry oa-wrap" aria-label="Direkt ausprobieren">
      {paths.map(({title,detail,url},index)=><Link key={url} to={url}>
        <i><StudyMark index={index}/></i>
        <div>{title}<span>{detail}</span></div><ArrowUpRight size={16} aria-hidden/>
      </Link>)}
    </nav>
  </div>
}
