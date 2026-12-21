import { useFilmRecovery } from './useFilmRecovery'
/**
 * PlanShowcase — „Grundriss im Bild“ auf der Startseite (Claude, Runde 7).
 *
 * Ein echter Entwurf aus OmegaAtelier (Vorlage „Bungalow 142 m²“) als Draufsicht
 * aus der Echtzeit-Engine; darüber liegen die Daten desselben Entwurfs als SVG:
 * Räume mit Fläche aus dem Polygon, Türen, Maßketten. Interaktiv sind Raumwahl,
 * Tageszeit als vierte Dimension, Licht/Heizung/Beschattung je Raum, 2D ⇄ 3D und
 * als zweiter Reiter der Rundgang — ein Ich-Perspektive-Film, dessen Standpunkt
 * live auf dem Grundriss mitläuft.
 *
 * Bilder: _claude/tools/plan-wk.cjs (Draufsicht, Schrägansicht, Rundgang) gegen
 * den Dev-Server. Herkunft und Maßstab: app/docs/ASSET-HERKUNFT.md.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, Blinds, Box, Footprints, Layers, Lightbulb, Map as MapIcon, Minus, Moon, Pause, Play,
  Plus, Ruler, Sun, Sunrise, Sunset, Thermometer,
} from 'lucide-react'
import { TEMPLATES } from '@/data/templates'
import { MATERIALS } from '@/data/materials'
import { FURNITURE } from '@/data/furniture'
import type { Point } from '@/types'
import { WALK } from './planShowcaseWalk'
import '@/styles/plan-showcase.css'

const DIR = '/marketing/plan/'
/** Draufsicht 1920 × 1320 px: Plan-cm → Bildpixel (aus plan-map.json, nach Zuschnitt). */
const MAP = { w: 1920, h: 1320, ox: 34.578, oy: 34.578, s: 1.27644 }
const PAD = 72
const VB = { w: MAP.w + PAD * 2, h: MAP.h + PAD * 2 }
const X = (cm: number) => PAD + MAP.ox + cm * MAP.s
const Y = (cm: number) => PAD + MAP.oy + cm * MAP.s

type Zeit = 'morgen' | 'tag' | 'abend' | 'nacht'
const ZEITEN: Array<{ id: Zeit; label: string; Icon: typeof Sun; licht: boolean }> = [
  { id: 'morgen', label: 'Morgen', Icon: Sunrise, licht: false },
  { id: 'tag', label: 'Mittag', Icon: Sun, licht: false },
  { id: 'abend', label: 'Abend', Icon: Sunset, licht: true },
  { id: 'nacht', label: 'Nacht', Icon: Moon, licht: true },
]
const planImg = (z: Zeit, an: boolean, w: number) => `${DIR}plan-${z}-${an ? 'an' : 'aus'}-${w}.webp`
const de = (n: number, d = 1) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d })

interface ShowRoom {
  id: string; name: string; pts: Point[]; area: number; label: Point
  floor: { name: string; swatch: string }; wall: string; ceiling: string
  items: Array<[string, number]>; temp: number
}
interface DoorArc { arc: string; leaf: string }

function polyArea(pts: Point[]) {
  let a = 0
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y }
  return Math.abs(a) / 2 / 10000
}
function inside(p: Point, pts: Point[]) {
  let c = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j]
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c
  }
  return c
}
const svgPts = (pts: Point[]) => pts.map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ')

const TEMP: Record<string, number> = { Bad: 23, Schlafen: 18.5, Gast: 19.5, WC: 20, Garderobe: 19, Flur: 20 }
const SWATCH: Record<string, string> = { 'floor-oak-herringbone': 'swatch-fischgraet.webp', 'floor-slate': 'swatch-schiefer.webp' }

