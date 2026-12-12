import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Cpu, Lightbulb, Thermometer, Zap, Radar, Lock, LockOpen, Droplets, Wifi,
  Layers, Power, Speaker, LayoutGrid, Sun,
} from 'lucide-react'
import { usePlanStore } from '@/store/usePlanStore'
import { FloorLights, useLightControls } from '@/atelier/LightControls'
import { simulationDevices } from '@/atelier/smartHomeModel'
import { OMEGA_MODES } from '@/lib/constants'
import { deriveRoomLiveState } from '@/twin/binding'
import { findCapability, type Device, type Capability } from '@/domain'
import { LiveFloorplan } from '@/components/connectors/LiveFloorplan'
import type { Floor, ModeKey, Room } from '@/types'
import { PrivateTwinLink } from './PrivateSwitchBot'
import './digitalTwin.css'

const hashNum = (id: string): number => {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619) }
  return (h >>> 0) % 997
}
const frac = (n: number): number => { const x = Math.sin(n) * 43758.5453; return x - Math.floor(x) }

/** The model and the switches here are local to the simulation. The registered
 *  connectors are only available on the separate devices screen. */
function simulate(d: Device, tick: number, override?: boolean, level?: number): Device {
  const seed = hashNum(d.id)
  const enabled = level === undefined ? override : level > 0
  const on = enabled ?? findCapability(d.capabilities, 'OnOff')?.on
  const caps: Capability[] = d.capabilities.map((c): Capability => {
    switch (c.kind) {
      case 'OnOff': return enabled === undefined ? c : { ...c, on: enabled }
      case 'Lock': return override === undefined ? c : { ...c, locked: override }
      case 'Brightness': return level === undefined ? c : { ...c, percent: level }
      case 'Temperature': return { ...c, celsius: Math.round((c.celsius + Math.sin((tick + seed) * 0.35) * 0.5) * 10) / 10 }
      case 'Humidity': return { ...c, percent: Math.max(30, Math.min(70, c.percent + Math.round(Math.sin((tick + seed) * 0.22) * 2))) }
      case 'Motion': return { ...c, detected: frac(seed + tick * 1.7) > 0.72 }
      case 'Energy': return { ...c, watts: on === false ? 0 : Math.max(0, Math.round(c.watts * (1 + Math.sin((tick + seed) * 0.5) * 0.22))) }
      default: return c
    }
  })
  return { ...d, capabilities: caps }
}

function powerOf(devices: Device[]): number {
  let w = 0
  for (const d of devices) {
    const e = findCapability(d.capabilities, 'Energy')
    if (e) { w += e.watts; continue }
    const on = findCapability(d.capabilities, 'OnOff')
    if (d.category === 'light' && on?.on) {
      const rated = Number(d.metadata?.ratedWatts) || 9
      const br = findCapability(d.capabilities, 'Brightness')
      w += rated * ((br?.percent ?? 100) / 100)
    }
  }
  return Math.round(w)
}

