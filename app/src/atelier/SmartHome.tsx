import { useSelectionMotion } from '@/ui/useSelectionMotion'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight, Bot, Check, ChevronDown, Clapperboard, House, Layers, Lightbulb, Lock,
  LockOpen, Moon, Plus, RotateCcw, Smartphone, Sunrise, Thermometer, Unplug,
} from 'lucide-react'
import { buildOmegaPlan } from '@/data/templates'
import { modeStateFor } from '@/lib/modeState'
import { useAuthStore } from '@/store/useAuthStore'
import type { PlanDocument } from '@/types'
import { DraftCard } from './Collection'
import type { OpenPlan } from './Creation'
import { HouseLights } from './HouseLights'
import { HOME_SCENES, lightsByRoom, previewHouse, type HomeScene, type RoomLights } from './smartHomeModel'
import './smartHome.css'

const scenes = {
  morning: { icon: Sunrise, label: 'Morgen', title: 'Guten Morgen.' },
  film: { icon: Clapperboard, label: 'Film', title: 'Filmabend.' },
  night: { icon: Moon, label: 'Nacht', title: 'Gute Nacht.' },
  away: { icon: Unplug, label: 'Abwesenheit', title: 'Außer Haus.' },
}

interface LightControlProps {
  group: RoomLights
  toggle: () => void
  dim: (brightness: number) => void
}

function RoomDimmer({ group, toggle, dim }: LightControlProps) {
  const { room, fixtures, lit, brightness } = group
  const on = lit.length > 0
  return (
    <div className="sh-room" data-lit={on}>
      <button role="switch" aria-checked={on} aria-label={'Licht ' + room.name} onClick={toggle}>
        <Lightbulb size={20} aria-hidden />
        <span>{room.name}</span>
        <i aria-hidden />
      </button>
      <label>
        <input aria-label={'Helligkeit ' + room.name} type="range" min="0" max="100"
          value={brightness} aria-valuetext={brightness + ' Prozent'}
          onChange={event => dim(event.currentTarget.valueAsNumber)} />
        <span>{brightness} %</span>
      </label>
      <small>{fixtures.length === 1 ? (on ? 'Leuchte an' : 'Leuchte aus') : lit.length + ' von ' + fixtures.length + ' Leuchten an'}</small>
    </div>
  )
}

interface SmartHomeProps {
  drafts: PlanDocument[]
  open: OpenPlan
}

