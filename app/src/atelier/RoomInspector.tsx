/**
 * Raum-Leiste im 2D-Editor (Claude, Runde 7–9 — EPIC E3 nach Nicos Zielbild).
 *
 * Aufbau wie im Mockup: Name, Fläche; Boden, Wände, Decke als Materialzeilen mit Kachel,
 * Auswahlliste (▾, direkt hier wählen) und Stift (große Material-Leiste); aufklappbar Maße,
 * Objekte, Raumklima, Smart Home (Hauptschalter + Beleuchtung, Heizung, Beschattung);
 * unten „In 3D ansehen".
 *
 * Alles wirkt: Licht schaltet Decken-/Lichtleisten-/Möbelleuchten des Raums in 3D und im
 * Fotoplan (`room.lightsOff`) und `on` der Leuchten in der aktiven Szene; Heizung schaltet die
 * Klimageräte des Raums (`on`, Solltemperatur), Beschattung die Behänge (Position 0/100).
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { X, ArrowRight, Blinds, ChevronDown, ChevronRight, Lightbulb, LayoutPanelTop, Minus, MoreVertical, Pencil, Plus, Thermometer, Trash2 } from 'lucide-react'
import type { DeviceModeState, Floor, PlacedDevice, Point, Room } from '@/types'
import { MATERIALS } from '@/data/materials'
import { FURNITURE } from '@/data/furniture'
import { DEVICES } from '@/data/devices'
import { pointInPolygon } from '@/lib/utils'
import { usePlanStore } from '@/store/usePlanStore'

const FMT = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const FMT2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const DEV_CAT = new Map(DEVICES.map((d) => [d.id, d.category] as const))
const CAT_DE: Record<string, string> = { wood: 'Holz', plaster: 'Putz', tile: 'Fliese', stone: 'Naturstein', concrete: 'Beton', carpet: 'Teppich', vinyl: 'Vinyl', paint: 'Farbe', metal: 'Metall', brick: 'Klinker', glass: 'Glas' }
export function areaM2(pts: Point[]) {
  let a = 0
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y }
  return Math.abs(a) / 2 / 10000
}
function perimeterM(pts: Point[]) {
  let l = 0
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; l += Math.hypot(q.x - p.x, q.y - p.y) }
  return l / 100
}
// Small colour maps from the same procedural texture generators as the model.
const samples: Record<string,string> = {
  'floor-oak-parquet':'parquet','floor-walnut-parquet':'walnut','floor-oak-herringbone':'herringbone',
  'floor-vinyl-light':'vinylLight','floor-vinyl-dark':'vinylDark','floor-slate':'slate',
  'floor-carpet-warm':'carpet','floor-concrete':'concrete','wall-concrete':'concrete',
  'wall-wallpaper':'wallpaper','wall-plaster':'plaster','ceiling-plaster':'plaster',
}
export function swatch(id?: string): CSSProperties {
  const m = MATERIALS.find((x) => x.id === id)
  const c = m?.color ?? '#d9d4ca'
  if(id&&samples[id])return {backgroundColor:c,backgroundImage:'url(/atelier/samples/'+samples[id]+'.webp)',backgroundSize:'cover',backgroundPosition:'center'}
  const line = 'rgba(0,0,0,.16)'
  const pat = m?.pattern === 'planks' ? `repeating-linear-gradient(0deg, transparent 0 9px, ${line} 9px 10px)`
    : m?.pattern === 'tiles' ? `repeating-linear-gradient(0deg, transparent 0 13px, ${line} 13px 14px), repeating-linear-gradient(90deg, transparent 0 13px, ${line} 13px 14px)`
    : 'none'
  return { background: `${pat === 'none' ? '' : pat + ', '}${c}` }
}

export type MaterialTab = 'floor' | 'wall' | 'ceiling'
const FIELD: Record<MaterialTab, 'floorMaterialId' | 'wallMaterialId' | 'ceilingMaterialId'> = { floor: 'floorMaterialId', wall: 'wallMaterialId', ceiling: 'ceilingMaterialId' }
const DEFAULT: Record<MaterialTab, string> = { floor: 'floor-oak-parquet', wall: 'wall-plaster', ceiling: 'ceiling-white' }

/** Materialzeile: Kachel, Name + Art, ▾ öffnet die Auswahl direkt hier, Stift die große Leiste. */
function MatRow({ tab, room, onPick, onEdit }: { tab: MaterialTab; room: Room; onPick: (tab: MaterialTab, id: string) => void; onEdit: (tab: MaterialTab) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('pointerdown', off)
    return () => window.removeEventListener('pointerdown', off)
  }, [open])
  const id = room[FIELD[tab]] ?? DEFAULT[tab]
  const m = MATERIALS.find((x) => x.id === id)
  const list = MATERIALS.filter((x) => x.surfaces.includes(tab))
  return (
    <div className="at-insp-matrow" ref={box}>
      <button className="at-insp-matsel" aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen((v) => !v)} title="Material wählen">
        <i style={swatch(id)} /><span><b>{m?.name ?? '—'}</b><small>{CAT_DE[m?.category ?? ''] ?? 'Material'}{m?.pattern && m.pattern !== 'smooth' ? ` · ${m.pattern === 'planks' ? 'Dielen' : m.pattern === 'tiles' ? 'Fliesen' : m.pattern}` : ''}</small></span><ChevronDown size={15} />
      </button>
      <button className="at-insp-edit" aria-label="Große Materialauswahl öffnen" title="Alle Materialien" onClick={() => onEdit(tab)}><Pencil size={15} /></button>
      {open && (
        <ul className="at-insp-menu" role="listbox">
          {list.map((x) => (
            <li key={x.id}><button role="option" aria-selected={x.id === id} onClick={() => { onPick(tab, x.id); setOpen(false) }}><i style={swatch(x.id)} />{x.name}</button></li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Fold({ title, icon, open, onToggle, right, children }: { title: string; icon?: ReactNode; open: boolean; onToggle: () => void; right?: ReactNode; children?: ReactNode }) {
  return (
    <div className="at-insp-fold">
      <div className="at-insp-foldh">
        <button aria-expanded={open} onClick={onToggle}>{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}{icon}<span>{title}</span></button>
        {right}
      </div>
      {open && <div className="at-insp-foldb">{children}</div>}
    </div>
  )
}
function Switch({ on, label, onClick, disabled }: { on: boolean; label: string; onClick: () => void; disabled?: boolean }) {
  return <button role="switch" aria-checked={on} aria-label={label} className="at-switch" onClick={onClick} disabled={disabled}><i /></button>
}

export function RoomInspector({ floor, roomId, onMaterial, onRename, onClose, onOpen3D }: {
  floor: Floor; roomId: string; onMaterial: (tab: MaterialTab) => void; onRename: (name: string) => void; onClose: () => void; onOpen3D: () => void
}) {
  const room = floor.rooms.find((r) => r.id === roomId)
  const mode = usePlanStore((s) => s.doc?.activeModeKey ?? 'auto')
  const modeName = usePlanStore((s) => s.doc?.modes.find((m) => m.key === s.doc?.activeModeKey)?.name)
  const updateDoc = usePlanStore((s) => s.updateDoc)
  const [name, setName] = useState(room?.name ?? '')
  const [menu, setMenu] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({ masse: false, objekte: false, klima: true, smart: true })
  const flip = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }))
  useEffect(() => { setName(room?.name ?? ''); setMenu(false) }, [room?.id, room?.name])
  const info = useMemo(() => {
    if (!room) return null
    const inRoom = (d: { position: Point; roomId?: string }) => d.roomId === room.id || pointInPolygon(d.position, room.polygon)
    const counts = new Map<string, number>()
    for (const f of floor.furniture) {
      if (f.hidden || !inRoom(f)) continue
      const n = FURNITURE.find((x) => x.id === f.furnitureId)?.name ?? f.furnitureId
      counts.set(n, (counts.get(n) ?? 0) + 1)
    }
    const devs = (c: string) => floor.devices.filter((d) => inRoom(d) && DEV_CAT.get(d.deviceId) === c)
    const climate = devs('climate')
    const temps = climate.map((d) => Number(d.modeState?.[mode]?.temperature)).filter((t) => Number.isFinite(t))
    const blinds = devs('blind')
    const xs = room.polygon.map((p) => p.x), ys = room.polygon.map((p) => p.y)
    return {
      area: areaM2(room.polygon), per: perimeterM(room.polygon), bw: (Math.max(...xs) - Math.min(...xs)) / 100, bd: (Math.max(...ys) - Math.min(...ys)) / 100,
      items: [...counts.entries()], lights: devs('light'), climate, blinds,
      temp: temps.length ? temps[0] : 21,
      heat: climate.length > 0 && climate.some((d) => d.modeState?.[mode]?.on !== false),
      shut: blinds.length > 0 && blinds.every((d) => Number(d.modeState?.[mode]?.position ?? 100) <= 0),
    }
  }, [floor, room, mode])
  if (!room || !info) return null
  const commit = () => { const v = name.trim(); if (v && v !== room.name) onRename(v); else setName(room.name) }
  const total = info.items.reduce((s, [, n]) => s + n, 0)
  const lightOn = !room.lightsOff

  /** Szenenwert der Geräte im Raum setzen (und optional am Raum selbst). */
  function scene(devs: PlacedDevice[], patch: DeviceModeState, roomPatch?: (r: Room) => void) {
    const ids = new Set(devs.map((d) => d.id))
    updateDoc((doc) => {
      const f = doc.floors.find((x) => x.id === floor.id)
      if (!f) return
      for (const d of f.devices) {
        if (!ids.has(d.id)) continue
        d.modeState = { ...(d.modeState ?? {}), [mode]: { ...(d.modeState?.[mode] ?? {}), ...patch } }
      }
      const r = f.rooms.find((x) => x.id === roomId)
      if (r && roomPatch) roomPatch(r)
    })
  }
  const setLight = (on: boolean) => scene(info.lights, { on }, (r) => { if (on) delete r.lightsOff; else r.lightsOff = true })
  const setHeat = (on: boolean) => scene(info.climate, { on })
  const setTemp = (t: number) => scene(info.climate, { on: true, temperature: Math.round(Math.min(28, Math.max(14, t)) * 2) / 2 })
  const setShut = (shut: boolean) => scene(info.blinds, { position: shut ? 0 : 100 })
  const allOn = lightOn && (info.climate.length === 0 || info.heat)
  const master = (on: boolean) => { setLight(on); if (info.climate.length) setHeat(on) }
  const pick = (tab: MaterialTab, id: string) => updateDoc((doc) => {
    const f = doc.floors.find((x) => x.id === floor.id)
    const r = f?.rooms.find((x) => x.id === roomId)
    if (!f || !r) return
    r[FIELD[tab]] = id
    if (tab === 'wall') for (const w of f.walls) if (r.polygon.some((p) => (Math.abs(p.x - w.a.x) < 1 && Math.abs(p.y - w.a.y) < 1))) w.materialId = id
  })
  const remove = () => updateDoc((doc) => { const f = doc.floors.find((x) => x.id === floor.id); if (f) f.rooms = f.rooms.filter((r) => r.id !== roomId) })

  return (
    <aside className="at-inspector v3" aria-label={`Raum ${room.name}`}>
      <header>
        <span className="at-insp-title"><LayoutPanelTop size={17} />Raum</span>
        <span className="at-insp-more">
          <button aria-label="Raum-Menü" aria-expanded={menu} onClick={() => setMenu((v) => !v)}><MoreVertical size={17} /></button>
          {menu && <span className="at-insp-moremenu">
            <button onClick={() => { setMenu(false); onClose() }}>Leiste schließen</button>
            <button className="danger" onClick={() => { setMenu(false); remove(); onClose() }}><Trash2 size={14} />Raum löschen (Wände bleiben)</button>
          </span>}
        </span>
        <button aria-label="Raumeigenschaften schließen" onClick={onClose}><X size={17}/></button>
      </header>
      <label className="at-insp-row"><span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
      </label>
      <div className="at-insp-row"><span>Fläche</span><b>{FMT.format(info.area)} m²</b></div>
      <p className="at-insp-sub">Boden</p>
      <MatRow tab="floor" room={room} onPick={pick} onEdit={onMaterial} />
      <p className="at-insp-sub">Wände</p>
      <MatRow tab="wall" room={room} onPick={pick} onEdit={onMaterial} />
      <p className="at-insp-sub">Decke</p>
      <MatRow tab="ceiling" room={room} onPick={pick} onEdit={onMaterial} />
      <div className="at-insp-folds">
        <Fold title="Maße" open={open.masse} onToggle={() => flip('masse')}>
          <dl><dt>Breite × Tiefe</dt><dd>{FMT2.format(info.bw)} × {FMT2.format(info.bd)} m</dd><dt>Umfang</dt><dd>{FMT2.format(info.per)} m</dd><dt>Raumhöhe</dt><dd>2,50 m</dd><dt>Volumen</dt><dd>{FMT.format(info.area * 2.5)} m³</dd></dl>
        </Fold>
        <Fold title={`Objekte (${total})`} open={open.objekte} onToggle={() => flip('objekte')}>
          {total ? <ul>{info.items.map(([n, k]) => <li key={n}>{k > 1 ? `${k} × ` : ''}{n}</li>)}</ul> : <p>Noch keine Möbel — aus der Bibliothek hineinziehen.</p>}
        </Fold>
        <Fold title="Raumklima" open={open.klima} onToggle={() => flip('klima')}>
          {info.climate.length ? (
            <div className="at-insp-line"><Thermometer size={15} /><span>Solltemperatur</span>
              <span className="at-stepper">
                <button aria-label="Solltemperatur senken" onClick={() => setTemp(info.temp - 0.5)}><Minus size={13} /></button>
                <b>{FMT.format(info.temp)} °C</b>
                <button aria-label="Solltemperatur erhöhen" onClick={() => setTemp(info.temp + 0.5)}><Plus size={13} /></button>
              </span>
            </div>
          ) : <p>Kein Thermostat in diesem Raum. Aus „Smart Home" in der Bibliothek hineinziehen.</p>}
        </Fold>
        <Fold title="Smart Home" open={open.smart} onToggle={() => flip('smart')} right={<Switch on={allOn} label={`Smart Home in ${room.name} ${allOn ? 'ausschalten' : 'einschalten'}`} onClick={() => master(!allOn)} />}>
          {modeName && <p className="at-insp-scene">Szene „{modeName}"</p>}
          <div className="at-insp-line"><Lightbulb size={15} /><span>Beleuchtung{info.lights.length ? ` · ${info.lights.length}` : ''}</span><Switch on={lightOn} label={`Licht in ${room.name} ${lightOn ? 'ausschalten' : 'einschalten'}`} onClick={() => setLight(!lightOn)} /></div>
          <div className="at-insp-line" data-off={!info.climate.length}><Thermometer size={15} /><span>Heizung{info.climate.length ? ` · ${info.climate.length}` : ' · keine'}</span><Switch on={info.heat} label="Heizung schalten" disabled={!info.climate.length} onClick={() => setHeat(!info.heat)} /></div>
          <div className="at-insp-line" data-off={!info.blinds.length}><Blinds size={15} /><span>Beschattung{info.blinds.length ? ` · ${info.blinds.length}` : ' · keine'}</span><Switch on={info.shut} label={info.shut ? 'Beschattung öffnen' : 'Beschattung schließen'} disabled={!info.blinds.length} onClick={() => setShut(!info.shut)} /></div>
        </Fold>
      </div>
      <button className="at-insp-cta" onClick={onOpen3D}>In 3D ansehen <ArrowRight size={16} /></button>
    </aside>
  )
}