function Sparkline({ power, tick }: { power: number; tick: number }) {
  const [data, setData] = useState<number[]>([])
  useEffect(() => { setData(history => [...history.slice(-47), power]) }, [power, tick])
  const max = Math.max(...data, 1)
  const points = data.map((value, i) => i * 96 / Math.max(data.length - 1, 1) + ',' + (30 - value / max * 28)).join(' ')
  return (
    <svg width="96" height="32" viewBox="0 0 96 32" aria-hidden>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

function Reading({ icon, label, value, sub, children }: { icon: ReactNode; label: string; value: string; sub?: string; children?: ReactNode }) {
  return (
    <div>
      <span>{icon}{label}</span>
      <strong>{value}</strong>
      {sub && <small>{sub}</small>}
      {children}
    </div>
  )
}

export function DigitalTwinView() {
  const doc = usePlanStore(s => s.doc)
  const floor = doc?.floors.find(f => f.id === doc.activeFloorId)
  const mode = doc?.activeModeKey ?? 'auto'
  if (!doc || !floor) return <p role="status">Für die Simulation fehlt ein Grundriss.</p>

  function selectFloor(id: string) {
    const store = usePlanStore.getState()
    if (!store.doc?.floors.some(f => f.id === id)) return
    store.setSelection({ type: null, ids: [] })
    store.setActiveFloor(id)
  }

  return (
    <div className="sim-twin">
      <div className="sim-content">
        <header className="sim-header">
          <div>
            <h2>Smart Home</h2>
            <span role="status">Simulation · {OMEGA_MODES.find(item => item.key === mode)?.name}</span>
          </div>
          <div>
            <PrivateTwinLink />
            <label>
              <Layers size={17} />
              <select aria-label="Etage im Grundriss" value={floor.id} onChange={event => selectFloor(event.currentTarget.value)}
                onKeyDown={event => event.stopPropagation()}>
                {doc.floors.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
          </div>
        </header>
        {/* Keep temporary settings while walking through the floors. */}
        <FloorSimulation key={JSON.stringify([doc.id, mode])} floor={floor} mode={mode} />
      </div>
    </div>
  )
}

export function FloorSimulation({ floor, mode }: { floor: Floor; mode: ModeKey }) {
  const [tick, setTick] = useState(0)
  const [selected, setSelected] = useState('')
  const roomPicker = useRef<HTMLSelectElement>(null)
  const { levels, floor: lighting, toggle, dim } = useLightControls(floor.id)
  const [overrides, setOverrides] = useState(() => new Map<string, boolean>())

  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) setTick(value => value + 1)
    }, 2000)
    return () => clearInterval(timer)
  }, [])

  const base = useMemo(() => simulationDevices(floor, mode), [floor, mode])
  const devices = useMemo(() => base.map(d => simulate(d, tick, overrides.get(d.id), levels.get(d.id))), [base, tick, overrides, levels])

  const byRoom = new Map<string, Device[]>()
  const unassigned: Device[] = []
  for (const device of devices) {
    if (!device.roomId) { unassigned.push(device); continue }
    const list = byRoom.get(device.roomId) ?? []
    list.push(device)
    byRoom.set(device.roomId, list)
  }

  const power = powerOf(devices)
  const lights = devices.filter(d => d.category === 'light')
  const lit = lights.filter(d => findCapability(d.capabilities, 'OnOff')?.on)
  const online = devices.filter(d => d.health?.reachability === 'online').length
  const temps = devices.map(d => findCapability(d.capabilities, 'Temperature')?.celsius).filter((t): t is number => t !== undefined)
  const avgTemp = temps.length ? (temps.reduce((a, b) => a + b, 0) / temps.length).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' °C' : '–'

  const command = (device: Device) => {
    const current = controlState(device)
    if (current === undefined) return
    if (device.category === 'light') toggle(device.id, current)
    else setOverrides(previous => new Map(previous).set(device.id, !current))
  }

  const active = floor.rooms.filter(room => byRoom.has(room.id))
  const inactive = floor.rooms.filter(room => !byRoom.has(room.id))
  const rooms = active.map(({ id, name }) => ({ id, name, items: byRoom.get(id)! }))
  if (unassigned.length) rooms.push({ id: 'unassigned', name: 'Ohne Raum', items: unassigned })
  const filter = rooms.some(room => room.id === selected) ? selected : ''
  function focusRoom(id: string) {
    setSelected(id)
    roomPicker.current?.focus({ preventScroll: true })
    roomPicker.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <>
      <div className="sim-readings">
        <Reading icon={<Cpu size={15} />} label="Geräte online" value={String(online)} sub={'von ' + devices.length} />
        <Reading icon={<Lightbulb size={15} />} label="Lichter an" value={String(lit.length)} sub={'von ' + lights.length} />
        <Reading icon={<Thermometer size={15} />} label="Temperatur" value={avgTemp} sub={temps.length ? temps.length + (temps.length === 1 ? ' Messwert' : ' Messwerte') : 'Keine Messwerte'} />
        <Reading icon={<Zap size={15} />} label="Leistung" value={power + ' W'}><Sparkline key={floor.id} power={power} tick={tick} /></Reading>
      </div>
      <div className="sim-layout">
        <div className="sim-map">
          {floor.rooms.length > 0 && (
            <LiveFloorplan rooms={floor.rooms} walls={floor.walls} extent={floor.extent} byRoom={byRoom} onCommand={command}>
              {floor.rooms.map(room => (
                <RoomSwitches key={room.id} room={room} devices={byRoom.get(room.id) ?? []}
                  width={floor.extent.width} selected={filter === room.id} focusRoom={rooms.length > 1 ? focusRoom : undefined}
                  command={device => {
                    if (filter && filter !== room.id) setSelected(room.id)
                    command(device)
                  }} />
              ))}
            </LiveFloorplan>
          )}
          <p>{!floor.rooms.length ? 'Zeichne in der 2D-Ansicht einen geschlossenen Raum.'
            : !devices.length ? 'Über „Hinzufügen“ kannst du Geräte im Grundriss platzieren.'
            : rooms.length > 1 ? 'Tippe auf einen Raumnamen, um seine Geräte zu sehen. Die Symbole schalten nur die Simulation.'
            : 'Die Symbole schalten nur die Simulation.'}</p>
        </div>
        <div className="sim-rooms">
          {(rooms.length > 1 || lights.length > 0) && <div className="sim-filter">
            {rooms.length > 1 && <label>
              <LayoutGrid size={16} aria-hidden />
              <select aria-label="Geräte nach Raum" ref={roomPicker} value={filter}
                onKeyDown={event => event.stopPropagation()} onChange={event => setSelected(event.currentTarget.value)}>
                <option value="">Alle Räume</option>
                {rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
              </select>
            </label>}
            <FloorLights controls={lighting} all={lights.map(d => d.id)} lit={lit.map(d => d.id)} />
          </div>}
          {rooms.filter(room => !filter || room.id === filter).map(room => (
            <RoomDevices key={room.id} name={room.name} devices={room.items} command={command} dim={dim} />
          ))}
          {!filter && inactive.length > 0 && <p><Wifi size={16} />Noch ohne Geräte · {inactive.map(room => room.name).join(', ')}</p>}
        </div>
      </div>
    </>
  )
}

