import { StudyMark } from './StudyMark'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, Check, CirclePlay } from 'lucide-react'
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
    <section className="rh-main oa-wrap" aria-labelledby="lp-title">
      <div className="rh-copy">
        <p className="rh-kicker"><i aria-hidden/> Raumplanung &amp; Smart Home</p>
        <h1 id="lp-title"><span>Dein Zuhause.</span> <em>In 3D geplant.</em></h1>
        <p className="rh-lead">Zeichne deinen Grundriss, richte die Räume ein und gehe schon vor dem Bau durchs Haus.</p>
        <div className="rh-actions">
          <Link to="/start">Kostenlos planen <ArrowRight size={18} aria-hidden/></Link>
          <a href="#architektur"><CirclePlay size={19} aria-hidden/>Haus am Feld</a>
        </div>
        <p className="rh-meta"><Check size={15} aria-hidden/>Ohne Anmeldung <Check size={15} aria-hidden/>Direkt im Browser</p>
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