function buildModel() {
  const plan = TEMPLATES.find((t) => t.id === 'house-bungalow')!.build()
  const f = plan.floors[0]
  const matName = (id?: string) => MATERIALS.find((m) => m.id === id)?.name ?? '—'
  const rooms: ShowRoom[] = f.rooms.map((r) => {
    const n = r.polygon.length
    const label = f.labels.find((l) => l.text === r.name)?.position
      ?? { x: r.polygon.reduce((s, p) => s + p.x, 0) / n, y: r.polygon.reduce((s, p) => s + p.y, 0) / n }
    const counts = new Map<string, number>()
    for (const it of f.furniture) {
      if (!inside(it.position, r.polygon)) continue
      const name = FURNITURE.find((x) => x.id === it.furnitureId)?.name ?? it.furnitureId
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    return {
      id: r.id, name: r.name, pts: r.polygon, area: polyArea(r.polygon), label,
      floor: { name: matName(r.floorMaterialId), swatch: SWATCH[r.floorMaterialId ?? ''] ?? '' },
      wall: matName(r.wallMaterialId), ceiling: matName(r.ceilingMaterialId),
      items: [...counts.entries()], temp: TEMP[r.name] ?? 21,
    }
  })
  // Türen: Anschlag am Anfang der Öffnung; das Blatt schlägt in den Raum, der
  // nicht der Flur ist — die Haustür nach innen.
  const doors: DoorArc[] = f.walls.filter((w) => w.subtype === 'door').map((w) => {
    const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), ux = (w.b.x - w.a.x) / len, uy = (w.b.y - w.a.y) / len
    const ow = w.openingWidth ?? 90, mx = (w.a.x + w.b.x) / 2, my = (w.a.y + w.b.y) / 2
    const nx = -uy, ny = ux
    const side = (k: number) => rooms.find((r) => inside({ x: mx + nx * 30 * k, y: my + ny * 30 * k }, r.pts))
    const A = side(1), B = side(-1)
    const s = !A ? -1 : B && A.name === 'Flur' ? -1 : 1
    const hx = mx - ux * ow / 2, hy = my - uy * ow / 2
    const cx = hx + ux * ow, cy = hy + uy * ow, ex = hx + nx * s * ow, ey = hy + ny * s * ow
    const sweep = ux * ny * s - uy * nx * s > 0 ? 1 : 0
    const r = ow * MAP.s
    return {
      arc: `M ${X(cx).toFixed(1)} ${Y(cy).toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 ${sweep} ${X(ex).toFixed(1)} ${Y(ey).toFixed(1)}`,
      leaf: `M ${X(hx).toFixed(1)} ${Y(hy).toFixed(1)} L ${X(ex).toFixed(1)} ${Y(ey).toFixed(1)}`,
    }
  })
  const W = f.extent.width, H = f.extent.height
  const uniq = (a: number[]) => [...new Set(a)].sort((p, q) => p - q)
  const chainX = uniq(f.walls.filter((w) => w.a.y === H && w.b.y === H).flatMap((w) => [w.a.x, w.b.x]))
  const chainY = uniq(f.walls.filter((w) => w.a.x === W && w.b.x === W).flatMap((w) => [w.a.y, w.b.y]))
  const total = rooms.reduce((s, r) => s + r.area, 0)
  return { rooms, doors, chainX, chainY, W, H, total, title: plan.title }
}

function useWide(query: string) {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query), on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return m
}