function controlState(device: Device) {
  return findCapability(device.capabilities, 'OnOff')?.on ?? findCapability(device.capabilities, 'Lock')?.locked
}

function deviceIcon(device: Device) {
  const locked = findCapability(device.capabilities, 'Lock')?.locked
  if (locked !== undefined) return locked ? Lock : LockOpen
  if (device.category === 'light') return Lightbulb
  return device.category === 'speaker' ? Speaker : Power
}

// The plan uses centimetres as its SVG units. Scale the controls to the floor,
// then fit each cluster into the available room. The list below remains the
// keyboard-accessible alternative for very small or irregular rooms.
function RoomSwitches({ room, devices, width, command, focusRoom, selected }: {
  selected: boolean; focusRoom?: (id: string) => void
  room: Room; devices: Device[]; width: number; command: (device: Device) => void
}) {
  if (room.polygon.length < 3) return null
  const xs = room.polygon.map(p => p.x), ys = room.polygon.map(p => p.y)
  const left = Math.min(...xs), top = Math.min(...ys)
  const w = Math.max(...xs) - left, h = Math.max(...ys) - top
  const controls = devices.filter(device => controlState(device) !== undefined)
  const interactive = !!devices.length && !!focusRoom
  const size = Math.min(width * .059, h * .41, w * .84 / (controls.length || 1))
  const font = Math.min(width * .027, h * .22, w * 1.45 / (room.name.length || 1))
  if (size <= 0 || font <= 0) return null
  return (
    <g transform={`translate(${left + w / 2} ${top + h / 2})`}>
      <text textAnchor="middle" y={controls.length ? -size * .4 : font * .3}
        className={interactive ? 'sim-room-link' : undefined}
        fontSize={font} fontWeight={550} fill={selected ? '#f5d894' : '#fff9ee'}
        role={interactive ? 'button' : undefined} tabIndex={interactive ? 0 : undefined}
        aria-label={interactive ? 'Geräte anzeigen · ' + room.name : undefined}
        onClick={() => interactive && focusRoom(room.id)}
        onKeyDown={event => {
          if (interactive && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            event.stopPropagation()
            if (!event.repeat) focusRoom(room.id)
          }
        }}>{room.name}</text>
      {controls.map((device, index) => {
        const Icon = deviceIcon(device)
        const x = (index - (controls.length - 1) / 2) * size
        const active = controlState(device)
        return (
          <g key={device.id} className="sim-marker" transform={`translate(${x} ${size * .35})`}
            onClick={() => command(device)} aria-hidden>
            <title>{device.name}</title>
            <circle r={size * .5} fill="transparent" />
            <circle r={size * .405} fill={active ? '#f5d894' : '#212630'}
              stroke={active ? '#ffebcd' : '#868e9a'} strokeWidth={size * .021} />
            <Icon x={-size * .245} y={-size * .245} size={size * .49} color={active ? '#493711' : '#f8f6ea'} />
          </g>
        )
      })}
    </g>
  )
}

