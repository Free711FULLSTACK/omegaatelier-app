import { useMemo, useState } from 'react'
import { TEMPLATES } from '@/data/templates'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, Box, Clock3, FileUp, Moon, PenLine, Play, Plus, ScanLine, Search, Sparkles, Sun } from 'lucide-react'
import { useUIStore } from '@/store/useUIStore'
import { makeRoom, openPlan } from '@/data/roomTypes'
import type { PlanDocument } from '@/types'
import type { OpenPlan } from './Creation'
import { Examples } from './Collection'
import { PlanStudy } from './PlanStudy'
import { relative } from './drafts'

type Props = {
  latest?: PlanDocument
  open: OpenPlan
  owner: boolean
  create(): void
  billing(): void
  credits: number | null
}

export function AtelierHome({latest,open,owner,create,billing,credits}: Props) {
  const dark = useUIStore(s=>s.theme==='dark')
  const toggle = useUIStore(s=>s.toggleTheme)
  const floor = latest?.floors.find(f=>f.id===latest.activeFloorId) ?? latest?.floors[0]
  const hasPlan = !!floor && (floor.walls.length>0 || floor.rooms.length>0)
  const [sample,choose]=useState(0)
  const studies=useMemo(()=>['studio','loft','house-bungalow'].map(id=>TEMPLATES.find(t=>t.id===id)!),[])
  const project=useMemo(()=>latest??studies[sample].build(),[latest,studies,sample])
  const study=floor??project.floors[0]
  const [flat,flatten]=useState(false)
  const themeLabel = dark ? 'Helle Darstellung' : 'Dunkle Darstellung'
  return <>
    <div className="at-account at-homebar">
      <h1>Mein Atelier</h1>
      <Link to="/app/suche" className="at-find" aria-label="Suche öffnen"><Search size={17} aria-hidden/><span>Suchen</span></Link>
      <button className="at-mode" aria-label={themeLabel} title={themeLabel} onClick={toggle}>
        {dark ? <Sun size={18} aria-hidden/> : <Moon size={18} aria-hidden/>}
      </button>
      <button className="at-credit" onClick={billing}><Sparkles size={16} aria-hidden/>{credits===null?'Pro & Credits':credits+' Credits'}</button>
    </div>
    <section className="at-home" data-plan={hasPlan} data-demo={!latest} aria-labelledby="at-home-title">
      <button className="at-proof" aria-pressed={flat} aria-label="Draufsicht" onClick={()=>flatten(!flat)}>
        {!latest&&<span className="proof-caption">{studies[sample].subtitle}</span>}
        {latest&&!hasPlan&&<span className="home-blank">Noch keine Wände</span>}
        <PlanStudy key={study.id} floor={study}/>
        <span><Box size={14} aria-hidden/>{flat?'Schrägansicht':'Draufsicht'}</span>
      </button>
      <div>
        <p>{latest ? <><Clock3 size={15} aria-hidden/>Zuletzt bearbeitet · {relative(latest.updatedAt)}</> : <><Box size={16} aria-hidden/>Raumplanung</>}</p>
        <h2 id="at-home-title">{latest ? latest.title || 'Ohne Titel' : <>Dein erster <em>Entwurf</em></>}</h2>
        <p>{latest && floor ? [floor.name, floor.rooms.length===1?'1 Raum':floor.rooms.length+' Räume',floor.furniture.length+' Möbel'].join(' · ')
          : 'Zeichne nach Maß oder beginne mit einer eingerichteten Vorlage.'}</p>
        {!latest&&<div className="proof-picker" role="group" aria-label="Vorlage im Atelier">
          {studies.map((t,i)=><button key={t.id} aria-pressed={i===sample} onClick={()=>choose(i)}>{t.name}</button>)}
        </div>}
        <nav aria-label="Plan starten">
          {latest ? <>
            <button onClick={()=>open(latest)}>Entwurf fortsetzen <ArrowRight size={16} aria-hidden/></button>
            <button onClick={()=>open(latest,'3d')}>In 3D ansehen</button>
            <button onClick={create}><Plus size={16} aria-hidden/>Neuer Entwurf</button>
          </> : <>
            <button onClick={()=>open(studies[sample].build(),'3d')}>{studies[sample].name} in 3D <ArrowRight size={16}/></button>
            <Link to="/app/erstellen/raum">Zimmer <ArrowRight size={16} aria-hidden/></Link>
            <Link to="/app/erstellen/etage">Etage <ArrowRight size={16} aria-hidden/></Link>
            <Link to="/start"><Play size={14} aria-hidden/>Demo ansehen</Link>
          </>}
        </nav>
      </div>
    </section>
    <nav className="at-quick" aria-label="Schnellzugriff">
      <button onClick={()=>open(makeRoom(openPlan),'2d',true)}><PenLine/><span>Frei zeichnen<small>Leerer Plan</small></span><ArrowUpRight/></button>
      <Link to="/app/erstellen/grundriss?import=1"><FileUp/><span>Plan hochladen<small>Bild oder PDF</small></span><ArrowUpRight/></Link>
      <Link to="/app/ki"><Sparkles/><span>KI-Redesign<small>Foto umgestalten</small></span><ArrowUpRight/></Link>
      <Link to={owner?'/saugroboter?live&plan=geraet':'/saugroboter'}><ScanLine/><span>{owner?'Staubis Karte':'Roboterkarte'}<small>Reinigung planen</small></span><ArrowUpRight/></Link>
    </nav>
    <Examples open={open} home/>
  </>
}
