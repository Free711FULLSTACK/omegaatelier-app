import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import './project-entry.css'

import { SectionModel } from './SectionModel'

export function ProjectEntry(){
  return <nav className="project-entry" aria-label="Neues Projekt">
    {[false,true].map(floor=><Link key={String(floor)} to={'/app/erstellen/'+(floor?'etage':'raum')}>
      <SectionModel kind={floor?'floor':'wohnzimmer'}/>
      <span>{floor?'Ganze Etage':'Ein Zimmer'}<small>{floor?'Vorlagen, Planimport oder leere Fläche':'Raum wählen und Maße eingeben'}</small></span>
      <ArrowUpRight size={19} aria-hidden/>
    </Link>)}
  </nav>
}