export function PlanShowcase() {
  const model = useMemo(buildModel, [])
  const { rooms, doors, chainX, chainY, W, H } = model
  const root = useRef<HTMLElement>(null)
  const narrow = useWide('(max-width: 900px)')
  const reduced = useWide('(prefers-reduced-motion: reduce)')
  const imgW = narrow ? 1280 : 1920
  const [tab, setTab] = useState<'planen' | 'rundgang'>('planen')
  const [departure, setDeparture] = useState<DOMRect | null>(null)
  const [view, setView] = useState<'2d' | '3d'>('2d')
  const [zeit, setZeit] = useState<Zeit>('tag')
  const [sel, setSel] = useState(() => rooms.find((r) => r.name.startsWith('Wohnen'))?.id ?? rooms[0].id)
  const [hover, setHover] = useState<string | null>(null)
  const [dims, setDims] = useState(true)
  const [zoom, setZoom] = useState(1)
  const [near, setNear] = useState(false)
  const [lightTouched, setLightTouched] = useState(false)
  const [light, setLight] = useState<Record<string, boolean>>(() => Object.fromEntries(rooms.map((r) => [r.id, false])))
  const [heat, setHeat] = useState<Record<string, boolean>>(() => Object.fromEntries(rooms.map((r) => [r.id, true])))
  const [shade, setShade] = useState<Record<string, boolean>>(() => Object.fromEntries(rooms.map((r) => [r.id, false])))
  const [seen, setSeen] = useState<Zeit[]>(['tag'])
  const room = rooms.find((r) => r.id === sel) ?? rooms[0]

  // Bilder erst laden, wenn der Abschnitt in die Nähe kommt
  useEffect(() => {
    const el = root.current
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return }
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setNear(true); io.disconnect() } }, { rootMargin: '600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  // Tageszeit wechseln: Automatik schaltet das Licht, solange niemand selbst geschaltet hat
  const pickZeit = (z: Zeit) => {
    setZeit(z)
    setSeen((s) => (s.includes(z) ? s : [...s, z]))
    if (!lightTouched) {
      const on = ZEITEN.find((x) => x.id === z)!.licht
      setLight(Object.fromEntries(rooms.map((r) => [r.id, on])))
    }
  }
  const toggle = (set: typeof setLight, id: string, mark?: boolean) => {
    if (mark) setLightTouched(true)
    set((s) => ({ ...s, [id]: !s[id] }))
  }
  const allLit = rooms.every((r) => light[r.id])
  const anyLit = rooms.some((r) => light[r.id])
  const onKey = (id: string) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(id) } }
  const iso = zeit === 'abend' || zeit === 'nacht' ? 'iso-abend-an' : 'iso-tag-aus'
  function chooseTab(next: typeof tab) {
    if (next === tab) return
    // Measure the furnished floor, excluding the surrounding dimension lines.
    const plan = view === '2d' && zoom === 1 && !reduced && root.current?.querySelector('.ps-paper')
    setDeparture(plan ? plan.getBoundingClientRect() : null)
    setTab(next)
  }

  return (
    <section ref={root} className="ps" id="vorfuehrung" aria-labelledby="ps-title">
      <div className="ps-head">
        <p className="lp-eyebrow"><i aria-hidden="true" />Interaktiver Grundriss</p>
        <h2 id="ps-title">Den Bungalow <em>erkunden.</em></h2>
        <p className="ps-lead">
          Wähle einen Raum, schalte das Licht ein oder starte den Rundgang. Im Editor kannst du den Bungalow danach selbst einrichten.
        </p>
      </div>

      <div className="ps-app" data-tab={tab}>
        <header className="ps-bar">
          <span className="ps-brand" aria-hidden="true">Ω <b>OmegaAtelier</b></span>
          <div className="ps-tabs" role="tablist" aria-label="Ansicht der Vorführung" onKeyDown={e => {
            if (e.altKey || e.ctrlKey || e.metaKey) return
            const next = e.key === 'Home' ? 'planen' : e.key === 'End' ? 'rundgang'
              : e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? (tab === 'planen' ? 'rundgang' : 'planen') : null
            if (!next) return
            e.preventDefault()
            chooseTab(next)
            e.currentTarget.querySelector<HTMLButtonElement>('#ps-tab-' + next)?.focus()
          }}>
            <button id="ps-tab-planen" role="tab" aria-controls="ps-panel" aria-selected={tab === 'planen'} tabIndex={tab === 'planen' ? 0 : -1} onClick={() => chooseTab('planen')}><Layers size={15} /> Planen</button>
            <button id="ps-tab-rundgang" role="tab" aria-controls="ps-panel" aria-selected={tab === 'rundgang'} tabIndex={tab === 'rundgang' ? 0 : -1} onClick={() => chooseTab('rundgang')}><Footprints size={15} /> Rundgang</button>
          </div>
          <span className="ps-saved"><i aria-hidden="true" /> {model.title}</span>
        </header>

        {tab === 'planen' ? (
          <div className="ps-work" id="ps-panel" role="tabpanel" aria-labelledby="ps-tab-planen">
            <aside className="ps-rooms" aria-label="Räume">
              <p className="ps-cap">Räume <span>{de(model.total)} m²</span></p>
              <ul>
                {rooms.map((r) => (
                  <li key={r.id}>
                    <button aria-pressed={r.id === sel} onClick={() => setSel(r.id)} onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover(null)}>
                      <span>{r.name}</span><span>{de(r.area)} m²</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="ps-note">Flächen aus den Raumpolygonen (Achsmaß), wie im Editor.</p>
            </aside>

            <div className="ps-stage">
              <div className="ps-tools" role="toolbar" aria-label="Darstellung">
                <div className="ps-seg" role="radiogroup" aria-label="Tageszeit">
                  {ZEITEN.map(({ id, label, Icon }) => (
                    <button key={id} role="radio" aria-checked={zeit === id} onClick={() => pickZeit(id)} title={label}>
                      <Icon size={15} /><span>{label}</span>
                    </button>
                  ))}
                </div>
                <div className="ps-tools-right">
                  <button className="ps-icon" aria-pressed={dims} onClick={() => setDims((d) => !d)} title="Maße ein-/ausblenden"><Ruler size={16} /></button>
                  <button className="ps-icon" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} disabled={zoom <= 1} aria-label="Verkleinern"><Minus size={16} /></button>
                  <span className="ps-zoom" aria-live="polite">{Math.round(zoom * 100)} %</span>
                  <button className="ps-icon" onClick={() => setZoom((z) => Math.min(2.5, z + 0.5))} disabled={zoom >= 2.5} aria-label="Vergrößern"><Plus size={16} /></button>
                </div>
              </div>

              <div className="ps-canvas" data-view={view}>
                {view === '2d' ? (
                  <div className="ps-scroll">
                    <div className="ps-zoomer" style={{ width: `${zoom * 100}%` }}>
                      <svg viewBox={`0 0 ${VB.w} ${VB.h}`} className="ps-svg" role="group" aria-label={`Grundriss ${model.title}, ${rooms.length} Räume`}>
                        <defs>
                          {rooms.map((r) => <clipPath key={r.id} id={`ps-c-${r.id}`}><polygon points={svgPts(r.pts)} /></clipPath>)}
                          <radialGradient id="ps-heat"><stop offset="0" stopColor="#ff9a3c" stopOpacity=".34" /><stop offset="1" stopColor="#ff9a3c" stopOpacity="0" /></radialGradient>
                        </defs>
                        <rect x={PAD} y={PAD} width={MAP.w} height={MAP.h} className="ps-paper" />
                        {near && ZEITEN.filter((z) => seen.includes(z.id)).map((z) => (
                          <image key={z.id} href={planImg(z.id, allLit, imgW)} x={PAD} y={PAD} width={MAP.w} height={MAP.h}
                            className="ps-layer" style={{ opacity: zeit === z.id ? 1 : 0 }} preserveAspectRatio="none" />
                        ))}
                        {near && anyLit && !allLit && rooms.map((r) => (
                          <image key={r.id} href={planImg(zeit, true, imgW)} x={PAD} y={PAD} width={MAP.w} height={MAP.h}
                            clipPath={`url(#ps-c-${r.id})`} className="ps-layer" style={{ opacity: light[r.id] ? 1 : 0 }} preserveAspectRatio="none" />
                        ))}
                        {rooms.map((r) => (
                          <g key={r.id} clipPath={`url(#ps-c-${r.id})`} className="ps-fx">
                            <polygon points={svgPts(r.pts)} className="ps-shade" style={{ opacity: shade[r.id] ? 1 : 0 }} />
                            <circle cx={X(r.label.x)} cy={Y(r.label.y)} r={260} fill="url(#ps-heat)" style={{ opacity: heat[r.id] && (zeit === 'morgen' || zeit === 'nacht') ? 1 : 0 }} className="ps-heatfx" />
                          </g>
                        ))}
                        <g className="ps-doors" aria-hidden="true">
                          {doors.map((d, i) => <g key={i}><path d={d.arc} /><path d={d.leaf} /></g>)}
                        </g>
                        {dims && (
                          <g className="ps-dims" aria-hidden="true">
                            <Dim x1={X(0)} y1={PAD - 34} x2={X(W)} y2={PAD - 34} text={`${de(W / 100, 2)} m`} />
                            <Dim x1={PAD - 34} y1={Y(0)} x2={PAD - 34} y2={Y(H)} text={`${de(H / 100, 2)} m`} vertical />
                            {chainX.slice(1).map((x, i) => (
                              <Dim key={x} x1={X(chainX[i])} y1={VB.h - PAD + 34} x2={X(x)} y2={VB.h - PAD + 34} text={de((x - chainX[i]) / 100, 2)} small />
                            ))}
                            {chainY.slice(1).map((y, i) => (
                              <Dim key={y} x1={VB.w - PAD + 34} y1={Y(chainY[i])} x2={VB.w - PAD + 34} y2={Y(y)} text={de((y - chainY[i]) / 100, 2)} vertical small />
                            ))}
                          </g>
                        )}
                        {rooms.map((r) => (
                          <polygon key={r.id} points={svgPts(r.pts)} tabIndex={0} role="button"
                            aria-label={`${r.name}, ${de(r.area)} Quadratmeter`} aria-pressed={r.id === sel}
                            className={`ps-hit${r.id === sel ? ' is-sel' : ''}${r.id === hover ? ' is-hover' : ''}`}
                            onClick={() => setSel(r.id)} onKeyDown={onKey(r.id)}
                            onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover(null)} />
                        ))}
                        <g className="ps-labels" aria-hidden="true">
                          {rooms.map((r) => <RoomTag key={r.id} r={r} sel={r.id === sel} temp={heat[r.id] && (zeit === 'morgen' || zeit === 'nacht')} />)}
                        </g>
                      </svg>
                    </div>
                  </div>
                ) : (
                  <figure className="ps-iso">
                    {near && (
                      <img src={`${DIR}${iso}-${imgW}.webp`} alt={`Puppenhaus-Ansicht des ${model.title} in der Echtzeit-Engine`} loading="lazy" decoding="async" />
                    )}
                    <figcaption>Puppenhaus · Echtzeit-Engine · {zeit === 'abend' || zeit === 'nacht' ? 'Abend, Licht an' : 'Tageslicht'}</figcaption>
                  </figure>
                )}
                <div className="ps-switch" role="group" aria-label="2D oder 3D">
                  <button aria-pressed={view === '2d'} onClick={() => setView('2d')}><MapIcon size={15} /> 2D</button>
                  <button aria-pressed={view === '3d'} onClick={() => setView('3d')}><Box size={15} /> 3D</button>
                </div>
              </div>
            </div>

            <aside className="ps-panel" aria-label={`Raum: ${room.name}`} aria-live="polite">
              <p className="ps-cap">Raum</p>
              <dl className="ps-props">
                <div><dt>Name</dt><dd>{room.name}</dd></div>
                <div><dt>Fläche</dt><dd>{de(room.area)} m²</dd></div>
              </dl>
              <p className="ps-sub">Boden</p>
              <div className="ps-mat">
                {room.floor.swatch ? <img src={DIR + room.floor.swatch} alt="" width={44} height={44} loading="lazy" /> : <i className="ps-sw" />}
                <span>{room.floor.name}</span>
              </div>
              <p className="ps-sub">Wände · Decke</p>
              <div className="ps-mat"><i className="ps-sw is-wall" /><span>{room.wall} · {room.ceiling}</span></div>
              <details className="ps-objects">
                <summary>Objekte ({room.items.reduce((s, [, n]) => s + n, 0)})</summary>
                <ul>{room.items.map(([name, n]) => <li key={name}>{n > 1 ? `${n} × ` : ''}{name}</li>)}</ul>
              </details>
              <p className="ps-sub">Smart Home</p>
              <div className="ps-switches">
                <Switch icon={<Lightbulb size={16} />} label="Beleuchtung" on={light[room.id]} onToggle={() => toggle(setLight, room.id, true)} />
                <Switch icon={<Thermometer size={16} />} label={`Heizung · ${de(room.temp)} °C`} on={heat[room.id]} onToggle={() => toggle(setHeat, room.id)} />
                <Switch icon={<Blinds size={16} />} label="Beschattung" on={shade[room.id]} onToggle={() => toggle(setShade, room.id)} />
              </div>
              <p className="ps-note">{lightTouched ? 'Licht von Hand geschaltet.' : 'Automatik: Licht an ab Abend.'} Heizung zeigt sich als Wärmeschimmer am Morgen und in der Nacht.</p>
              <Link className="ps-cta" to="/app?vorlage=house-bungalow&ansicht=3d">In 3D und im Editor öffnen <ArrowRight size={16} /></Link>
            </aside>
          </div>
        ) : (
          <Rundgang reduced={reduced} narrow={narrow} departure={departure} floor={planImg(zeit, allLit, imgW)} />
        )}
      </div>
      <p className="ps-fine">
        Draufsicht, Puppenhaus und Rundgang sind Aufnahmen aus der OmegaAtelier-Engine (WebGL, im Browser) — nicht
        nachbearbeitet, kein KI-Bild. Tageszeit und Licht sind Varianten derselben Szene.
      </p>
    </section>
  )
}