function RoomDevices({ name, devices, command, dim }: {
  name: string; devices: Device[]; command: (device: Device) => void; dim: (id: string, value: number) => void
}) {
  const state = deriveRoomLiveState(devices)
  const passive = devices.filter(device => controlState(device) === undefined)
  const motionSensor = devices.some(device => findCapability(device.capabilities, 'Motion'))
  const controls = devices.filter(device => controlState(device) !== undefined)
  return (
    <section className="sim-room">
      <div className="sim-name">
        <strong>{name}</strong>
        <small>{devices.length} {devices.length === 1 ? 'Gerät' : 'Geräte'}</small>
      </div>
      <div className="sim-values">
        {state.lightTotal > 0 && <span><Lightbulb size={15} />{state.lightsOn}/{state.lightTotal} an</span>}
        {state.brightness !== undefined && <span>{state.brightness} %</span>}
        {state.temperature !== undefined && <span><Thermometer size={15} />{state.temperature.toLocaleString('de-DE')} °C</span>}
        {state.humidity !== undefined && <span><Droplets size={15} />{state.humidity} %</span>}
        {state.energyW !== undefined && <span><Zap size={15} />{state.energyW} W</span>}
        {motionSensor && <span><Radar size={15} />{state.motion ? 'Bewegung erkannt' : 'Keine Bewegung'}</span>}
      </div>
      {passive.length > 0 && <small className="sim-passive">{passive.map(d => d.name).join(' · ')}</small>}
      {controls.length > 0 && <div className="sim-switches">
        {controls.map(device => {
          const locked = findCapability(device.capabilities, 'Lock')?.locked
          const enabled = controlState(device)
          const Icon = deviceIcon(device)
          const light = findCapability(device.capabilities, 'Brightness')
          const percent = enabled ? light?.percent ?? 0 : 0
          const label = name + ' · ' + device.name
          return (
            <div key={device.id} className="sim-device" data-on={enabled}>
              <button role="switch" aria-checked={enabled}
                aria-label={label + (locked === undefined ? '' : ' verriegelt')}
                onClick={() => command(device)} onKeyDown={event => { if (event.key === ' ') event.stopPropagation() }}>
                <Icon size={16} /><span>{device.name}</span>
                <b>{locked !== undefined ? locked ? 'Verriegelt' : 'Entriegelt' : enabled ? 'An' : 'Aus'}</b>
              </button>
              {light && <label>
                <Sun size={15} aria-hidden />
                <input type="range" min="0" max="100" value={percent}
                  aria-label={'Helligkeit ' + label} aria-valuetext={percent + ' Prozent'}
                  onKeyDown={event => event.stopPropagation()}
                  onChange={event => dim(device.id, event.currentTarget.valueAsNumber)} />
                <span>{percent} %</span>
              </label>}
            </div>
          )
        })}
      </div>}
    </section>
  )
}
