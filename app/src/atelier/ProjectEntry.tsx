import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import './project-entry.css'

function DraftMark({floor}:{floor:boolean}){
  return <svg aria-hidden viewBox="0 0 76 60" fill="none" stroke="currentColor" strokeWidth="1.25">
    <g opacity=".5"><path d="M8 3v9m60-9v9M4 8h68M5 11l6-6m54 6 6-6M4 51h68"/></g>
    <path d="M25 51H8V16H68V51H41" strokeWidth="3" pathLength="1"/>
    <path d="M25 51V35a16 16 0 0 1 16 16"/>
    {floor?<><path d="M36 16V31H8m43-15v18h17M51 51v-8" strokeWidth="2.4"/><path d="M50 34a9 9 0 0 1 9 9h-9"/></>
      :<><path d="M58 16H21" strokeWidth="2" stroke="var(--entry-paper)"/><path d="M21 12v8m37-8v8m-37-4h37"/></>}
  </svg>
}

export function ProjectEntry(){
  return <nav className="project-entry" aria-label="Neues Projekt">
    {[false,true].map(floor=><Link key={String(floor)} to={'/app/erstellen/'+(floor?'etage':'raum')}>
      <DraftMark floor={floor}/>
      <span>{floor?'Ganze Etage':'Ein Zimmer'}<small>{floor?'Vorlagen, Planimport oder leere Fläche':'Raum wählen und Maße eingeben'}</small></span>
      <ArrowUpRight size={19} aria-hidden/>
    </Link>)}
  </nav>
}