export default function SmartHome({ drafts, open }: SmartHomeProps) {
  const [house] = useState(buildOmegaPlan)
  const [floorId, setFloorId] = useState(house.activeFloorId)
  const [mode, setMode] = useState<HomeScene>('morning')
  const sceneSwitch = useSelectionMotion<HTMLDivElement>(mode)
  const [levels, setLevels] = useState(new Map<string, number>())
  const [restore, setRestore] = useState(new Map<string, number>())
  const verified = useAuthStore(s => !!s.user?.email_confirmed_at)

  const preview = useMemo(() => previewHouse(house, mode, floorId, levels), [house, mode, floorId, levels])
  const floor = preview.floors.find(f => f.id === floorId) ?? preview.floors[0]
  const groups = useMemo(() => lightsByRoom(floor, mode), [floor, mode])
  const count = groups.reduce((sum, group) => sum + group.lit.length, 0)
  const locked = modeStateFor('lock', mode).locked === true
  const LockIcon = locked ? Lock : LockOpen

  function selectScene(next: HomeScene) {
    setMode(next)
    setLevels(new Map())
    setRestore(new Map())
  }

  function dim(group: RoomLights, brightness: number) {
    const id = group.room.id
    if (!brightness && group.brightness) setRestore(prev => new Map(prev).set(id, group.brightness))
    setLevels(prev => new Map(prev).set(id, brightness))
  }

  function toggle(group: RoomLights) {
    dim(group, group.lit.length ? 0 : (restore.get(group.room.id) ?? 60))
  }

  return (
    <div className="sh-home">
      <header className="sh-header">
        <h1>Smart Home</h1>
        <Link to="/app/mein-zwilling"><House size={17} />{verified ? 'Meine Geräte' : 'Geräte verbinden'}<ArrowUpRight size={16} /></Link>
      </header>

      <section className="sh-demo" aria-label="Demo-Haus · Simulation" data-mode={mode}>
        <div className="sh-stage">
          <div className="sh-overview">
            <div className="sh-kicker">Omega Residenz <span>Simulation</span></div>
            <div className="sh-status" role="status" aria-atomic>
              <h2 key={mode}>{scenes[mode].title}</h2>
              <div>
                <span><Thermometer size={17} />Heizung auf {modeStateFor('climate', mode).target_temp} °C</span>
                <span><LockIcon size={16} />{locked ? 'Tür verriegelt' : 'Tür entriegelt'}</span>
              </div>
            </div>
            <div ref={sceneSwitch} className="sh-scenes ui-selection" role="group" aria-label="Szenen im Demo-Haus">
              {HOME_SCENES.map(key => {
                const { icon: Icon, label } = scenes[key]
                return (
                  <button key={key} aria-pressed={mode === key} onClick={() => selectScene(key)}>
                    <Icon size={20} aria-hidden />{label}{key === mode && <Check size={15} aria-hidden />}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="sh-illustration" key={floor.id}>
            <HouseLights floor={floor} groups={groups} toggle={toggle} />
            <span>Tippe auf einen Raum, um das Licht zu schalten.</span>
          </div>
        </div>

        <div className="sh-controls">
          <div className="sh-floor">
            <label>
              <Layers size={17} aria-hidden />
              <select aria-label="Etage im Demo-Haus" value={floor.id} onChange={event => setFloorId(event.currentTarget.value)}>
                {house.floors.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              <ChevronDown size={16} aria-hidden />
            </label>
            <div aria-live="polite">{count} {count === 1 ? 'Licht' : 'Lichter'} an</div>
            <button className="sh-reset" disabled={!levels.size} aria-label="Szene zurücksetzen" onClick={() => selectScene(mode)}><RotateCcw size={15} /><span>Szene zurücksetzen</span></button>
          </div>
          <div className="sh-lights">
            {groups.map(group => <RoomDimmer key={group.room.id} group={group} toggle={() => toggle(group)} dim={value => dim(group, value)} />)}
          </div>
          <div className="sh-foot">
            <p>Hier testest du Szenen ohne echte Geräte.</p>
            <button onClick={() => open(preview, 'twin')}>Demo-Haus öffnen <ArrowUpRight size={17} /></button>
          </div>
        </div>
      </section>

      <nav className="sh-links" aria-label="Geräte und Kurzbefehle">
        <Link to="/app/mein-zwilling"><House /><span>Meine Geräte &amp; Verbindungen<small>SwitchBot und Govee</small></span><ArrowUpRight /></Link>
        <Link to="/saugroboter"><Bot /><span>Roboterkarte<small>Philips HomeRun</small></span><ArrowUpRight /></Link>
        <Link to="/app/kurzbefehle"><Smartphone /><span>Apple Kurzbefehle<small>Auf iPhone und Mac</small></span><ArrowUpRight /></Link>
      </nav>

      <div className="at-sectiontitle">
        <h2>Deine Entwürfe</h2>
        <Link to="/app/erstellen/raum"><Plus size={16} />Grundriss erstellen</Link>
      </div>
      {drafts.length > 0
        ? <div className="at-grid">{drafts.map(doc => <DraftCard key={doc.id} doc={doc} action={() => open(doc, 'twin')} />)}</div>
        : <p className="at-sub">Sobald du einen Grundriss erstellst, kannst du hier seine Geräte ausprobieren.</p>}
    </div>
  )
}
