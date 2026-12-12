import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Cpu, Lightbulb, Thermometer, Zap, Radar, Lock, LockOpen, Droplets, Wifi,
  Layers, Power, Speaker,
} from 'lucide-react'
import { usePlanStore } from '@/store/usePlanStore'
import { simulationDevices } from '@/atelier/smartHomeModel'
import { OMEGA_MODES } from '@/lib/constants'
import { deriveRoomLiveState } from '@/twin/binding'
import { findCapability, type Device, type Capability } from '@/domain'
import { LiveFloorplan } from '@/components/connectors/LiveFloorplan'
import type { Floor, ModeKey } from '@/types'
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
function simulate(d: Device, tick: number, override?: boolean): Device {
  const seed = hashNum(d.id)
  const on = override ?? findCapability(d.capabilities, 'OnOff')?.on
  const caps: Capability[] = d.capabilities.map((c): Capability => {
    switch (c.kind) {
      case 'OnOff': return override === undefined ? c : { ...c, on: override }
      case 'Lock': return override === undefined ? c : { ...c, locked: override }
      case 'Brightness': return override && !c.percent ? { ...c, percent: 60 } : c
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

function Sparkline({ power }: { power: number }) {
  const [data, setData] = useState<number[]>([])
  useEffect(() => { setData(history => [...history.slice(-47), power]) }, [power])
  const max = Math.max(...data, 1)
  const points = data.map((value, i) => (i + 48 - data.length) * 2 + ',' + (30 - value / max * 28)).join(' ')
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
        {/* Manual changes expire on scene or floor changes. An old manual
            override must never mask the next scene's target. */}
        <Simulation key={JSON.stringify([doc.id, floor.id, mode])} floor={floor} mode={mode} />
      </div>
    </div>
  )
}

function Simulation({ floor, mode }: { floor: Floor; mode: ModeKey }) {
  const [tick, setTick] = useState(0)
  const [overrides, setOverrides] = useState(() => new Map<string, boolean>())

  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) setTick(value => value + 1)
    }, 2000)
    return () => clearInterval(timer)
  }, [])

  const base = useMemo(() => simulationDevices(floor, mode), [floor, mode])
  const devices = useMemo(() => base.map(d => simulate(d, tick, overrides.get(d.id))), [base, tick, overrides])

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
  const lightsOn = lights.filter(d => findCapability(d.capabilities, 'OnOff')?.on).length
  const online = devices.filter(d => d.health?.reachability === 'online').length
  const temps = devices.map(d => findCapability(d.capabilities, 'Temperature')?.celsius).filter((t): t is number => t !== undefined)
  const avgTemp = temps.length ? (temps.reduce((a, b) => a + b, 0) / temps.length).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' °C' : '–'
  const anyMotion = devices.some(d => findCapability(d.capabilities, 'Motion')?.detected)

  const command = (device: Device) => {
    const current = controlState(device)
    if (current !== undefined) setOverrides(previous => new Map(previous).set(device.id, !current))
  }

  const active = floor.rooms.filter(room => byRoom.has(room.id))
  const inactive = floor.rooms.filter(room => !byRoom.has(room.id))

  return (
    <>
      <div className="sim-readings">
        <Reading icon={<Cpu size={15} />} label="Geräte online" value={String(online)} sub={'von ' + devices.length} />
        <Reading icon={<Lightbulb size={15} />} label="Lichter an" value={String(lightsOn)} sub={'von ' + lights.length} />
        <Reading icon={<Thermometer size={15} />} label="Ø Temperatur" value={avgTemp} sub={anyMotion ? 'Bewegung erkannt' : 'Keine Bewegung'} />
        <Reading icon={<Zap size={15} />} label="Leistung" value={power + ' W'}><Sparkline power={power} /></Reading>
      </div>
      <div className="sim-layout">
        <div className="sim-map">
          {floor.rooms.length > 0 && <LiveFloorplan rooms={floor.rooms} walls={floor.walls} extent={floor.extent} byRoom={byRoom} onCommand={command} />}
          <p>{!floor.rooms.length ? 'Zeichne in der 2D-Ansicht einen geschlossenen Raum.'
            : !devices.length ? 'Über „Hinzufügen“ kannst du Geräte im Grundriss platzieren.'
            : 'Tippe auf ein Gerät, um es hier auszuprobieren. Die Simulation sendet keine Befehle.'}</p>
        </div>
        <div className="sim-rooms">
          {active.map(room => <RoomDevices key={room.id} name={room.name} devices={byRoom.get(room.id)!} command={command} />)}
          {unassigned.length > 0 && <RoomDevices name="Ohne Raum" devices={unassigned} command={command} />}
          {inactive.length > 0 && <p><Wifi size={16} />Noch ohne Geräte · {inactive.map(room => room.name).join(', ')}</p>}
        </div>
      </div>
    </>
  )
}

function controlState(device: Device) {
  return findCapability(device.capabilities, 'OnOff')?.on ?? findCapability(device.capabilities, 'Lock')?.locked
}

function RoomDevices({ name, devices, command }: { name: string; devices: Device[]; command: (device: Device) => void }) {
  const state = deriveRoomLiveState(devices)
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
        {state.motion && <span><Radar size={15} />Bewegung</span>}
      </div>
      {controls.length > 0 && <div className="sim-switches">
        {controls.map(device => {
          const locked = findCapability(device.capabilities, 'Lock')?.locked
          const enabled = controlState(device)
          const Icon = locked !== undefined ? (locked ? Lock : LockOpen)
            : device.category === 'light' ? Lightbulb : device.category === 'speaker' ? Speaker : Power
          return (
            <button key={device.id} role="switch" aria-checked={enabled}
              aria-label={name + ' · ' + device.name + (locked === undefined ? '' : ' verriegelt')}
              onClick={() => command(device)} onKeyDown={event => { if (event.key === ' ') event.stopPropagation() }}>
              <Icon size={16} /><span>{device.name}</span>
              <b>{locked !== undefined ? locked ? 'Verriegelt' : 'Entriegelt' : enabled ? 'An' : 'Aus'}</b>
            </button>
          )
        })}
      </div>}
    </section>
  )
}