function Dim({ x1, y1, x2, y2, text, vertical = false, small = false }: { x1: number; y1: number; x2: number; y2: number; text: string; vertical?: boolean; small?: boolean }) {
  const t = 9
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2
  return (
    <g className={small ? 'is-small' : undefined}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
      {vertical
        ? <><line x1={x1 - t} y1={y1} x2={x1 + t} y2={y1} /><line x1={x2 - t} y1={y2} x2={x2 + t} y2={y2} /></>
        : <><line x1={x1} y1={y1 - t} x2={x1} y2={y1 + t} /><line x1={x2} y1={y2 - t} x2={x2} y2={y2 + t} /></>}
      <text x={mx} y={my} transform={vertical ? `rotate(-90 ${mx} ${my})` : undefined} dy={-10} textAnchor="middle">{text}</text>
    </g>
  )
}

function RoomTag({ r, sel, temp }: { r: ShowRoom; sel: boolean; temp: boolean }) {
  const x = X(r.label.x), y = Y(r.label.y)
  const small = r.area < 6
  const w = Math.max(small ? 96 : 150, r.name.length * (small ? 13 : 17) + 36)
  const h = small ? 58 : 70
  return (
    <g className={`ps-tag${sel ? ' is-sel' : ''}${small ? ' is-small' : ''}`} transform={`translate(${x} ${y})`}>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={12} />
      <text y={small ? -6 : -8} textAnchor="middle" className="n">{r.name}</text>
      <text y={small ? 18 : 22} textAnchor="middle" className="a">{de(r.area)} m²{temp ? ` · ${de(r.temp)} °C` : ''}</text>
    </g>
  )
}

function Switch({ icon, label, on, onToggle }: { icon: ReactNode; label: string; on: boolean; onToggle: () => void }) {
  return (
    <button className="ps-sw-row" role="switch" aria-checked={on} onClick={onToggle}>
      {icon}<span>{label}</span><i aria-hidden="true" />
    </button>
  )
}

const route = WALK.pts.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`)
const clock = (frame: number) => '0:' + String(Math.floor(frame / WALK.fps)).padStart(2, '0')

/** The floor beneath the planning tools becomes the locator in the film. */
function Rundgang({ reduced, narrow, departure, floor }: {
  reduced: boolean; narrow: boolean; departure: DOMRect | null; floor: string
}) {
  const video = useRef<HTMLVideoElement>(null)
  const mini = useRef<SVGSVGElement>(null)
  const dot = useRef<SVGGElement>(null)
  const done = useRef<SVGPolylineElement>(null)
  const progress = useRef<HTMLInputElement>(null)
  const elapsed = useRef<HTMLSpanElement>(null)
  const [playing, setPlaying] = useState(false)
  const [painted, setPainted] = useState(false)
  const {events,failed,retry}=useFilmRecovery()
  const [chapter, setChapter] = useState(0)
  const auto = useRef(!reduced)
  const visible = useRef(false)
  // Keep the selected source stable across rotation, including mid-shot.
  const [size] = useState(() => narrow ? 960 : 1280)
  const poster = `${DIR}walk-poster-${size}.jpg`

  useLayoutEffect(() => {
    const card = mini.current
    if (!card || reduced || !departure || !card.animate) return
    const to = card.getBoundingClientRect()
    if (!to.width || !departure.width) return
    const x = departure.left - to.left, y = departure.top - to.top
    const motion = card.animate([
      { transform: `translate(${x}px, ${y}px) scale(${departure.width / to.width})` },
      { transform: 'translate(0, 0) scale(1)' },
    ], { duration: 840, easing: 'cubic-bezier(.65,0,.2,1)' })
    return () => motion.cancel()
  }, [departure, reduced])

  useEffect(() => {
    const v = video.current
    if (!v) return
    // First entrance is requested by choosing the tab. Leaving it is a pause,
    // never an instruction to play again on return.
    if (reduced) { auto.current = false; v.pause() }
    const enter = (inView: boolean) => {
      visible.current = inView
      if (!inView || document.hidden) { v.pause(); return }
      if (!auto.current) return
      auto.current = false
      void v.play().catch(() => setPlaying(false))
    }
    const hide = () => { if (document.hidden) v.pause() }
    document.addEventListener('visibilitychange', hide)
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => enter(entry.isIntersecting)) : null
    if (io) io.observe(v)
    else enter(true)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      io?.disconnect()
      v.pause()
    }
  }, [reduced])

  useEffect(() => {
    const v = video.current
    if (!v) return
    let frameId: number | undefined
    let last = -1, active = 0
    const sync = (time: number) => {
      const frame = Math.min(WALK.n - 1, Math.max(0, Math.floor(time * WALK.fps + .001)))
      const k = Math.min(WALK.pts.length - 1, Math.floor(frame / WALK.step))
      if (progress.current) {
        const input=progress.current
        input.value=String(frame)
        const stamp=clock(frame)
        if(elapsed.current&&elapsed.current.textContent!==stamp)elapsed.current.textContent=stamp
        input.setAttribute('aria-valuetext',stamp+' von '+clock(WALK.n))
      }
      const next = WALK.chapters.reduce((c, item, i) => frame >= item.frame ? i : c, 0)
      if (next !== active) { active = next; setChapter(next) }
      if (last === k) return
      last = k
      const [x, y, yaw] = WALK.pts[k]
      dot.current?.setAttribute('transform', `translate(${X(x)} ${Y(y)}) rotate(${-yaw * 180 / Math.PI})`)
      done.current?.setAttribute('points', route.slice(0, k + 1).join(' '))
    }
    const update = () => sync(v.currentTime)
    const queue = () => {
      if (v.paused || document.hidden || !visible.current || frameId !== undefined) return
      frameId = v.requestVideoFrameCallback((_, { mediaTime }) => {
        frameId = undefined
        sync(mediaTime)
        queue()
      })
    }
    const stop = () => {
      if (frameId !== undefined) v.cancelVideoFrameCallback(frameId)
      frameId = undefined
    }
    // Older engines supply timeupdate. Neither path needs an idle animation loop.
    if (typeof v.requestVideoFrameCallback === 'function') {
      v.addEventListener('playing', queue)
      v.addEventListener('pause', stop)
    } else v.addEventListener('timeupdate', update)
    v.addEventListener('seeked', update)
    update()
    return () => {
      stop()
      v.removeEventListener('playing', queue)
      v.removeEventListener('pause', stop)
      v.removeEventListener('timeupdate', update)
      v.removeEventListener('seeked', update)
    }
  }, [])

  const seek = (frame: number) => {
    const v = video.current
    if (!v) return
    auto.current = false
    v.currentTime = frame / WALK.fps + .01
  }
  const toggle = () => {
    const v = video.current
    if (!v) return
    auto.current = false
    if (v.paused) void v.play().catch(() => setPlaying(false))
    else v.pause()
  }
  return (
    <div className="ps-walk" id="ps-panel" role="tabpanel" aria-labelledby="ps-tab-rundgang">
      <div className="ps-film" style={{ backgroundImage: `url(${poster})` }}>
        <video ref={video} muted playsInline loop preload="metadata" poster={poster} data-painted={painted && !failed}
          {...events} onPlaying={() => { setPlaying(true); setPainted(true) }} onPause={e=>{events.onPause(e);setPlaying(false)}}
          onSeeked={() => setPainted(true)}
          aria-label="Rundgang durch den Bungalow in der Ich-Perspektive">
          <source src={`${DIR}walk-${size}.mp4`} type="video/mp4" />
          <source src={`${DIR}walk-${size}.webm`} type="video/webm" />
        </video>
        {failed ? <p className="ps-film-error" role="status">Rundgang unterbrochen. <button onClick={()=>{if(video.current)retry(video.current)}}>Erneut versuchen</button></p> : <>
          <button className="ps-play" onClick={toggle} aria-label={playing ? 'Rundgang anhalten' : 'Rundgang abspielen'}>
            {playing ? <Pause size={18} /> : <Play size={18} fill="currentColor" />}
          </button>
          <p className="ps-film-cap" key={chapter}>{WALK.chapters[chapter].label}</p>
          <div className="walk-track">
            <span ref={elapsed} aria-hidden>{clock(0)}</span>
            <input ref={progress} type="range" min={0} max={WALK.n-1} defaultValue={0} aria-label="Position im Rundgang"
              onInput={e=>{video.current?.pause();seek(e.currentTarget.valueAsNumber)}}/>
            <span aria-hidden>{clock(WALK.n)}</span>
          </div>
        </>}
        <svg ref={mini} className="ps-mini" viewBox={`${PAD} ${PAD} ${MAP.w} ${MAP.h}`} role="img" aria-label="Standpunkt im Grundriss">
          <image href={floor} x={PAD} y={PAD} width={MAP.w} height={MAP.h} preserveAspectRatio="none" />
          <polyline points={route.join(' ')} className="ps-route" />
          <polyline ref={done} points="" className="ps-route is-done" />
          <g ref={dot} className="ps-me">
            <path d="M 0 0 L -150 250 A 292 292 0 0 0 150 250 Z" className="cone" />
            <circle r="35" />
          </g>
        </svg>
      </div>
      <div className="ps-chapters" role="group" aria-label="Kapitel des Rundgangs">
        <p className="ps-film-label">Rundgang <span>{clock(WALK.n)}</span></p>
        {WALK.chapters.map((c, i) => (
          <button key={c.label} disabled={failed} aria-pressed={chapter === i} onClick={() => seek(c.frame)}>
            <span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>{c.label}
            <small aria-hidden="true">{clock(c.frame)}</small>
          </button>
        ))}
        <p className="ps-film-note">Auf Augenhöhe durch den Bungalow, vom Mittag bis in den Abend.</p>
        <Link className="ps-cta is-inline" to="/app?vorlage=house-bungalow&ansicht=3d">Selbst hindurchgehen <ArrowRight size={16} /></Link>
      </div>
    </div>
  )
}
