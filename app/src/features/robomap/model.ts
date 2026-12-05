/**
 * robomap/model.ts — die Saugroboter-Karte als reine Rechnung (Claude, Runde 10).
 *
 * Aus einem Geschoss des Grundrisses entsteht hier alles, was die Karte zeigt:
 *  · Belegungsraster (4 cm) mit Wänden, Türöffnungen, Möbeln, Teppichen, Station
 *    und Sperrzone, dazu ein Abstandsfeld (Chamfer) zu jedem Hindernis,
 *  · Kartierungsfahrt mit 360°-Drehungen an Aussichtspunkten je Raum,
 *  · je Raum Randreinigung als Konturfahrt und Bahnen im Mäandermuster,
 *    verbunden über A* durch die Türen, am Ende die Rückkehr zur Station,
 *  · eine Zeitachse aus Schlüsselbildern (3 cm) mit Phase, Raum, Saugkraft, Akku,
 *  · wann welcher Fleck vom LiDAR zum ersten Mal gesehen wird (Erkundung),
 *  · Staubkörner samt dem Wegmeter, an dem die Bürste sie erwischt,
 *  · KI-Hindernisse, Ereignisprotokoll und die Strecken für den Live-LiDAR.
 * Kein three.js, kein React — nur Zahlen. Einheiten: cm im Plan, Sekunden
 * „echte" Roboterzeit (die Ansicht spielt sie im Zeitraffer ab), Weg s in Metern.
 */
import type { Floor, Wall } from '@/types'
import { xf as alignXf, xfInv, xfHeading, xfDir, type AlignT } from './align'
import { FURNITURE } from '@/data/furniture'
import { transferMask } from './pathKind'

export interface V2 { x: number; y: number }

/* ── Maße (cm) ── */
export const CELL = 4
export const ROBOT_R = 17.5
const SAFE = 19.5        // Mindestabstand der Robotermitte zu jedem Hindernis
const EDGE_CLR = 21      // Randreinigung: so weit fährt die Mitte von der Kontur
const LANE = 17          // Bahnabstand (Bürste ~18 cm, leichte Überlappung)
const LANE_CLR = 22      // Bahnen enden in diesem Abstand vor Hindernissen
const BRUSH = 21         // Seitenbürste: Staub in diesem Umkreis wird aufgenommen
const STEP = 3           // Schlüsselbild-Abstand
const RANGE = 800        // LiDAR-Reichweite

/* ── Geschwindigkeiten (cm/s, echte Zeit) — abgeglichen mit Staubi (XU7100): ≈17 m² in 24 min, ≈1 % Akku je Minute ── */
const V_MAP = 22, V_TRANSIT = 22, V_EDGE = 12.5, V_LANE = 17, V_RETURN = 24
/** Y-Wischen (schräg vor/zurück), Rückwärts-Einparken */
const V_Y = 9, V_REV = 8
/** Vibrationsmopp bremst etwas */
const MOP_SLOW = 0.8
const W_MAX = (90 * Math.PI) / 180 // Drehrate rad/s
/** Akku: zurück zum Laden unter 15 %, weiter ab 80 %; Laden ≈0,42 %/min; Absaugen 14 s */
const LOW_BAT = 15, RESUME_BAT = 80, CHARGE = 0.42, EMPTY_S = 14

/** Fahrtarten. 0 Kartierung · 1 Überfahrt · 2 Rand · 3 Bahn · 4 Rückkehr */
export type Kind = 0 | 1 | 2 | 3 | 4
export type Phase = 'map' | 'clean' | 'return' | 'empty' | 'charge' | 'done'

const sub = (a: V2, b: V2): V2 => ({ x: a.x - b.x, y: a.y - b.y })
const add = (a: V2, b: V2): V2 => ({ x: a.x + b.x, y: a.y + b.y })
const mul = (a: V2, k: number): V2 => ({ x: a.x * k, y: a.y * k })
export const dist = (a: V2, b: V2) => Math.hypot(a.x - b.x, a.y - b.y)

/** Deterministischer Zufall (mulberry32): dieselbe Karte bei jedem Öffnen. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function hashStr(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }

export function polyArea(p: V2[]) {
  let a = 0
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i].x * q.y - q.x * p[i].y }
  return Math.abs(a) / 2
}
export function inPoly(pt: V2, poly: V2[]) {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) c = !c
  }
  return c
}

/* ── Raumfarben: Segmentierung wie in den Roboter-Apps, nach Raumart ── */
const NAMED: Array<[RegExp, string]> = [
  [/\bwc\b|toilet/i, '#5AD1FF'],
  [/wohn|essen|living|lounge/i, '#4F8CFF'],
  [/küche|kueche|koch|kitchen/i, '#FFB25B'],
  [/bad|dusch|bath|wellness/i, '#2FD3B4'],
  [/schlaf|eltern|bed/i, '#B387FF'],
  [/büro|buero|arbeit|office|studio/i, '#7EE081'],
  [/gast|gäst|guest/i, '#FF6F9F'],
  [/kind/i, '#FFD866'],
  [/flur|diele|entr|eingang|gang|halle/i, '#9AA8FF'],
  [/garderobe|ankleide|abstell|hauswirt|technik|vorrat/i, '#FF8A65'],
]
const SPARE = ['#4F8CFF', '#FFB25B', '#2FD3B4', '#B387FF', '#7EE081', '#FF6F9F', '#5AD1FF', '#FFD866', '#FF8A65', '#9AA8FF', '#6FE3C1', '#F78FB3']

/* ── Möbel: was der Roboter sieht und wo er fahren kann ── */
export type FurnKind = 'carpet' | 'solid' | 'legs' | 'round'
const RULES: Array<[RegExp, FurnKind | null, number]> = [
  [/^(wall-|mirror|pendant|ceiling|towel-r|neon|intercom|moss|coat-rail|entrance-door|gym-rings|wall-screen|branch-lights|dome-lamp|sink-bath)/, null, 0],
  [/^(rug|fur-rug|bath-mat)/, 'carpet', 1],
  [/^(table-coffee|table-side)/, 'legs', 42],
  [/^(table|desk|outdoor-table)/, 'legs', 75],
  [/^(bed|crib)/, 'legs', 48],
  [/^chair-dining/, 'legs', 88],
  [/^grand-piano/, 'legs', 100],
  [/^(barstool|office-chair|chair-office)/, 'round', 95],
  [/^(toilet|bidet)/, 'round', 40],
  [/^(plant|vase|jordan-box)/, 'round', 80],
  [/^(sofa|armchair|lounge)/, 'solid', 78],
  [/^(wardrobe|bookshelf|fridge|bath-cabinet|stairs|shower)/, 'solid', 200],
  [/^(kitchen|oven|dishwasher|sink|washer|washing)/, 'solid', 90],
  [/^bathtub/, 'solid', 58],
  [/^(tv-|dresser|nightstand|shoe|piano|fireplace|grill|sunbed|pool)/, 'solid', 70],
]
const CATALOG = new Map(FURNITURE.map((f) => [f.id, f] as const))

/* ══════════════════════════════════════════════════════════════════════
   Reinigungsplan — wie in der Philips-HomeRun-App (Autom. Reinigung / Benutzerdefiniert)
   ══════════════════════════════════════════════════════════════════════ */
export type Fan = 'gentle' | 'normal' | 'strong' | 'max'
export type Water = 'closed' | 'low' | 'middle' | 'high'
export type Work = 'both' | 'sweep' | 'mop' | 'sweep_then_mop'
export const FANS: Fan[] = ['gentle', 'normal', 'strong', 'max']
export const WATERS: Water[] = ['closed', 'low', 'middle', 'high']
export const WORKS: Work[] = ['both', 'sweep', 'mop', 'sweep_then_mop']
export const FAN_DE: Record<Fan, string> = { gentle: 'Sanft', normal: 'Normal', strong: 'Stark', max: 'Max' }
export const WATER_DE: Record<Water, string> = { closed: 'Aus', low: 'Niedrig', middle: 'Mittel', high: 'Hoch' }
export const WORK_DE: Record<Work, string> = { both: 'Saugen & Wischen', sweep: 'Nur Saugen', mop: 'Nur Wischen', sweep_then_mop: 'Erst saugen, dann wischen' }
/** Saugkraft je Stufe (Pa) — XU7100: bis 5000 Pa */
export const FAN_PA: Record<Fan, number> = { gentle: 1200, normal: 2200, strong: 3500, max: 5000 }
/** XU7100: 240 ml Wassertank, reicht laut Philips für etwa 130 m² */
export const TANK_ML = 240
/** Pumpe je Wasserstufe (ml/s) */
export const WATER_RATE: Record<Water, number> = { closed: 0, low: 0.02, middle: 0.034, high: 0.052 }
/** Akku-Verbrauch je Saugstufe (%/min); Philips: bis 180 min Laufzeit */
export const DRAIN: Record<Fan, number> = { gentle: 0.6, normal: 0.85, strong: 1.08, max: 1.42 }

export interface RoomSet { fan: Fan; water: Water; passes: number; yMop: boolean }
export interface RoomRule extends Partial<RoomSet> { skip?: boolean }
export interface CleanPlan {
  /** Benutzerdefiniert: je Raum eigene Einstellungen und Reihenfolge; sonst „Autom. Reinigung“ mit `global` */
  custom: boolean
  work: Work
  global: RoomSet
  rooms: Record<string, RoomRule>
  /** Raum-Ids in gewünschter Reihenfolge (leer: nächstgelegener Raum zuerst) */
  order: string[]
  /** Erst eine Kartierungsfahrt (neue Karte) */
  firstMap: boolean
  /** Teppich-Boost (Saugkraft auf Max auf Teppich) */
  boost: boolean
  /** Beim Wischen Teppiche meiden */
  avoidCarpet: boolean
  /** Station saugt den Behälter nach der Fahrt ab */
  dustCollect: boolean
  /** Herkunft, z. B. „KI · Nach dem Kochen“ */
  label?: string
}
export const DEFAULT_SET: RoomSet = { fan: 'normal', water: 'middle', passes: 1, yMop: false }
export const DEFAULT_PLAN: CleanPlan = { custom: false, work: 'both', global: { ...DEFAULT_SET }, rooms: {}, order: [], firstMap: false, boost: true, avoidCarpet: false, dustCollect: true }
const pickOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d)
const passesOf = (v: unknown, d: number) => Math.max(1, Math.min(3, Math.round(Number(v) || d)))
/** Plan prüfen und mit Standardwerten auffüllen (auch für Daten aus dem Speicher oder einem Link). */
export function normPlan(p?: Partial<CleanPlan> | null): CleanPlan {
  const q = (p ?? {}) as Partial<CleanPlan>
  const g = (q.global ?? {}) as Partial<RoomSet>
  const global: RoomSet = { fan: pickOf(g.fan, FANS, 'normal'), water: pickOf(g.water, WATERS, 'middle'), passes: passesOf(g.passes, 1), yMop: !!g.yMop }
  const rooms: Record<string, RoomRule> = {}
  for (const [id, r] of Object.entries(q.rooms ?? {})) {
    if (!r || typeof r !== 'object') continue
    const o: RoomRule = {}
    if (r.fan !== undefined) o.fan = pickOf(r.fan, FANS, global.fan)
    if (r.water !== undefined) o.water = pickOf(r.water, WATERS, global.water)
    if (r.passes !== undefined) o.passes = passesOf(r.passes, global.passes)
    if (r.yMop !== undefined) o.yMop = !!r.yMop
    if (r.skip) o.skip = true
    rooms[String(id)] = o
  }
  return {
    custom: !!q.custom, work: pickOf(q.work, WORKS, 'both'), global, rooms,
    order: Array.isArray(q.order) ? q.order.map(String) : [],
    firstMap: !!q.firstMap, boost: q.boost !== false, avoidCarpet: !!q.avoidCarpet, dustCollect: q.dustCollect !== false,
    label: typeof q.label === 'string' ? q.label.slice(0, 80) : undefined,
  }
}
/** Wirksame Einstellungen eines Raums. */
export function roomSetOf(plan: CleanPlan, id: string): RoomSet & { skip: boolean } {
  const g = plan.global
  if (!plan.custom) return { ...g, skip: false }
  const r = plan.rooms[id] ?? {}
  return { fan: r.fan ?? g.fan, water: r.water ?? g.water, passes: passesOf(r.passes ?? g.passes, 1), yMop: r.yMop ?? g.yMop, skip: !!r.skip }
}

/** Möbel-Form aus dem Grundriss (optional): Art, Höhe, Umriss, Kollision (nur was den Boden berührt) */
export interface MapShape {
  kind?: FurnKind | null; height?: number; tint?: string; contour?: V2[]
  collision?: Array<{ shape: 'box'; x: number; y: number; width: number; depth: number; rot?: number } | { shape: 'disc'; x: number; y: number; radius: number }>
}
export interface RoboZoneIn { label?: string; poly: V2[] }
/** Angaben zum Saugroboter im Grundriss: Station, Zonen, gespeicherter Reinigungsplan */
export interface RoboExtras {
  dock?: { x: number; y: number; nx: number; ny: number }
  nogo?: RoboZoneIn[]; noMop?: RoboZoneIn[]; vwalls?: Array<{ a: V2; b: V2; label?: string }>
  plan?: Partial<CleanPlan>
}
/** Ein Geschoss mit den Zusätzen der Saugroboter-Karte */
export type RoboFloor = Floor & { roboLayout?: string; robo?: RoboExtras }

/* ── Ergebnis-Typen ── */
export interface MapFurniture { id: string; fid: string; kind: FurnKind; name: string; c: V2; w: number; d: number; rot: number; corners: V2[]; h: number; reveal: number }
export interface MapWallPiece { a: V2; b: V2; t: number; win: boolean; extA: number; extB: number }
export interface MapRoom {
  id: string; name: string; poly: V2[]; area: number; color: string; idx: number
  label: V2; order: number; viewpoints: V2[]
  sStart: number; sEnd: number; tStart: number; tEnd: number
  reveal: number; skipped?: string; carpet: boolean
  /** wirksame Einstellungen dieses Raums und verbrauchtes Wasser (ml) */
  set?: RoomSet & { skip: boolean }; water?: number
  /** reine Reinigungszeit (s) über alle Durchgänge, ohne Ladepausen */
  dur?: number
}
export type ObstacleKind = 'kabel' | 'socke' | 'schuh' | 'ball'
export interface MapObstacle { kind: ObstacleKind; label: string; p: V2; r: number; rot: number; detectT: number; room: number; conf: number; reveal: number }
export type EventKind = 'start' | 'room' | 'map' | 'clean' | 'carpet' | 'obstacle' | 'nogo' | 'roomdone' | 'done' | 'return' | 'dock' | 'empty' | 'charge' | 'water' | 'lowbat' | 'undock' | 'skip'
export interface MapEvent { t: number; kind: EventKind; title: string; detail?: string; room?: number }
export interface Dock { c: V2; n: V2; d: V2; robot: V2; approach: V2 }
/** Eine Kante für den Live-LiDAR. k: 0 Wand · 1 Möbel · 2 Hindernis · 3 Station; h: Höhe in cm */
export interface LidarSeg { ax: number; ay: number; bx: number; by: number; k: number; h: number }

export interface RoboSim {
  title: string
  grid: { ox: number; oy: number; w: number; h: number; cell: number }
  rooms: MapRoom[]
  walls: MapWallPiece[]
  furniture: MapFurniture[]
  carpets: MapFurniture[]
  nogo: { poly: V2[]; label: string; c: V2 } | null
  dock: Dock
  dockReveal: number
  obstacles: MapObstacle[]
  /** Raster: erste Sichtung (normierte Kartierzeit, 4 = nie), Abstand (cm), Schmutzdichte 0..1 */
  seen: Float32Array; clear: Float32Array; dirt: Float32Array; roomGrid: Int16Array
  n: number
  kt: Float32Array; kx: Float32Array; ky: Float32Array; kh: Float32Array; ks: Float32Array
  kk: Uint8Array; kr: Int8Array; kp: Uint8Array; kc: Uint8Array; kb: Float32Array; kpa: Float32Array; krev: Uint8Array
  T: { mapEnd: number; cleanStart: number; cleanEnd: number; returnEnd: number; emptyEnd: number; chargeEnd: number; breaks?: Array<{ a: number; dock: number; resume: number; b: number }> }
  dust: { n: number; x: Float32Array; y: Float32Array; size: Float32Array; collect: Float32Array; tone: Float32Array }
  events: MapEvent[]
  segs: LidarSeg[]
  totalArea: number
  cleanArea: number
  pathLen: number
  stats: { lanes: number; edges: number; rooms: number; obstacles: number; dust: number }
  /** Nur bei der Live-Karte eines echten Roboters (buildLiveSim). */
  live?: LiveExtra
  /** Sperrzonen, Wischverbote, virtuelle Wände */
  zones?: MapZone[]
  /** Reinigungsplan, nach dem gefahren wurde */
  plan?: CleanPlan
  /** je Schlüsselbild: Tank (ml), Wischstufe 0–3 (0 = trocken), Saugstufe 0–4 (0 = aus), gereinigte Fläche (m²) */
  kw?: Float32Array; km?: Uint8Array; kf?: Uint8Array; ka?: Float32Array
  /** freie Bodenfläche (m²) — Bezug für „gereinigt“ */
  floorArea?: number
  /** Karte bekannt (keine Erstkartierung): alles sofort sichtbar, LiDAR-Wolke vorbefüllt */
  known?: boolean
  /** Reinigungsabschnitte (Raum × Runde × Durchgang) */
  units?: SimUnit[]
  water?: { tank: number; used: number; mopArea: number }
}

export interface SimUnit { room: number; round: number; pass: number; passes: number; vac: boolean; water: Water; fan: Fan; yMop: boolean; tStart: number; tEnd: number; sStart: number; sEnd: number }
export interface MapZone { kind: 'nogo' | 'nomop' | 'vwall'; poly: V2[]; c: V2; label: string; a?: V2; b?: V2 }

/** Zusatzdaten der Live-Karte: Rasterbezug für Befehle, Wandpunkte, Zonen. */
export interface LiveExtra {
  /** cm je Roboter-Pixel */
  res: number
  /** Kopfwerte des Roboter-Rasters (Befehls-Koordinaten = Pixel × 10 − origin_x, origin_y − Pixel × 10) */
  origin: [number, number]
  /** Wandpixel-Mitten in cm, paarweise x,y — füllen die Punktwolke sofort */
  wallPts: Float32Array
  /** Raum-Index → Raum-Id des Roboters */
  rid: number[]
  nogos: Array<{ poly: V2[]; mop: boolean }>
  vwalls: Array<[V2, V2]>
  hasRoute: boolean
  routeLive: boolean
  routeAt: string | number | null
  key: string
  /** Nur auf dem eigenen Grundriss: Abbildung Roboter → Plan und je Planraum die Roboterräume */
  xf?: AlignT
  planRooms?: Array<{ ids: number[]; shared: boolean; names: string[] }>
}

/* ══════════════════════════════════════════════════════════════════════
   Raster
   ══════════════════════════════════════════════════════════════════════ */
class Grid {
  readonly N: number
  readonly room: Int16Array
  /** physisch: 1 Wand · 2 Möbel · 3 Station · 4 Hindernis */
  readonly opq: Uint8Array
  /** für die Planung gesperrt: außen, physisch, Sperrzone */
  readonly block: Uint8Array
  readonly carpet: Uint8Array
  readonly clear: Float32Array
  constructor(readonly ox: number, readonly oy: number, readonly W: number, readonly H: number) {
    this.N = W * H
    this.room = new Int16Array(this.N).fill(-1)
    this.opq = new Uint8Array(this.N)
    this.block = new Uint8Array(this.N)
    this.carpet = new Uint8Array(this.N)
    this.clear = new Float32Array(this.N)
  }
  idx(x: number, y: number) {
    const i = Math.floor((x - this.ox) / CELL), j = Math.floor((y - this.oy) / CELL)
    return i < 0 || j < 0 || i >= this.W || j >= this.H ? -1 : j * this.W + i
  }
  cx(k: number) { return this.ox + ((k % this.W) + 0.5) * CELL }
  cy(k: number) { return this.oy + (Math.floor(k / this.W) + 0.5) * CELL }
  roomAt(x: number, y: number) { const k = this.idx(x, y); return k < 0 ? -1 : this.room[k] }
  /** Abstand bilinear zwischen Zellmitten. */
  clr(x: number, y: number) {
    const fx = (x - this.ox) / CELL - 0.5, fy = (y - this.oy) / CELL - 0.5
    const i = Math.floor(fx), j = Math.floor(fy)
    if (i < 0 || j < 0 || i >= this.W - 1 || j >= this.H - 1) return 0
    const tx = fx - i, ty = fy - j, k = j * this.W + i, c = this.clear
    return (c[k] * (1 - tx) + c[k + 1] * tx) * (1 - ty) + (c[k + this.W] * (1 - tx) + c[k + this.W + 1] * tx) * ty
  }
  fillPoly(poly: V2[], fn: (k: number) => void) {
    for (let j = 0; j < this.H; j++) {
      const y = this.oy + (j + 0.5) * CELL
      const xs: number[] = []
      for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
        const p = poly[a], q = poly[b]
        if ((p.y > y) !== (q.y > y)) xs.push(p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x))
      }
      if (xs.length < 2) continue
      xs.sort((m, n) => m - n)
      for (let s = 0; s + 1 < xs.length; s += 2) {
        const i0 = Math.max(0, Math.ceil((xs[s] - this.ox) / CELL - 0.5)), i1 = Math.min(this.W - 1, Math.floor((xs[s + 1] - this.ox) / CELL - 0.5))
        for (let i = i0; i <= i1; i++) fn(j * this.W + i)
      }
    }
  }
  fillRect(c: V2, w: number, d: number, rot: number, fn: (k: number) => void, grow = 0) {
    const cs = Math.cos(rot), sn = Math.sin(rot), hw = w / 2 + grow, hd = d / 2 + grow
    const ex = Math.abs(cs) * hw + Math.abs(sn) * hd, ey = Math.abs(sn) * hw + Math.abs(cs) * hd
    this.box(c.x - ex, c.y - ey, c.x + ex, c.y + ey, (k, x, y) => {
      const dx = x - c.x, dy = y - c.y
      const lx = dx * cs + dy * sn, ly = -dx * sn + dy * cs
      if (Math.abs(lx) <= hw && Math.abs(ly) <= hd) fn(k)
    })
  }
  fillDisc(c: V2, r: number, fn: (k: number) => void) {
    this.box(c.x - r, c.y - r, c.x + r, c.y + r, (k, x, y) => { if ((x - c.x) ** 2 + (y - c.y) ** 2 <= r * r) fn(k) })
  }
  fillSeg(a: V2, b: V2, t: number, extA: number, extB: number, fn: (k: number) => void) {
    const L = dist(a, b); if (L < 0.5) return
    const u = mul(sub(b, a), 1 / L), n = { x: -u.y, y: u.x }, h = t / 2
    const pts = [add(sub(a, mul(u, extA)), mul(n, h)), add(sub(a, mul(u, extA)), mul(n, -h)), add(add(b, mul(u, extB)), mul(n, h)), add(add(b, mul(u, extB)), mul(n, -h))]
    this.box(Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y)), (k, x, y) => {
      const dx = x - a.x, dy = y - a.y, al = dx * u.x + dy * u.y, pe = dx * n.x + dy * n.y
      if (al >= -extA && al <= L + extB && Math.abs(pe) <= h) fn(k)
    })
  }
  private box(x0: number, y0: number, x1: number, y1: number, fn: (k: number, x: number, y: number) => void) {
    const i0 = Math.max(0, Math.floor((x0 - this.ox) / CELL)), i1 = Math.min(this.W - 1, Math.floor((x1 - this.ox) / CELL))
    const j0 = Math.max(0, Math.floor((y0 - this.oy) / CELL)), j1 = Math.min(this.H - 1, Math.floor((y1 - this.oy) / CELL))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * this.W + i, this.ox + (i + 0.5) * CELL, this.oy + (j + 0.5) * CELL)
  }
  /** Chamfer-Abstandsfeld zum nächsten gesperrten Feld (cm, Rand zählt als gesperrt). */
  distance() {
    const { W, H, block } = this, d = this.clear, A = CELL, B = CELL * Math.SQRT2
    for (let k = 0; k < this.N; k++) d[k] = block[k] ? 0 : 1e9
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i; if (d[k] === 0) continue
      const l = i > 0 ? d[k - 1] : 0, u = j > 0 ? d[k - W] : 0
      const ul = i > 0 && j > 0 ? d[k - W - 1] : 0, ur = i < W - 1 && j > 0 ? d[k - W + 1] : 0
      d[k] = Math.min(d[k], l + A, u + A, ul + B, ur + B)
    }
    for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
      const k = j * W + i; if (d[k] === 0) continue
      const r = i < W - 1 ? d[k + 1] : 0, dn = j < H - 1 ? d[k + W] : 0
      const dr = i < W - 1 && j < H - 1 ? d[k + W + 1] : 0, dl = i > 0 && j < H - 1 ? d[k + W - 1] : 0
      d[k] = Math.min(d[k], r + A, dn + A, dr + B, dl + B)
    }
    for (let k = 0; k < this.N; k++) d[k] = Math.max(0, d[k] - CELL / 2)
  }
  nearestFree(p: V2, minC: number, maxR = 30): number {
    const ci = Math.floor((p.x - this.ox) / CELL), cj = Math.floor((p.y - this.oy) / CELL)
    for (let r = 0; r <= maxR; r++) {
      let best = -1, bd = Infinity
      for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || i < 0 || j < 0 || i >= this.W || j >= this.H) continue
        const k = j * this.W + i
        if (this.clear[k] >= minC) { const d = (i - ci) ** 2 + (j - cj) ** 2; if (d < bd) { bd = d; best = k } }
      }
      if (best >= 0) return best
    }
    return -1
  }
}

class Heap {
  private k = new Int32Array(1024); private v = new Float32Array(1024); size = 0
  push(key: number, pri: number) {
    if (this.size === this.k.length) { const k = new Int32Array(this.size * 2); k.set(this.k); this.k = k; const v = new Float32Array(this.size * 2); v.set(this.v); this.v = v }
    let i = this.size++
    while (i > 0) { const p = (i - 1) >> 1; if (this.v[p] <= pri) break; this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p }
    this.k[i] = key; this.v[i] = pri
  }
  pop(): number {
    const top = this.k[0], lk = this.k[--this.size], lv = this.v[this.size]
    let i = 0
    for (;;) {
      let c = 2 * i + 1; if (c >= this.size) break
      if (c + 1 < this.size && this.v[c + 1] < this.v[c]) c++
      if (this.v[c] >= lv) break
      this.k[i] = this.k[c]; this.v[i] = this.v[c]; i = c
    }
    this.k[i] = lk; this.v[i] = lv
    return top
  }
}

/* ══════════════════════════════════════════════════════════════════════
   Wegsuche
   ══════════════════════════════════════════════════════════════════════ */
const DIRS: Array<[number, number, number]> = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]]

function los(g: Grid, a: V2, b: V2, minC: number) {
  const L = dist(a, b), n = Math.max(1, Math.ceil(L / 2.5))
  for (let i = 1; i <= n; i++) {
    const t = i / n
    if (g.clr(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t) < minC) return false
  }
  return true
}

function pull(g: Grid, pts: V2[], minC: number): V2[] {
  if (pts.length < 3) return pts.slice()
  const out = [pts[0]]
  let i = 0
  while (i < pts.length - 1) {
    let j = i + 1
    while (j + 1 < pts.length && los(g, pts[i], pts[j + 1], minC)) j++
    out.push(pts[j]); i = j
  }
  return out
}

/** A* im 8er-Raster mit Abstandsstrafe (fährt mittig durch Türen und Flure). */
function astar(g: Grid, from: V2, to: V2, minC = SAFE): V2[] | null {
  const s = g.nearestFree(from, minC), e = g.nearestFree(to, minC)
  if (s < 0 || e < 0) return null
  const { W, H, N, clear } = g
  const gs = new Float32Array(N).fill(Infinity)
  const came = new Int32Array(N).fill(-1)
  const closed = new Uint8Array(N)
  const ex = e % W, ey = (e / W) | 0
  const heur = (k: number) => { const dx = Math.abs((k % W) - ex), dy = Math.abs(((k / W) | 0) - ey); return CELL * (dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy)) }
  const heap = new Heap()
  gs[s] = 0; heap.push(s, heur(s))
  let found = s === e
  while (heap.size && !found) {
    const k = heap.pop()
    if (closed[k]) continue
    closed[k] = 1
    if (k === e) { found = true; break }
    const i = k % W, j = (k / W) | 0
    for (const [dx, dy, w] of DIRS) {
      const ni = i + dx, nj = j + dy
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue
      const nk = nj * W + ni
      if (closed[nk] || clear[nk] < minC) continue
      if (dx && dy && (clear[j * W + ni] < minC || clear[nj * W + i] < minC)) continue
      const ng = gs[k] + CELL * w * (1 + 1.5 * Math.max(0, (52 - clear[nk]) / 52))
      if (ng < gs[nk]) { gs[nk] = ng; came[nk] = k; heap.push(nk, ng + heur(nk)) }
    }
  }
  if (!found) return null
  const cells: V2[] = []
  for (let k = e, guard = 0; k >= 0 && guard < N; k = came[k], guard++) { cells.push({ x: g.cx(k), y: g.cy(k) }); if (k === s) break }
  cells.reverse()
  const thin: V2[] = [cells[0]]
  for (let i = 2; i < cells.length - 1; i += 2) thin.push(cells[i])
  if (cells.length > 1) thin.push(cells[cells.length - 1])
  const out: V2[] = [from]
  for (const p of pull(g, thin, minC - 0.6)) if (dist(out[out.length - 1], p) > 0.5) out.push(p)
  if (dist(out[out.length - 1], to) > 0.5) out.push(to)
  return out
}

/* ── Konturen (Marching Squares) des Abstandsfelds innerhalb eines Raums ── */
function contours(g: Grid, room: number, level: number): V2[][] {
  const { W, H, clear } = g
  const f = (i: number, j: number) => { if (i < 0 || j < 0 || i >= W || j >= H) return -level; const k = j * W + i; return (g.room[k] === room ? clear[k] : 0) - level }
  const segs: number[] = []
  const pt = new Map<number, V2>()
  const W2 = W + 2
  const hE = (i: number, j: number, a: number, b: number) => { const id = ((j + 1) * W2 + (i + 1)) * 2; if (!pt.has(id)) { const t = a / (a - b); pt.set(id, { x: g.ox + (i + 0.5 + t) * CELL, y: g.oy + (j + 0.5) * CELL }) } return id }
  const vE = (i: number, j: number, a: number, b: number) => { const id = ((j + 1) * W2 + (i + 1)) * 2 + 1; if (!pt.has(id)) { const t = a / (a - b); pt.set(id, { x: g.ox + (i + 0.5) * CELL, y: g.oy + (j + 0.5 + t) * CELL }) } return id }
  for (let j = -1; j < H; j++) for (let i = -1; i < W; i++) {
    const tl = f(i, j), tr = f(i + 1, j), br = f(i + 1, j + 1), bl = f(i, j + 1)
    const c = (tl > 0 ? 8 : 0) | (tr > 0 ? 4 : 0) | (br > 0 ? 2 : 0) | (bl > 0 ? 1 : 0)
    if (c === 0 || c === 15) continue
    const T = () => hE(i, j, tl, tr), R = () => vE(i + 1, j, tr, br), B = () => hE(i, j + 1, bl, br), L = () => vE(i, j, tl, bl)
    const m = (tl + tr + br + bl) / 4
    switch (c) {
      case 1: case 14: segs.push(L(), B()); break
      case 2: case 13: segs.push(B(), R()); break
      case 3: case 12: segs.push(L(), R()); break
      case 4: case 11: segs.push(T(), R()); break
      case 6: case 9: segs.push(T(), B()); break
      case 7: case 8: segs.push(L(), T()); break
      case 5: if (m > 0) segs.push(L(), T(), B(), R()); else segs.push(T(), R(), L(), B()); break
      case 10: if (m > 0) segs.push(T(), R(), L(), B()); else segs.push(L(), T(), B(), R()); break
    }
  }
  const nSeg = segs.length / 2
  const byEdge = new Map<number, number[]>()
  for (let s = 0; s < nSeg; s++) for (const e of [segs[2 * s], segs[2 * s + 1]]) { const l = byEdge.get(e); if (l) l.push(s); else byEdge.set(e, [s]) }
  const used = new Uint8Array(nSeg)
  const out: V2[][] = []
  const next = (edge: number) => { const l = byEdge.get(edge); if (!l) return -1; for (const s of l) if (!used[s]) return s; return -1 }
  for (let s0 = 0; s0 < nSeg; s0++) {
    if (used[s0]) continue
    used[s0] = 1
    const fwd = [segs[2 * s0], segs[2 * s0 + 1]]
    for (let s = next(fwd[fwd.length - 1]); s >= 0; s = next(fwd[fwd.length - 1])) { used[s] = 1; const a = segs[2 * s], b = segs[2 * s + 1]; fwd.push(a === fwd[fwd.length - 1] ? b : a) }
    const back: number[] = []
    for (let s = next(fwd[0]); s >= 0; s = next(back.length ? back[back.length - 1] : fwd[0])) { used[s] = 1; const last = back.length ? back[back.length - 1] : fwd[0]; const a = segs[2 * s], b = segs[2 * s + 1]; back.push(a === last ? b : a) }
    const chain = [...back.reverse(), ...fwd]
    out.push(chain.map((e) => pt.get(e)!))
  }
  return out
}

function rdp(pts: V2[], eps: number): V2[] {
  if (pts.length < 3) return pts.slice()
  const keep = new Uint8Array(pts.length); keep[0] = 1; keep[pts.length - 1] = 1
  const stack: Array<[number, number]> = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const A = pts[a], B = pts[b], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy)
    let md = 0, mi = -1
    for (let i = a + 1; i < b; i++) {
      const d = L < 1e-6 ? dist(pts[i], A) : Math.abs((pts[i].x - A.x) * dy - (pts[i].y - A.y) * dx) / L
      if (d > md) { md = d; mi = i }
    }
    if (md > eps && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]) }
  }
  return pts.filter((_, i) => keep[i])
}
const pathLen = (p: V2[]) => { let l = 0; for (let i = 1; i < p.length; i++) l += dist(p[i - 1], p[i]); return l }

interface PPt { x: number; y: number; k: Kind; p: number; r: number; rev?: boolean }
interface Spin { spin: number; dur: number; k: Kind; r: number }
type Item = PPt | Spin
const isSpin = (it: Item): it is Spin => (it as Spin).spin !== undefined

/** Ecken abrunden (quadratische Bézier), nur wenn der Bogen den Abstand hält. */
function roundRun(g: Grid, start: V2, run: PPt[], radius: number, minC: number): PPt[] {
  if (run.length < 2) return run.slice()
  const pts: PPt[] = [{ x: start.x, y: start.y, k: run[0].k, p: run[0].p, r: run[0].r }, ...run]
  const out: PPt[] = []
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1], v = pts[i], n = pts[i + 1]
    const l1 = dist(p, v), l2 = dist(v, n)
    if (l1 < 0.3 || l2 < 0.3) { out.push(v); continue }
    const d1 = { x: (v.x - p.x) / l1, y: (v.y - p.y) / l1 }, d2 = { x: (n.x - v.x) / l2, y: (n.y - v.y) / l2 }
    const cos = d1.x * d2.x + d1.y * d2.y
    if (cos > 0.9985 || v.rev || n.rev) { out.push(v); continue }
    let r = Math.min(radius, l1 / 2.05, l2 / 2.05), arc: PPt[] | null = null
    const ang = Math.acos(Math.max(-1, Math.min(1, cos)))
    for (let tries = 0; tries < 3 && r > 1.2; tries++, r *= 0.5) {
      const a = { x: v.x - d1.x * r, y: v.y - d1.y * r }, b = { x: v.x + d2.x * r, y: v.y + d2.y * r }
      const m = Math.max(3, Math.ceil(ang / (Math.PI / 16)))
      const cand: PPt[] = []
      let ok = true
      for (let q = 0; q <= m; q++) {
        const t = q / m, u = 1 - t
        const x = u * u * a.x + 2 * u * t * v.x + t * t * b.x, y = u * u * a.y + 2 * u * t * v.y + t * t * b.y
        if (g.clr(x, y) < minC) { ok = false; break }
        cand.push({ ...v, x, y, rev: undefined })
      }
      if (ok) { arc = cand; break }
    }
    if (arc) out.push(...arc); else out.push(v)
  }
  out.push(pts[pts.length - 1])
  return out
}

/* ── Bahnen (Mäander) ── */
interface Span { r: number; a: V2; b: V2 }
interface BB { minX: number; minY: number; maxX: number; maxY: number }
const bbOf = (p: V2[]): BB => ({ minX: Math.min(...p.map((q) => q.x)), minY: Math.min(...p.map((q) => q.y)), maxX: Math.max(...p.map((q) => q.x)), maxY: Math.max(...p.map((q) => q.y)) })

function laneSpans(g: Grid, room: number, bb: BB, horiz: boolean): Span[] {
  const out: Span[] = []
  const lo = horiz ? bb.minY : bb.minX, hi = horiz ? bb.maxY : bb.maxX
  const lo2 = horiz ? bb.minX : bb.minY, hi2 = horiz ? bb.maxX : bb.maxY
  const at = (u: number, v: number): V2 => (horiz ? { x: v, y: u } : { x: u, y: v })
  const free = (u: number, v: number) => { const p = at(u, v); return g.roomAt(p.x, p.y) === room && g.clr(p.x, p.y) >= LANE_CLR }
  let u0 = lo
  for (; u0 < hi; u0 += 1) { let any = false; for (let v = lo2; v <= hi2; v += 5) if (free(u0, v)) { any = true; break } if (any) break }
  let r = 0
  for (let u = u0 + 0.5; u <= hi; u += LANE, r++) {
    let s = NaN
    for (let v = lo2; v <= hi2 + 2; v += 2) {
      const ok = v <= hi2 && free(u, v)
      if (ok && Number.isNaN(s)) s = v
      if (!ok && !Number.isNaN(s)) { if (v - 2 - s >= 10) out.push({ r, a: at(u, s), b: at(u, v - 2) }); s = NaN }
    }
  }
  return out
}

function orderSpans(spans: Span[], start: V2): Array<{ from: V2; to: V2; r: number }> {
  const left = spans.slice(), out: Array<{ from: V2; to: V2; r: number }> = []
  let cur = start, dr = 1
  while (left.length) {
    let bi = -1, bd = Infinity
    if (out.length) {
      const lastR = out[out.length - 1].r
      for (const pref of [dr, -dr]) {
        for (let i = 0; i < left.length; i++) {
          const s = left[i]; if (s.r !== lastR + pref) continue
          const d = Math.min(dist(cur, s.a), dist(cur, s.b))
          if (d < bd && d < LANE * 3.4) { bd = d; bi = i }
        }
        if (bi >= 0) { dr = pref; break }
      }
    }
    if (bi < 0) {
      for (let i = 0; i < left.length; i++) { const d = Math.min(dist(cur, left[i].a), dist(cur, left[i].b)); if (d < bd) { bd = d; bi = i } }
      if (out.length) dr = left[bi].r >= out[out.length - 1].r ? 1 : -1
    }
    const s = left.splice(bi, 1)[0]
    const fwd = dist(cur, s.a) <= dist(cur, s.b)
    out.push({ from: fwd ? s.a : s.b, to: fwd ? s.b : s.a, r: s.r })
    cur = fwd ? s.b : s.a
  }
  return out
}

/* ── Wände mit Öffnungen ── */
export function wallPieces(w: Wall): MapWallPiece[] {
  const L = dist(w.a, w.b); if (L < 2) return []
  const t = Math.max(6, w.thickness || 12), e = t / 2
  const u = mul(sub(w.b, w.a), 1 / L), at = (s: number) => add(w.a, mul(u, s))
  if (w.subtype === 'door' || w.subtype === 'window') {
    const ow = Math.min(L - 8, w.openingWidth ?? (w.subtype === 'door' ? 90 : 120))
    if (ow > 10) {
      const s0 = (L - ow) / 2, s1 = (L + ow) / 2, out: MapWallPiece[] = []
      if (s0 > 1) out.push({ a: { ...w.a }, b: at(s0), t, win: false, extA: e, extB: 0 })
      if (w.subtype === 'window') out.push({ a: at(s0), b: at(s1), t, win: true, extA: 0, extB: 0 })
      if (L - s1 > 1) out.push({ a: at(s1), b: { ...w.b }, t, win: false, extA: 0, extB: e })
      return out
    }
  }
  return [{ a: { ...w.a }, b: { ...w.b }, t, win: false, extA: e, extB: e }]
}

function legPoints(f: MapFurniture): V2[] {
  const ins = Math.min(6, f.w / 4, f.d / 4), cs = Math.cos(f.rot), sn = Math.sin(f.rot)
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => { const lx = sx * (f.w / 2 - ins), ly = sy * (f.d / 2 - ins); return { x: f.c.x + lx * cs - ly * sn, y: f.c.y + lx * sn + ly * cs } })
}
const rectCorners = (c: V2, w: number, d: number, rot: number): V2[] => {
  const cs = Math.cos(rot), sn = Math.sin(rot)
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({ x: c.x + (sx * w / 2) * cs - (sy * d / 2) * sn, y: c.y + (sx * w / 2) * sn + (sy * d / 2) * cs }))
}
const octagon = (c: V2, r: number, m = 8): V2[] => Array.from({ length: m }, (_, i) => ({ x: c.x + Math.cos((i / m) * Math.PI * 2) * r, y: c.y + Math.sin((i / m) * Math.PI * 2) * r }))
const roundR = (f: MapFurniture) => Math.min(f.w, f.d) * (/^(toilet|bidet)/.test(f.fid) ? 0.42 : 0.36)
const wrap = (a: number) => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI }
function centroid(p: V2[]): V2 { let x = 0, y = 0; for (const q of p) { x += q.x; y += q.y } return { x: x / p.length, y: y / p.length } }

function closeLoop(l: V2[]): V2[] {
  if (l.length < 4) return l
  const c = dist(l[0], l[l.length - 1]) < 1 ? l.slice(0, -1) : l.slice()
  let fi = 0, fd = 0
  c.forEach((p, i) => { const d = dist(p, c[0]); if (d > fd) { fd = d; fi = i } })
  const a = rdp(c.slice(0, fi + 1), 0.9), b = rdp([...c.slice(fi), c[0]], 0.9)
  return [...a, ...b.slice(1)]
}

/** Welche Räume erreicht der Roboter von hier aus? (Flutfüllung über befahrbare Zellen) */
function reachRooms(g: Grid, from: V2): Set<number> {
  const out = new Set<number>(), s = g.nearestFree(from, SAFE)
  if (s < 0) return out
  const seen = new Uint8Array(g.N), stack = [s]
  seen[s] = 1
  while (stack.length) {
    const k = stack.pop()!, i = k % g.W
    if (g.room[k] >= 0) out.add(g.room[k])
    for (const nk of [i > 0 ? k - 1 : -1, i < g.W - 1 ? k + 1 : -1, k - g.W, k + g.W]) {
      if (nk < 0 || nk >= g.N || seen[nk] || g.clear[nk] < SAFE) continue
      seen[nk] = 1; stack.push(nk)
    }
  }
  return out
}

/* ── Station: an einer Wand im Flur oder Wohnbereich, vorne viel Platz, von dort die meiste Fläche erreichbar ── */
function placeDock(g: Grid, walls: MapWallPiece[], rooms: Floor['rooms']): Dock {
  const pref = (name: string) => (/flur|diele|gang|entr|eingang/i.test(name) ? 3 : /wohn|essen/i.test(name) ? 2.2 : /garderobe|abstell|hauswirt/i.test(name) ? 1.4 : 1)
  const cands: Array<{ d: Dock; score: number }> = []
  const areas = rooms.map((r) => polyArea(r.polygon))
  for (const w of walls) {
    if (w.win) continue
    const L = dist(w.a, w.b); if (L < 80) continue
    const u = mul(sub(w.b, w.a), 1 / L), ang = Math.atan2(u.y, u.x)
    for (const side of [1, -1]) {
      const n = { x: -u.y * side, y: u.x * side }
      for (let s = 36; s <= L - 36; s += 8) {
        const p = add(w.a, mul(u, s))
        const c = add(p, mul(n, w.t / 2 + 21)), robot = add(p, mul(n, w.t / 2 + 21 + 40)), front = add(p, mul(n, w.t / 2 + 21 + 78))
        const ri = g.roomAt(c.x, c.y)
        if (ri < 0 || g.roomAt(robot.x, robot.y) !== ri || g.roomAt(front.x, front.y) !== ri) continue
        let ok = true
        g.fillRect(c, 46, 40, ang, (k) => { if (g.opq[k] || g.room[k] !== ri) ok = false })
        if (!ok) continue
        const cr = g.clr(robot.x, robot.y), cf = g.clr(front.x, front.y)
        if (cr < 26 || cf < 34) continue
        const score = pref(rooms[ri].name) * 100 + Math.min(cf, 110) * 0.7 + Math.min(cr, 60) * 0.3 - Math.abs(s - L / 2) * 0.04
        cands.push({ d: { c, n, d: u, robot, approach: add(robot, mul(n, 46)) }, score })
      }
    }
  }
  cands.sort((a, b) => b.score - a.score)
  const top: typeof cands = []
  for (const c of cands) { if (top.length >= 10) break; if (top.every((t) => dist(t.d.c, c.d.c) > 120)) top.push(c) }
  let best: Dock | null = null, bs = -Infinity
  for (const c of top) {
    let area = 0
    for (const r of reachRooms(g, c.d.robot)) area += areas[r]
    const s = (area / 10000) * 6 + c.score
    if (s > bs) { bs = s; best = c.d }
  }
  if (best) return best
  let k0 = 0; for (let k = 0; k < g.N; k++) if (g.clear[k] > g.clear[k0]) k0 = k
  const c = { x: g.cx(k0), y: g.cy(k0) }
  return { c, n: { x: 0, y: 1 }, d: { x: 1, y: 0 }, robot: { x: c.x, y: c.y + 40 }, approach: { x: c.x, y: c.y + 86 } }
}

/* ── Sperrzone: freie Ecke der Küche ── */
function placeNogo(g: Grid, rooms: Floor['rooms'], dock: Dock): RoboSim['nogo'] {
  const ri = rooms.findIndex((r) => /küche|kueche|kitchen|koch/i.test(r.name))
  if (ri < 0) return null
  const bb = bbOf(rooms[ri].polygon)
  let best: { poly: V2[]; c: V2 } | null = null, bs = -1
  for (const [w, d] of [[104, 78], [78, 104]] as const) for (const cx of [bb.minX + 14 + w / 2, bb.maxX - 14 - w / 2]) for (const cy of [bb.minY + 14 + d / 2, bb.maxY - 14 - d / 2]) {
    const c = { x: cx, y: cy }
    let tot = 0, ok = 0
    g.fillRect(c, w, d, 0, (k) => { tot++; if (g.room[k] === ri && !g.opq[k]) ok++ })
    if (!tot || ok / tot < 0.9 || dist(c, dock.robot) < 150) continue
    const score = ok / tot + g.clr(c.x, c.y) / 1000
    if (score > bs) { bs = score; best = { poly: rectCorners(c, w, d, 0), c } }
  }
  return best ? { ...best, label: 'Sperrzone · Futterplatz' } : null
}

/* ── KI-Hindernisse: kleine Dinge auf dem Boden, die die Kamera erkennt ── */
function placeObstacles(g: Grid, rooms: Floor['rooms'], dock: Dock, rand: () => number, tryPlace: (o: MapObstacle) => boolean): MapObstacle[] {
  const kinds: Array<[ObstacleKind, string, number]> = [['kabel', 'Ladekabel', 12], ['socke', 'Socke', 8], ['schuh', 'Hausschuh', 11], ['ball', 'Spielball', 7]]
  const order = rooms.map((r, i) => ({ i, a: polyArea(r.polygon), n: r.name })).filter((r) => !/bad|wc|dusch|küche|kueche|flur|diele|gang/i.test(r.n)).sort((a, b) => b.a - a.a)
  const out: MapObstacle[] = []
  if (!order.length) return out
  for (let q = 0; q < kinds.length; q++) {
    const ri = order[q % order.length].i
    const cand: number[] = []
    for (let k = 0; k < g.N; k++) if (g.room[k] === ri && g.clear[k] >= 54 && g.clear[k] <= 110 && !g.carpet[k]) cand.push(k)
    for (let tries = 0; tries < 40 && cand.length; tries++) {
      const k = cand[Math.floor(rand() * cand.length)], p = { x: g.cx(k), y: g.cy(k) }
      if (dist(p, dock.robot) < 170 || out.some((o) => dist(o.p, p) < 230)) continue
      const [kind, label, r] = kinds[q]
      const o: MapObstacle = { kind, label, p, r, rot: rand() * Math.PI * 2, detectT: Infinity, room: ri, conf: 0.9 + rand() * 0.09, reveal: 4 }
      if (!tryPlace(o)) continue
      out.push(o)
      break
    }
  }
  return out
}

/* ══════════════════════════════════════════════════════════════════════
   Aufbau der ganzen Fahrt
   ══════════════════════════════════════════════════════════════════════ */
interface Drv { k: Kind; p: number; r: number; rev?: boolean; m: number; f: number; ym?: boolean }
type DPt = V2 & Drv

/** Weiterfahren mitten in einer Fahrt: „Zur Station gehen“ oder „Raum auslassen“. */
export interface Resume { prev: RoboSim; t: number; action: 'home' | 'skip' }

const FAN_I: Record<Fan, number> = { gentle: 1, normal: 2, strong: 3, max: 4 }
const WATER_I: Record<Water, number> = { closed: 0, low: 1, middle: 2, high: 3 }
const FAN_OF = [null, 'gentle', 'normal', 'strong', 'max'] as const
const WATER_OF: Water[] = ['closed', 'low', 'middle', 'high']

/** Y-Wischmuster: schräg vor, ein Stück zurück, zur anderen Seite schräg vor … */
function yWiggle(g: Grid, a: V2, b: V2, base: Drv): DPt[] {
  const L = dist(a, b)
  if (L < 40) return [{ ...b, ...base }]
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L }, n = { x: -u.y, y: u.x }
  const FW = 26, BK = 9, OFF = 7
  const out: DPt[] = []
  let along = 0, side = 1
  while (along + FW < L - 6) {
    const f0 = { x: a.x + u.x * (along + FW), y: a.y + u.y * (along + FW) }
    const f1 = { x: f0.x + n.x * OFF * side, y: f0.y + n.y * OFF * side }
    out.push({ ...(g.clr(f1.x, f1.y) >= ROBOT_R + 0.6 ? f1 : f0), ...base, ym: true })
    const bk = { x: a.x + u.x * (along + FW - BK), y: a.y + u.y * (along + FW - BK) }
    out.push({ ...bk, ...base, ym: true, rev: true })
    along += FW - BK; side = -side
  }
  out.push({ ...b, ...base, ym: true })
  return out
}

function furniturePoint(item: Pick<MapFurniture, 'c' | 'rot'>, p: V2): V2 {
  const cs = Math.cos(item.rot), sn = Math.sin(item.rot)
  return { x: item.c.x + p.x * cs - p.y * sn, y: item.c.y + p.x * sn + p.y * cs }
}

export function planDock(dock: NonNullable<RoboExtras['dock']>): Dock {
  const length = Math.hypot(dock.nx, dock.ny) || 1
  const n = { x: dock.nx / length, y: dock.ny / length }, c = { x: dock.x, y: dock.y }
  const robot = add(c, mul(n, 40))
  return { c, n, d: { x: -n.y, y: n.x }, robot, approach: add(robot, mul(n, 46)) }
}

export function mapFurnitureItem(f: Floor['furniture'][number]): MapFurniture | null {
  const ms = (f as { mapShape?: MapShape }).mapShape
  const rule = RULES.find(([re]) => re.test(f.furnitureId))
  const kind: FurnKind | null = ms?.kind !== undefined ? ms.kind : rule ? rule[1] : 'solid'
  if (!kind) return null
  const cat = CATALOG.get(f.furnitureId)
  const [w, d] = f.size ?? cat?.size ?? [60, 60]
  const c = { x: f.position.x, y: f.position.y }
  const rot = ((f.rotation ?? 0) * Math.PI) / 180
  const corners = ms?.contour && ms.contour.length >= 3 ? ms.contour.map(p => furniturePoint({ c, rot }, p)) : rectCorners(c, w, d, rot)
  return { id: f.id, fid: f.furnitureId, kind, name: f.label ?? cat?.name ?? f.furnitureId, c, w, d, rot, corners, h: ms?.height ?? (rule ? rule[2] : 60), reveal: 4 }
}

export function buildRoboSim(floor: Floor, title = 'Grundriss', planIn?: Partial<CleanPlan> | null, resume?: Resume): RoboSim {
  const F = floor as RoboFloor
  const plan = normPlan(planIn ?? resume?.prev.plan ?? F.robo?.plan)
  /** echte Wohnung (eigener Grundriss mit Roboter-Angaben): keine erfundenen Hindernisse oder Sperrzonen */
  const real = F.roboLayout === 'wohnung' || !!F.robo
  const known = !plan.firstMap || !!resume
  const rand = rng(hashStr(floor.id + ':robo'))
  const src = floor.rooms.filter((r) => (r.zoneType ?? 'indoor') !== 'outdoor' && r.polygon.length >= 3 && polyArea(r.polygon) > 15000)
  if (!src.length) throw new Error('Dieses Geschoss hat noch keine geschlossenen Innenräume.')
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const r of src) for (const p of r.polygon) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y) }
  const PAD = 56
  const ox = Math.floor((minX - PAD) / CELL) * CELL, oy = Math.floor((minY - PAD) / CELL) * CELL
  const W = Math.ceil((maxX + PAD - ox) / CELL), H = Math.ceil((maxY + PAD - oy) / CELL)
  const g = new Grid(ox, oy, W, H)
  src.forEach((r, i) => g.fillPoly(r.polygon, (k) => { g.room[k] = i }))

  const used = new Set<string>()
  const colors = src.map((r) => {
    const hit = NAMED.find(([re]) => re.test(r.name))
    const c = hit && !used.has(hit[1]) ? hit[1] : SPARE.find((s) => !used.has(s)) ?? SPARE[used.size % SPARE.length]
    used.add(c); return c
  })

  const walls = floor.walls.flatMap(wallPieces)
  for (const p of walls) g.fillSeg(p.a, p.b, p.t, p.extA, p.extB, (k) => { g.opq[k] = 1 })

  /* Möbel: Art und Höhe aus mapShape (falls vorhanden), sonst nach Katalog-Id; Kollision nur, wo etwas den Boden berührt */
  const furniture: MapFurniture[] = [], carpets: MapFurniture[] = []
  for (const f of floor.furniture) {
    if (f.hidden) continue
    const item = mapFurnitureItem(f)
    if (!item || g.roomAt(item.c.x, item.c.y) < 0) continue
    const { kind, c, corners, rot } = item
    const ms = (f as { mapShape?: MapShape }).mapShape
    if (kind === 'carpet') { carpets.push(item); g.fillPoly(corners, (k) => { g.carpet[k] = 1 }); continue }
    furniture.push(item)
    if (ms?.collision) {
      for (const sh of ms.collision) {
        const q = furniturePoint(item, sh)
        if (sh.shape === 'disc') g.fillDisc(q, sh.radius, (k) => { g.opq[k] = 2 })
        else g.fillRect(q, sh.width, sh.depth, rot + (((sh.rot ?? 0) * Math.PI) / 180), (k) => { g.opq[k] = 2 })
      }
    } else if (kind === 'solid') g.fillPoly(corners, (k) => { g.opq[k] = 2 })
    else if (kind === 'round') g.fillDisc(c, roundR(item), (k) => { g.opq[k] = 2 })
    else for (const lp of legPoints(item)) g.fillDisc(lp, 3.2, (k) => { g.opq[k] = 2 })
  }

  /* Zonen wie in der Roboter-App: Sperrzonen und virtuelle Wände immer, Wischverbot nur beim Wischen */
  const zones: MapZone[] = []
  const zm = new Uint8Array(g.N)
  const ex = F.robo ?? {}
  for (const z of ex.nogo ?? []) if (z.poly?.length >= 3) { const poly = z.poly.map((p) => ({ x: p.x, y: p.y })); zones.push({ kind: 'nogo', poly, c: centroid(poly), label: 'Sperrzone' + (z.label ? ' · ' + z.label : '') }); g.fillPoly(poly, (k) => { zm[k] |= 1 }) }
  for (const z of ex.noMop ?? []) if (z.poly?.length >= 3) { const poly = z.poly.map((p) => ({ x: p.x, y: p.y })); zones.push({ kind: 'nomop', poly, c: centroid(poly), label: 'Wischverbot' + (z.label ? ' · ' + z.label : '') }); g.fillPoly(poly, (k) => { zm[k] |= 2 }) }
  for (const v of ex.vwalls ?? []) if (v.a && v.b) { const a = { ...v.a }, b = { ...v.b }; zones.push({ kind: 'vwall', poly: [a, b], a, b, c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, label: 'Virtuelle Wand' + (v.label ? ' · ' + v.label : '') }); g.fillSeg(a, b, 6, 2, 2, (k) => { zm[k] |= 1 }) }

  let mopMask = -1
  const rebuild = (mop: boolean) => {
    for (let k = 0; k < g.N; k++) g.block[k] = g.room[k] < 0 || g.opq[k] || (zm[k] & 1) || (mop && ((zm[k] & 2) || (carpetOff && g.carpet[k]))) ? 1 : 0
    g.distance(); mopMask = mop ? (carpetOff ? 2 : 1) : 0
  }
  let carpetOff = false
  const mask = (mop: boolean, avoid = false) => { carpetOff = mop && avoid; if (mopMask !== (mop ? (carpetOff ? 2 : 1) : 0)) rebuild(mop) }
  rebuild(false)
  const dock = ex.dock ? planDock(ex.dock) : placeDock(g, walls, src)
  g.fillRect(dock.c, 46, 40, Math.atan2(dock.d.y, dock.d.x), (k) => { if (!g.opq[k]) g.opq[k] = 3 })
  rebuild(false)
  if (!real) {
    const ng = placeNogo(g, src, dock)
    if (ng) { zones.push({ kind: 'nogo', poly: ng.poly, c: ng.c, label: ng.label }); g.fillPoly(ng.poly, (k) => { zm[k] |= 1 }); rebuild(false) }
  }
  const baseReach = reachRooms(g, dock.robot)
  const obstacles = real ? [] : placeObstacles(g, src, dock, rand, (o) => {
    const cells: number[] = []
    g.fillDisc(o.p, o.r, (k) => { if (!g.opq[k]) { g.opq[k] = 4; cells.push(k) } })
    rebuild(false)
    const now = reachRooms(g, dock.robot)
    for (const r of baseReach) if (!now.has(r)) { for (const k of cells) g.opq[k] = 0; rebuild(false); return false }
    return true
  })

  /* Räume: Beschriftung am freiesten Punkt, Aussichtspunkte für die Kartierung */
  const pole = new Int32Array(src.length).fill(-1), poleC = new Float32Array(src.length)
  const cellsOf: number[][] = src.map(() => [])
  for (let k = 0; k < g.N; k++) {
    const r = g.room[k]; if (r < 0) continue
    if (g.clear[k] > poleC[r]) { poleC[r] = g.clear[k]; pole[r] = k }
    if (g.clear[k] >= 36) cellsOf[r].push(k)
  }
  const rooms: MapRoom[] = src.map((r, i) => {
    const poly = r.polygon.map((p) => ({ x: p.x, y: p.y }))
    const area = polyArea(poly) / 10000
    const label = pole[i] >= 0 ? { x: g.cx(pole[i]), y: g.cy(pole[i]) } : centroid(poly)
    const vps: V2[] = []
    if (poleC[i] >= SAFE) {
      vps.push(label)
      if (area > 20) {
        let bk = -1, bd = 0
        for (const k of cellsOf[i]) { const d = Math.hypot(g.cx(k) - label.x, g.cy(k) - label.y); if (d > bd) { bd = d; bk = k } }
        if (bk >= 0 && bd > 260) vps.push({ x: g.cx(bk), y: g.cy(bk) })
      }
    }
    const set = roomSetOf(plan, r.id)
    return {
      id: r.id, name: r.name || `Raum ${i + 1}`, poly, area, color: colors[i], idx: i, label, order: 0, viewpoints: vps,
      sStart: 0, sEnd: 0, tStart: 0, tEnd: 0, reveal: 4, skipped: poleC[i] < SAFE ? 'zu eng für den Roboter' : set.skip ? 'ausgelassen' : undefined,
      carpet: carpets.some((c) => g.roomAt(c.c.x, c.c.y) === i), set, water: 0,
    }
  })

  /* ══ Fahrt: Schlüsselbilder ══ */
  const kt: number[] = [], kx: number[] = [], ky: number[] = [], kh: number[] = [], ks: number[] = []
  const kk: number[] = [], kr: number[] = [], kp: number[] = [], kc: number[] = [], kb: number[] = [], kpa: number[] = [], krev: number[] = []
  const kw: number[] = [], km: number[] = [], kf: number[] = [], ka: number[] = []
  /** überstrichene Zellen (Bürste/Mopp ±11 cm) → gereinigte Fläche wie in der App */
  const cov = new Uint8Array(g.N)
  let covered = 0
  const COV_R = 11, covOff: number[] = []
  for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if ((i * CELL) ** 2 + (j * CELL) ** 2 <= COV_R * COV_R) covOff.push(j * W + i)
  const stamp = (px: number, py: number) => {
    const c = g.idx(px, py); if (c < 0) return
    for (const o of covOff) { const k = c + o; if (k >= 0 && k < g.N && !cov[k] && g.room[k] >= 0 && !g.opq[k]) { cov[k] = 1; covered++ } }
  }
  let t = 0, s = 0, x = dock.robot.x, y = dock.robot.y, h = Math.atan2(dock.n.y, dock.n.x), bat = 100, tank = TANK_ML
  const T: RoboSim['T'] = { mapEnd: 0, cleanStart: 0, cleanEnd: 0, returnEnd: 0, emptyEnd: 0, chargeEnd: 0, breaks: [] }
  const ev: MapEvent[] = []
  const units: SimUnit[] = []
  const roomS = rooms.map(() => [Infinity, -Infinity, Infinity, -Infinity])
  const de1 = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  let dry = false, waterLow = false, clean = false
  const carpetSeen = new Set<number>()
  const push = (k: Kind, par: number, rev: boolean, pa: number, m: number, f: number) => {
    const ci = g.idx(x, y)
    kt.push(t); kx.push(x); ky.push(y); kh.push(h); ks.push(s / 100); kk.push(k); kr.push(ci >= 0 ? g.room[ci] : -1)
    kp.push(par); kc.push(ci >= 0 ? g.carpet[ci] : 0); kb.push(bat); kpa.push(pa); krev.push(rev ? 1 : 0)
    kw.push(tank); km.push(m); kf.push(f); ka.push((covered * CELL * CELL) / 10000)
  }
  const de0 = (v: number) => Math.round(v).toLocaleString('de-DE')
  const drainAt = (dt: number, f: number, m: number, boost: boolean) => {
    const fan = boost ? 'max' : FAN_OF[f]
    bat = Math.max(3, bat - (dt / 60) * ((fan ? DRAIN[fan] : 0.42) + (m ? 0.1 : 0)))
  }

  /** Fährt eine Liste ab. Gibt den Index zurück, an dem der Akku leer wurde (dann Zwischenladen), sonst -1. */
  const drive = (list: Array<DPt | Spin>, checkBat: boolean): number => {
    for (let ii = 0; ii < list.length; ii++) {
      const it = list[ii]
      if (isSpin(it)) {
        const m = Math.max(2, Math.ceil(Math.max(Math.abs(it.spin), 0.01) / (Math.PI / 18)))
        for (let q = 0; q < m; q++) { h += it.spin / m; t += it.dur / m; drainAt(it.dur / m, 0, 0, false); push(it.k, 0, false, 0, 0, 0) }
        continue
      }
      const itf = it.f || 0, itm = it.m || 0
      const dx = it.x - x, dy = it.y - y, L = Math.hypot(dx, dy)
      if (L < 0.05) continue
      const dir = Math.atan2(dy, dx), want = it.rev ? dir + Math.PI : dir
      const dh0 = wrap(want - h)
      const mop = itm > 0 && !dry ? itm : 0
      if (Math.abs(dh0) > 0.35) {
        const tt = Math.abs(dh0) / W_MAX, m = Math.max(2, Math.ceil(Math.abs(dh0) / (Math.PI / 18)))
        for (let q = 0; q < m; q++) { h += dh0 / m; t += tt / m; drainAt(tt / m, itf, mop, false); push(it.k, it.p, !!it.rev, itf && clean ? FAN_PA[FAN_OF[itf]!] : 0, mop, itf) }
      }
      const m = Math.max(1, Math.ceil(L / STEP)), ds = L / m
      const v0 = it.rev ? V_REV : it.ym ? V_Y : it.k === 0 ? V_MAP : it.k === 1 ? V_TRANSIT : it.k === 2 ? V_EDGE : it.k === 3 ? V_LANE : V_RETURN
      for (let q = 1; q <= m; q++) {
        x += dx / m; y += dy / m; s += ds
        const step = Math.max(-0.12, Math.min(0.12, wrap(want - h)))
        h += step
        const ci = g.idx(x, y), carpet = ci >= 0 && g.carpet[ci] === 1
        const mNow = itm > 0 && !dry && !carpet ? itm : 0
        const v = v0 * (carpet ? 0.85 : 1) * (mNow && (it.k === 2 || it.k === 3) && !it.ym ? MOP_SLOW : 1) / (1 + 5 * Math.abs(step))
        const dt = Math.max(ds / v, Math.abs(step) / W_MAX)
        t += dt
        const boost = carpet && plan.boost && itf > 0 && clean
        const pa = !clean || !itf ? 0 : boost ? FAN_PA.max : FAN_PA[FAN_OF[itf]!]
        drainAt(dt, itf, mNow, boost)
        if (mNow && (it.k === 2 || it.k === 3)) {
          const used = WATER_RATE[WATER_OF[mNow]] * dt
          tank = Math.max(0, tank - used)
          if (it.r >= 0) rooms[it.r].water = (rooms[it.r].water ?? 0) + used
          if (!waterLow && tank < TANK_ML * 0.15) { waterLow = true; ev.push({ t, kind: 'water', title: 'Wassertank fast leer', detail: `noch ${Math.round(tank)} ml`, room: it.r }) }
          if (tank <= 0 && !dry) { dry = true; ev.push({ t, kind: 'water', title: 'Wassertank leer', detail: 'Wischt nicht weiter, saugt weiter', room: it.r }) }
        }
        if (clean && (it.k === 2 || it.k === 3) && (itf > 0 || itm > 0)) stamp(x, y)
        push(it.k, it.p, !!it.rev, pa, mNow, itf)
        if (clean && it.r >= 0 && (it.k === 2 || it.k === 3)) {
          const rs = roomS[it.r]; rs[0] = Math.min(rs[0], s / 100); rs[1] = s / 100; rs[2] = Math.min(rs[2], t); rs[3] = t
          if (carpet && !carpetSeen.has(it.r)) { carpetSeen.add(it.r); ev.push({ t, kind: 'carpet', title: 'Teppich erkannt', detail: [itf > 0 && plan.boost ? `Saugkraft auf Max (${de0(FAN_PA.max)} Pa)` : '', itm > 0 ? 'Wasser pausiert' : ''].filter(Boolean).join(' · ') || undefined, room: it.r }) }
        }
        if (checkBat && bat < LOW_BAT) return ii
      }
    }
    return -1
  }

  /* Wegstücke bauen */
  const P = (p: V2, d: Drv): DPt => ({ x: p.x, y: p.y, ...d })
  const toPts = (pts: V2[], d: Drv) => pts.slice(1).map((p) => P(p, d))
  const rounded = (pts: DPt[], radius: number) => roundRun(g, { x, y }, pts as unknown as PPt[], radius, ROBOT_R + 0.8) as unknown as DPt[]
  const path = (to: V2): V2[] => {
    const from = { x, y }
    if (dist(from, to) < 0.5) return [from]
    if (los(g, from, to, SAFE - 0.6)) return [from, to]
    return astar(g, from, to) ?? [from, to]
  }

  /** Zwischenladen: zur Station, bis 80 % laden, zurück an dieselbe Stelle */
  const recharge = (mop: boolean) => {
    const at = { x, y }, ta = t, wasClean = clean
    ev.push({ t, kind: 'lowbat', title: `Akku ${Math.round(bat)} % – zurück zum Laden`, detail: `Lädt bis ${RESUME_BAT} % und macht hier weiter` })
    mask(false)
    clean = false
    drive(rounded(toPts(path(dock.approach), { k: 4, p: 0, r: -1, m: 0, f: 0 }), 14), false)
    drive([P(dock.robot, { k: 4, p: 0, r: -1, rev: true, m: 0, f: 0 })], false)
    const td = t, dur = ((RESUME_BAT - bat) / CHARGE) * 60
    ev.push({ t: td, kind: 'dock', title: 'Angedockt – lädt zwischendurch', detail: `bis ${RESUME_BAT} % · etwa ${Math.round(dur / 60)} min` })
    t += dur; bat = RESUME_BAT; push(4, 0, false, 0, 0, 0)
    const tr = t
    ev.push({ t: tr, kind: 'charge', title: 'Setzt die Reinigung fort', detail: `${RESUME_BAT} % Akku` })
    drive([P(dock.approach, { k: 1, p: 0, r: -1, m: 0, f: 0 })], false)
    mask(mop)
    drive(rounded(toPts(path(at), { k: 1, p: 0, r: -1, m: 0, f: 0 }), 14), false)
    T.breaks!.push({ a: ta, dock: td, resume: tr, b: t })
    clean = wasClean
  }
  /** Eine Liste mit Akku-Prüfung abfahren; bei leerem Akku zwischenladen und den Rest fortsetzen */
  const driveClean = (list: DPt[], mop: boolean) => {
    let rest: DPt[] = list
    for (let guard = 0; guard < 6 && rest.length; guard++) {
      const cut = drive(rest, true)
      if (cut < 0) return
      rest = rest.slice(cut)
      recharge(mop)
    }
    if (rest.length) drive(rest, false)
  }

  /* ── 0 · Start ── */
  let orderNo = 0, laneCount = 0, edgeCount = 0
  let todoRooms: number[] | null = null
  let rounds: number[] = plan.work === 'sweep_then_mop' ? [0, 1] : [0]
  let skipRoom = -1
  if (resume) {
    // Vorgeschichte übernehmen bis zum Zeitpunkt t, dann von dort weiter
    const pv = resume.prev, ts = Math.max(0, Math.min(resume.t, pv.T.cleanEnd))
    let i = 0
    while (i < pv.n && pv.kt[i] <= ts) {
      kt.push(pv.kt[i]); kx.push(pv.kx[i]); ky.push(pv.ky[i]); kh.push(pv.kh[i]); ks.push(pv.ks[i]); kk.push(pv.kk[i]); kr.push(pv.kr[i])
      kp.push(pv.kp[i]); kc.push(pv.kc[i]); kb.push(pv.kb[i]); kpa.push(pv.kpa[i]); krev.push(pv.krev[i])
      kw.push(pv.kw ? pv.kw[i] : TANK_ML); km.push(pv.km ? pv.km[i] : 0); kf.push(pv.kf ? pv.kf[i] : 0)
      if ((pv.kk[i] === 2 || pv.kk[i] === 3) && ((pv.kf?.[i] ?? 1) > 0 || (pv.km?.[i] ?? 0) > 0)) stamp(pv.kx[i], pv.ky[i])
      ka.push((covered * CELL * CELL) / 10000)
      i++
    }
    const st = sampleSim(pv, ts, newState())
    t = ts; x = st.x; y = st.y; h = st.h; s = st.s * 100; bat = st.battery; tank = st.water ?? TANK_ML
    push(st.kind, 0, false, st.pa, 0, 0)
    T.mapEnd = Math.min(pv.T.mapEnd, ts); T.cleanStart = Math.min(pv.T.cleanStart, ts)
    T.breaks = (pv.T.breaks ?? []).filter((b) => b.b <= ts)
    for (const e of pv.events) if (e.t <= ts && e.kind !== 'done') ev.push(e)
    for (const u of pv.units ?? []) if (u.tStart <= ts) units.push({ ...u, tEnd: Math.min(u.tEnd, ts), sEnd: Math.min(u.sEnd, st.s) })
    pv.rooms.forEach((r, ri) => {
      const me = rooms[ri]; if (!me || !r.order || r.tStart > ts) return
      roomS[ri] = [r.sStart, Math.min(r.sEnd, st.s), r.tStart, Math.min(r.tEnd, ts)]
      me.order = r.order; me.water = r.water ?? 0
      orderNo = Math.max(orderNo, r.order)
    })
    dry = tank <= 0; waterLow = tank < TANK_ML * 0.15
    const curU = (pv.units ?? []).find((u) => u.tStart <= ts && ts < u.tEnd)
    if (resume.action === 'home') {
      todoRooms = []; rounds = []
      ev.push({ t, kind: 'return', title: 'Zur Station gerufen', detail: 'Reinigung beendet' })
    } else {
      skipRoom = curU?.room ?? (st.room >= 0 ? st.room : -1)
      const curRound = curU?.round ?? 0
      rounds = rounds.filter((r) => r >= curRound)
      // in dieser Runde: nur Räume, deren Durchgang noch nicht begonnen hat
      const begun = new Set((pv.units ?? []).filter((u) => u.round === curRound && u.tStart <= ts).map((u) => u.room))
      todoRooms = rooms.filter((r) => !begun.has(r.idx)).map((r) => r.idx)
      if (skipRoom >= 0) {
        const r = rooms[skipRoom]
        ev.push({ t, kind: 'skip', title: `${r.name} ausgelassen`, detail: 'Weiter mit dem nächsten Raum', room: skipRoom })
      }
    }
    clean = true
  } else {
    push(1, 0, false, 0, 0, 0)
    ev.push({ t: 0, kind: 'start', title: 'Reinigung gestartet', detail: `${WORK_DE[plan.work]} · ${plan.custom ? 'Benutzerdefiniert' : 'Autom. Reinigung'}${plan.label ? ' · ' + plan.label : ''}` })
    ev.push({ t: 0.5, kind: 'undock', title: 'Verlässt die Station' })
    drive([P(dock.approach, { k: 1, p: 0, r: -1, m: 0, f: 0 })], false)
    if (plan.firstMap) {
      ev.push({ t, kind: 'start', title: 'Kartierung gestartet', detail: 'LiDAR 360° · Reichweite 8 m' })
      const vps = rooms.filter((r) => !r.skipped).flatMap((r) => r.viewpoints.map((p) => ({ p, r: r.idx })))
      const reach = new Set<number>()
      while (vps.length) {
        let bi = 0, bd = Infinity
        vps.forEach((v, i) => { const d = dist({ x, y }, v.p); if (d < bd) { bd = d; bi = i } })
        const v = vps.splice(bi, 1)[0]
        const pth = astar(g, { x, y }, v.p)
        if (!pth) continue
        reach.add(v.r)
        drive(rounded(toPts(pth, { k: 0, p: 0, r: v.r, m: 0, f: 0 }), 14), false)
        drive([{ spin: Math.PI * 2 * (rand() < 0.5 ? 1 : -1), dur: 6.5, k: 0, r: v.r }], false)
      }
      for (const r of rooms) if (!r.skipped && !reach.has(r.idx)) r.skipped = 'nicht erreichbar'
    } else {
      drive([{ spin: Math.PI * 1.65, dur: 6.2, k: 0, r: -1 }], false)
      for (const r of rooms) if (!r.skipped && !baseReach.has(r.idx)) r.skipped = 'nicht erreichbar'
    }
    T.mapEnd = t; T.cleanStart = t
    if (known) ev.push({ t, kind: 'map', title: 'Position bestimmt', detail: `Karte · ${rooms.length} Räume · ${de1(rooms.reduce((a, r) => a + r.area, 0))} m²` })
    else ev.push({ t, kind: 'map', title: 'Karte erstellt', detail: `${rooms.filter((r) => !r.skipped).length} Räume · ${de1(rooms.reduce((a, r) => a + r.area, 0))} m²` })
    clean = true
  }

  /* ── 1 · Reinigung: je Raum und Durchgang Rand, dann Bahnen (bei Y-Wischen im Y-Muster) ── */
  const orderIdx = new Map(plan.order.map((id, i) => [id, i] as const))
  for (const round of rounds) {
    const todo = rooms.filter((r) => !r.skipped && r.idx !== skipRoom && (todoRooms === null || round !== rounds[0] || todoRooms.includes(r.idx)))
    while (todo.length) {
      let bi = 0, bd = Infinity
      mask(false)
      todo.forEach((r, i) => {
        const o = plan.custom && orderIdx.has(r.id) ? orderIdx.get(r.id)! * 1e6 : 9e8
        const pth = astar(g, { x, y }, r.label)
        const d = o + (pth ? pathLen(pth) : 5e5 + dist({ x, y }, r.label))
        if (d < bd) { bd = d; bi = i }
      })
      const room = todo.splice(bi, 1)[0], k = room.idx
      const set = room.set ?? roomSetOf(plan, room.id)
      let vac = plan.work !== 'mop', water: Water = set.water
      if (plan.work === 'sweep') water = 'closed'
      if (plan.work === 'mop' && water === 'closed') water = 'low'
      if (plan.work === 'sweep_then_mop') { if (round === 0) water = 'closed'; else { vac = false; if (water === 'closed') continue } }
      const mop = water !== 'closed'
      const yMop = mop && set.yMop
      const fi = vac ? FAN_I[set.fan] : 0, mi = WATER_I[water]
      const avoid = mop && (plan.avoidCarpet || !vac)
      mask(mop, avoid)
      if (avoid && room.carpet) ev.push({ t, kind: 'carpet', title: `Teppich in ${room.name} bleibt trocken`, detail: 'Wird beim Wischen umfahren', room: k })
      const bb = bbOf(room.poly)
      const longX = bb.maxX - bb.minX >= bb.maxY - bb.minY
      let didAny = false
      for (let pass = 0; pass < set.passes; pass++) {
        const loops = pass === 0 ? contours(g, k, EDGE_CLR).map(closeLoop).filter((l) => pathLen(l) > 150).sort((a, b) => pathLen(b) - pathLen(a)).slice(0, 4) : []
        const spans = laneSpans(g, k, bb, longX !== (pass % 2 === 1))
        if (!loops.length && !spans.length) break
        didAny = true
        const u0: SimUnit = { room: k, round, pass: pass + 1, passes: set.passes, vac, water, fan: set.fan, yMop, tStart: t, tEnd: t, sStart: s / 100, sEnd: s / 100 }
        if (!room.order) room.order = ++orderNo
        const what = [vac ? `Saugen ${FAN_DE[set.fan]}` : 'ohne Saugen', mop ? `Wasser ${WATER_DE[water]}${yMop ? ' · Y-Wischen' : ''}` : 'trocken'].join(' · ')
        ev.push({ t, kind: 'clean', title: `${round === 1 ? 'Wischt' : 'Reinigt'} ${room.name}${set.passes > 1 ? ` · ${pass + 1}/${set.passes}` : ''}`, detail: pass === 0 ? `${what} · Rand zuerst` : `${what} · quer zur ersten Runde`, room: k })
        const run: DPt[] = []
        let pos = { x, y }
        const go = (to: V2) => {
          if (dist(pos, to) < 0.5) return
          if (los(g, pos, to, SAFE - 0.6)) { run.push(P(to, { k: 1, p: 0, r: k, m: 0, f: fi })); pos = to; return }
          const pth = astar(g, pos, to) ?? [pos, to]
          for (const q of pth.slice(1)) run.push(P(q, { k: 1, p: 0, r: k, m: 0, f: fi }))
          pos = to
        }
        for (const loop of loops) {
          let si = 0, sd = Infinity
          loop.forEach((q, i) => { const d = dist(pos, q); if (d < sd) { sd = d; si = i } })
          go(loop[si])
          const n = loop.length - 1
          for (let q = 1; q <= n; q++) run.push(P(loop[(si + q) % n], { k: 2, p: 0, r: k, m: mi, f: fi }))
          pos = loop[si]; edgeCount++
        }
        let lane = 0
        for (const sp of orderSpans(spans, pos)) {
          if (dist(pos, sp.from) > 0.5) {
            if (dist(pos, sp.from) < LANE * 3.6 && los(g, pos, sp.from, SAFE - 0.6)) run.push(P(sp.from, { k: 3, p: lane % 2, r: k, m: mi, f: fi }))
            else go(sp.from)
          }
          lane++
          const base: Drv = { k: 3, p: lane % 2, r: k, m: mi, f: fi }
          if (yMop) run.push(...yWiggle(g, sp.from, sp.to, base))
          else run.push(P(sp.to, base))
          pos = sp.to
        }
        laneCount += lane
        driveClean(yMop ? roundYmop(g, { x, y }, run) : rounded(run, 9), mop)
        u0.tEnd = t; u0.sEnd = s / 100
        units.push(u0)
      }
      if (!didAny && !room.order) room.skipped = avoid && room.carpet ? 'Teppich – beim Wischen ausgelassen' : 'zu eng für den Roboter'
      else if (didAny) {
        const us = units.filter((u) => u.room === k && u.round === round)
        const brk = (T.breaks ?? []).reduce((acc, br) => acc + Math.max(0, Math.min(t, br.b) - Math.max(us[0]?.tStart ?? t, br.a)), 0)
        ev.push({ t, kind: 'roomdone', title: `${room.name} ${round === 1 ? 'gewischt' : 'fertig'}`, detail: `${de1(room.area)} m² · ${Math.max(1, Math.round((t - (us[0]?.tStart ?? t) - brk) / 60))} min${room.water ? ` · ${Math.round(room.water)} ml Wasser` : ''}`, room: k })
      }
    }
  }
  T.cleanEnd = t
  clean = false

  /* ── 2 · Rückkehr: zur Station, wenden, rückwärts einparken ── */
  mask(false)
  ev.push({ t: t + 0.01, kind: 'return', title: 'Rückkehr zur Station' })
  drive(rounded(toPts(path(dock.approach), { k: 4, p: 0, r: -1, m: 0, f: 0 }), 14), false)
  drive([P(dock.robot, { k: 4, p: 0, r: -1, rev: true, m: 0, f: 0 })], false)
  T.returnEnd = t
  T.emptyEnd = t + (plan.dustCollect ? EMPTY_S : 0)
  T.chargeEnd = T.emptyEnd + ((100 - bat) / CHARGE) * 60
  rooms.forEach((r, i) => {
    const rs = roomS[i]
    if (rs[0] < Infinity) { r.sStart = rs[0]; r.sEnd = rs[1]; r.tStart = rs[2]; r.tEnd = rs[3] }
    else if (!r.skipped) { r.skipped = i === skipRoom ? 'ausgelassen' : resume?.action === 'home' ? 'abgebrochen' : 'nicht erreicht'; r.order = 0 }
  })
  if (skipRoom >= 0 && rooms[skipRoom].order) rooms[skipRoom].skipped = 'ausgelassen'
  const inBreak = (a: number, b: number) => (T.breaks ?? []).reduce((acc, br) => acc + Math.max(0, Math.min(b, br.b) - Math.max(a, br.a)), 0)
  for (const r of rooms) r.dur = units.filter((u) => u.room === r.idx).reduce((acc, u) => acc + (u.tEnd - u.tStart) - inBreak(u.tStart, u.tEnd), 0)
  const n = kt.length
  const K = {
    kt: Float32Array.from(kt), kx: Float32Array.from(kx), ky: Float32Array.from(ky), kh: Float32Array.from(kh), ks: Float32Array.from(ks),
    kk: Uint8Array.from(kk), kr: Int8Array.from(kr), kp: Uint8Array.from(kp), kc: Uint8Array.from(kc), kb: Float32Array.from(kb), kpa: Float32Array.from(kpa), krev: Uint8Array.from(krev),
    kw: Float32Array.from(kw), km: Uint8Array.from(km), kf: Uint8Array.from(kf), ka: Float32Array.from(ka),
  }

  /* ── Erkundung: wann sieht der LiDAR welchen Fleck zum ersten Mal (bekannte Karte: alles von Anfang an) ── */
  const seen = new Float32Array(g.N).fill(known ? -1 : 4)
  if (!known) {
    const mapT = Math.max(1, T.mapEnd), restT = Math.max(1, T.returnEnd - T.mapEnd)
    let lx = Infinity, ly = Infinity
    for (let i = 0; i < n; i++) {
      const mapping = K.kt[i] <= T.mapEnd, sp = mapping ? 12 : 90
      if ((K.kx[i] - lx) ** 2 + (K.ky[i] - ly) ** 2 < sp * sp && i !== n - 1) continue
      lx = K.kx[i]; ly = K.ky[i]
      const tn = mapping ? K.kt[i] / mapT : 1 + (K.kt[i] - T.mapEnd) / restT
      const rays = mapping ? 256 : 96
      for (let q = 0; q < rays; q++) {
        const a = (q / rays) * Math.PI * 2 + (i % 7) * 0.013, cx = Math.cos(a), cy = Math.sin(a)
        for (let d = 2; d < RANGE; d += 3) {
          const k = g.idx(lx + cx * d, ly + cy * d); if (k < 0) break
          const v = tn + (d / RANGE) * 0.016
          if (v < seen[k]) seen[k] = v
          if (g.opq[k]) break
        }
      }
    }
  }
  const perRoom: number[][] = rooms.map(() => [])
  for (let k = 0; k < g.N; k++) { const r = g.room[k]; if (r >= 0 && !g.opq[k]) perRoom[r].push(seen[k]) }
  rooms.forEach((r, i) => { const v = perRoom[i].sort((a, b) => a - b); r.reveal = v.length ? v[Math.floor(v.length * 0.55)] : 4 })
  for (const f of [...furniture, ...carpets]) {
    let best = 4
    g.fillRect(f.c, f.w + 24, f.d + 24, f.rot, (k) => { if (seen[k] < best) best = seen[k] })
    f.reveal = best
  }
  const revealAt = (p: V2, r: number) => { let best = 4; g.fillDisc(p, r, (k) => { if (seen[k] < best) best = seen[k] }); return best }
  const dockReveal = revealAt(dock.c, 60)
  obstacles.forEach((o) => { o.reveal = revealAt(o.p, o.r + 14) })

  /* ── Staub ── */
  const free: number[] = []
  for (let k = 0; k < g.N; k++) if (g.room[k] >= 0 && !g.opq[k] && g.clear[k] > 1.5) free.push(k)
  const freeArea = (free.length * CELL * CELL) / 10000
  const target = Math.round(Math.min(9000, Math.max(2600, freeArea * 64)))
  const roomW = rooms.map((r) => (/küche|kueche|kitchen/i.test(r.name) ? 1.8 : /flur|diele|garderobe|entr|eingang/i.test(r.name) ? 1.55 : /wohn|essen|ess/i.test(r.name) ? 1.2 : /bad|wc/i.test(r.name) ? 0.85 : 0.7))
  const hot = furniture.filter((f) => /^(table-dining|kitchen|sofa|barstool|shoe|dresser)|esstisch|kuech|sofa|schuh|kommode|couch/.test(f.fid)).map((f) => ({ p: f.c, s: Math.max(f.w, f.d) * 0.55 }))
  for (const c of carpets) hot.push({ p: c.c, s: Math.max(c.w, c.d) * 0.4 })
  const dxs: number[] = [], dys: number[] = [], dsz: number[] = [], dtone: number[] = []
  for (let tries = 0; dxs.length < target && tries < target * 30 && free.length; tries++) {
    let px: number, py: number
    if (hot.length && rand() < 0.36) {
      const hs = hot[Math.floor(rand() * hot.length)], a = rand() * Math.PI * 2, rr = Math.sqrt(-2 * Math.log(Math.max(1e-6, rand()))) * hs.s * 0.5
      px = hs.p.x + Math.cos(a) * rr; py = hs.p.y + Math.sin(a) * rr
    } else {
      const k = free[Math.floor(rand() * free.length)]
      if (rand() > roomW[g.room[k]] / 1.8) continue
      px = g.cx(k) + (rand() - 0.5) * CELL; py = g.cy(k) + (rand() - 0.5) * CELL
    }
    const k = g.idx(px, py); if (k < 0 || g.room[k] < 0 || g.opq[k] || g.clear[k] < 1) continue
    dxs.push(px); dys.push(py); dsz.push(rand() > 0.965 ? 2.1 + rand() * 1.2 : 0.55 + rand() * 1.05); dtone.push(rand())
  }
  const HB = 24, bw = Math.ceil((W * CELL) / HB) + 2, bh = Math.ceil((H * CELL) / HB) + 2
  const bOf = (px: number, py: number) => Math.min(bh - 1, Math.max(0, Math.floor((py - oy) / HB))) * bw + Math.min(bw - 1, Math.max(0, Math.floor((px - ox) / HB)))
  const sucks = (i: number) => (K.kk[i] === 2 || K.kk[i] === 3) && K.kf[i] > 0
  const bStart = new Int32Array(bw * bh + 1)
  for (let i = 0; i < n; i++) if (sucks(i)) bStart[bOf(K.kx[i], K.ky[i]) + 1]++
  for (let b = 0; b < bw * bh; b++) bStart[b + 1] += bStart[b]
  const bFill = bStart.slice(), bIdx = new Int32Array(bStart[bw * bh])
  for (let i = 0; i < n; i++) if (sucks(i)) bIdx[bFill[bOf(K.kx[i], K.ky[i])]++] = i
  const collect = new Float32Array(dxs.length).fill(1e9)
  for (let q = 0; q < dxs.length; q++) {
    const bi = Math.floor((dxs[q] - ox) / HB), bj = Math.floor((dys[q] - oy) / HB)
    let best = 1e9
    for (let jj = bj - 1; jj <= bj + 1; jj++) for (let ii = bi - 1; ii <= bi + 1; ii++) {
      if (ii < 0 || jj < 0 || ii >= bw || jj >= bh) continue
      const b = jj * bw + ii
      for (let z = bStart[b]; z < bStart[b + 1]; z++) {
        const i = bIdx[z]
        if ((K.kx[i] - dxs[q]) ** 2 + (K.ky[i] - dys[q]) ** 2 <= BRUSH * BRUSH && K.ks[i] < best) best = K.ks[i]
      }
    }
    collect[q] = best
  }
  const dirt = new Float32Array(g.N)
  for (let q = 0; q < dxs.length; q++) {
    const ci = Math.floor((dxs[q] - ox) / CELL), cj = Math.floor((dys[q] - oy) / CELL), wq = dsz[q]
    for (let jj = -4; jj <= 4; jj++) for (let ii = -4; ii <= 4; ii++) {
      const i2 = ci + ii, j2 = cj + jj; if (i2 < 0 || j2 < 0 || i2 >= W || j2 >= H) continue
      dirt[j2 * W + i2] += wq * Math.exp(-(ii * ii + jj * jj) / 7)
    }
  }
  const sorted = Array.from(dirt.filter((v) => v > 0)).sort((a, b) => a - b)
  const p97 = sorted.length ? sorted[Math.floor(sorted.length * 0.97)] : 1
  for (let k = 0; k < g.N; k++) dirt[k] = g.room[k] < 0 ? 0 : Math.min(1, dirt[k] / p97)

  /* ── Hindernisse: wann erkennt die Kamera sie ── */
  for (const o of obstacles) {
    for (let i = 0; i < n; i++) {
      if (K.kt[i] < T.cleanStart) continue
      const ex2 = o.p.x - K.kx[i], ey = o.p.y - K.ky[i]
      if (ex2 * ex2 + ey * ey < 105 * 105 && Math.abs(wrap(Math.atan2(ey, ex2) - K.kh[i])) < 1.1) { o.detectT = K.kt[i]; break }
    }
    if (!Number.isFinite(o.detectT)) for (let i = 0; i < n; i++) { if ((o.p.x - K.kx[i]) ** 2 + (o.p.y - K.ky[i]) ** 2 < 150 * 150) { o.detectT = K.kt[i]; break } }
  }

  /* ── Protokoll ── */
  const totalArea = rooms.reduce((a, r) => a + r.area, 0)
  const cleanArea = rooms.reduce((a, r) => a + (r.order ? r.area : 0), 0)
  for (const o of obstacles) if (Number.isFinite(o.detectT) && (!resume || o.detectT > resume.t)) ev.push({ t: o.detectT, kind: 'obstacle', title: `${o.label} erkannt`, detail: `KI-Kamera · ${Math.round(o.conf * 100)} % · wird umfahren`, room: o.room })
  for (const z of zones) {
    const near = z.kind === 'vwall' ? 60 : 45
    const zc = z.kind === 'vwall' ? null : z.poly
    for (let i = 0; i < n; i++) {
      if (K.kt[i] < T.cleanStart || (resume && K.kt[i] <= resume.t)) continue
      const p = { x: K.kx[i], y: K.ky[i] }
      const d = zc ? distPoly(p, zc) : distSeg(p, z.a!, z.b!)
      if (d < near && (z.kind !== 'nomop' || K.km[i] > 0)) {
        ev.push({ t: K.kt[i], kind: 'nogo', title: z.kind === 'nomop' ? 'Wischverbot beachtet' : z.kind === 'vwall' ? 'Virtuelle Wand beachtet' : 'Sperrzone respektiert', detail: z.label.replace(/^[^·]*· ?/, '') || undefined, room: K.kr[i] >= 0 ? K.kr[i] : undefined })
        break
      }
    }
  }
  if (!resume || resume.action === 'skip') ev.push({ t: T.cleanEnd, kind: 'done', title: 'Reinigung abgeschlossen', detail: `${de1((covered * CELL * CELL) / 10000)} m² · ${Math.round((T.cleanEnd - T.cleanStart) / 60)} min${TANK_ML - tank > 1 ? ` · ${Math.round(TANK_ML - tank)} ml Wasser` : ''}` })
  ev.push({ t: T.returnEnd, kind: 'dock', title: 'Angedockt', detail: plan.dustCollect ? 'Absaugstation leert den Behälter' : 'Lädt' })
  if (plan.dustCollect) ev.push({ t: T.emptyEnd, kind: 'empty', title: 'Behälter geleert', detail: 'Lädt auf 100 %' })
  ev.push({ t: T.chargeEnd, kind: 'charge', title: 'Voll geladen', detail: 'Bereit für die nächste Reinigung' })
  ev.sort((a, b) => a.t - b.t)

  /* ── Kanten für den Live-LiDAR ── */
  const segs: LidarSeg[] = []
  const addPoly = (pts: V2[], k: number, hh: number) => { for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, k, h: hh }) } }
  for (const p of walls) {
    const L = dist(p.a, p.b); if (L < 0.5) continue
    const u = mul(sub(p.b, p.a), 1 / L), nn = { x: -u.y, y: u.x }, ht = p.t / 2
    const a0 = sub(p.a, mul(u, p.extA)), b0 = add(p.b, mul(u, p.extB))
    addPoly([add(a0, mul(nn, ht)), add(b0, mul(nn, ht)), add(b0, mul(nn, -ht)), add(a0, mul(nn, -ht))], 0, 250)
  }
  for (const f of furniture) {
    if (f.kind === 'solid') addPoly(f.corners, 1, f.h)
    else if (f.kind === 'round') addPoly(octagon(f.c, roundR(f)), 1, f.h)
    else for (const lp of legPoints(f)) addPoly(octagon(lp, 3.2, 6), 1, f.h)
  }
  for (const o of obstacles) addPoly(octagon(o.p, o.r), 2, 10)
  addPoly(rectCorners(dock.c, 46, 40, Math.atan2(dock.d.y, dock.d.x)), 3, 46)

  let floorCells = 0
  for (let k = 0; k < g.N; k++) if (g.room[k] >= 0 && !g.opq[k] && !(zm[k] & 1)) floorCells++
  const firstNogo = zones.find((z) => z.kind === 'nogo')
  let mopArea = 0
  for (const r of rooms) if (r.water) mopArea += r.area
  return {
    title, grid: { ox, oy, w: W, h: H, cell: CELL }, rooms, walls, furniture, carpets,
    nogo: firstNogo ? { poly: firstNogo.poly, label: firstNogo.label, c: firstNogo.c } : null,
    dock, dockReveal, obstacles,
    seen, clear: g.clear, dirt, roomGrid: g.room, n, ...K, T,
    dust: { n: dxs.length, x: Float32Array.from(dxs), y: Float32Array.from(dys), size: Float32Array.from(dsz), collect, tone: Float32Array.from(dtone) },
    events: ev, segs, totalArea, cleanArea, pathLen: s / 100,
    stats: { lanes: laneCount, edges: edgeCount, rooms: orderNo, obstacles: obstacles.length, dust: dxs.length },
    zones, plan, known, units, water: { tank: TANK_ML, used: TANK_ML - tank, mopArea }, floorArea: (floorCells * CELL * CELL) / 10000,
  }
}

/** Y-Wischen: nur die Überfahrten abrunden, das Y-Muster selbst bleibt eckig. */
function roundYmop(g: Grid, start: V2, run: DPt[]): DPt[] {
  const out: DPt[] = []
  let buf: DPt[] = [], from = start
  const flush = () => { if (buf.length) { out.push(...(roundRun(g, from, buf as unknown as PPt[], 9, ROBOT_R + 0.8) as unknown as DPt[])); from = buf[buf.length - 1]; buf = [] } }
  for (const q of run) {
    if (q.ym) { flush(); out.push(q); from = q } else buf.push(q)
  }
  flush()
  return out
}

function distSeg(p: V2, a: V2, b: V2) {
  const vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / L2))
  return Math.hypot(p.x - a.x - vx * t, p.y - a.y - vy * t)
}
function distPoly(p: V2, poly: V2[]) {
  if (inPoly(p, poly)) return 0
  let d = Infinity
  for (let i = 0; i < poly.length; i++) d = Math.min(d, distSeg(p, poly[i], poly[(i + 1) % poly.length]))
  return d
}

/* ══════════════════════════════════════════════════════════════════════
   Abtasten zur Laufzeit
   ══════════════════════════════════════════════════════════════════════ */
export interface SimState {
  t: number; i: number; x: number; y: number; h: number; s: number
  kind: Kind; room: number; carpet: boolean; battery: number; pa: number; rev: boolean; phase: Phase
  /** Tankinhalt (ml), Wischstufe 0–3, Saugstufe 0–4 */
  water: number; mop: number; fan: number
  /** gereinigte Fläche bis hierher (m², wie die App zählt) */
  area: number
}
export const newState = (): SimState => ({ t: 0, i: 0, x: 0, y: 0, h: 0, s: 0, kind: 0, room: -1, carpet: false, battery: 100, pa: 0, rev: false, phase: 'map', water: TANK_ML, mop: 0, fan: 0, area: 0 })

export function phaseAt(sim: RoboSim, t: number): Phase {
  const T = sim.T
  if (T.breaks) for (const b of T.breaks) if (t >= b.a && t < b.resume) return t < b.dock ? 'return' : 'charge'
  return t < T.mapEnd ? 'map' : t < T.cleanEnd ? 'clean' : t < T.returnEnd ? 'return' : t < T.emptyEnd ? 'empty' : t < T.chargeEnd ? 'charge' : 'done'
}

export function sampleSim(sim: RoboSim, t: number, o: SimState): SimState {
  const { kt, n } = sim
  let lo = 0, hi = n - 1
  if (t <= kt[0]) hi = 0
  else if (t >= kt[n - 1]) lo = n - 1
  else while (hi - lo > 1) { const m = (lo + hi) >> 1; if (kt[m] <= t) lo = m; else hi = m }
  const i = lo, j = Math.min(n - 1, lo + 1)
  const f = j > i ? Math.min(1, Math.max(0, (t - kt[i]) / Math.max(1e-6, kt[j] - kt[i]))) : 0
  o.t = t; o.i = i
  o.x = sim.kx[i] + (sim.kx[j] - sim.kx[i]) * f
  o.y = sim.ky[i] + (sim.ky[j] - sim.ky[i]) * f
  o.h = sim.kh[i] + (sim.kh[j] - sim.kh[i]) * f
  o.s = sim.ks[i] + (sim.ks[j] - sim.ks[i]) * f
  o.kind = sim.kk[j] as Kind; o.room = sim.kr[j]; o.carpet = sim.kc[j] === 1; o.pa = sim.kpa[j]; o.rev = sim.krev[j] === 1
  o.water = sim.kw ? sim.kw[i] + (sim.kw[j] - sim.kw[i]) * f : TANK_ML
  o.mop = sim.km ? sim.km[j] : 0
  o.fan = sim.kf ? sim.kf[j] : 0
  o.area = sim.ka ? sim.ka[i] + (sim.ka[j] - sim.ka[i]) * f : 0
  const T = sim.T
  o.battery = t <= T.returnEnd ? sim.kb[i] + (sim.kb[j] - sim.kb[i]) * f : t < T.emptyEnd ? sim.kb[n - 1] : Math.min(100, sim.kb[n - 1] + ((t - T.emptyEnd) / 60) * CHARGE)
  o.phase = phaseAt(sim, t)
  if (o.phase !== 'clean') { o.pa = 0; o.mop = 0; if (o.phase !== 'map') o.fan = 0 }
  return o
}

/** Fortschritt eines Raums (0..1) beim Wegmeter s. */
export function roomProgress(r: MapRoom, s: number) {
  if (!r.order) return 0
  if (r.sEnd <= r.sStart) return s >= r.sEnd ? 1 : 0
  return Math.min(1, Math.max(0, (s - r.sStart) / (r.sEnd - r.sStart)))
}

/* ══════════════════════════════════════════════════════════════════════
   Live-Karte: das Raster eines echten Roboters statt eines Grundrisses
   ══════════════════════════════════════════════════════════════════════ */
/** Neutrale Eingabe (Roboter-Pixel); der HomeRun-Client übersetzt /api/map/vector hierher. */
export interface LiveMapInput {
  key: string
  res: number
  origin: [number, number]
  rooms: Array<{ id: number; name: string; rings: Array<Array<[number, number]>>; area: number }>
  walls: Array<[number, number]>
  charger: [number, number] | null
  path: Array<[number, number]>
  nogo: Array<{ mode: number; px: Array<[number, number]> }>
  vwalls: Array<[number, number, number, number]>
  routeLive: boolean
  routeAt: string | number | null
}

const V_LIVE = 30 // cm/s beim Nachzeichnen der echten Route

const niceName = (n: string, i: number) => {
  const m = /^room\s*(\d+)$/i.exec(n.trim())
  return m ? `Raum ${m[1]}` : n.trim() || `Raum ${i + 1}`
}

export function buildLiveSim(m: LiveMapInput, title = 'Live-Karte'): RoboSim {
  const R = m.res > 0 ? m.res : 5
  const C = (x: number, y: number): V2 => ({ x: x * R, y: y * R })
  const src = m.rooms.filter((r) => r.rings.length && r.rings[0].length >= 3 && r.area >= 0.4)
  if (!src.length) throw new Error('Die Karte des Roboters enthält noch keine Räume. Einmal komplett kartieren lassen, dann erneut verbinden.')
  const polys = src.map((r) => r.rings.map((ring) => ring.map(([x, y]) => C(x, y))))

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  const ext = (p: V2) => { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y) }
  for (const rs of polys) for (const p of rs[0]) ext(p)
  for (const [x, y] of m.walls) { ext(C(x, y)); ext(C(x + 1, y + 1)) }
  if (m.charger) ext(C(m.charger[0], m.charger[1]))
  const PAD = 60
  const ox = Math.floor((minX - PAD) / CELL) * CELL, oy = Math.floor((minY - PAD) / CELL) * CELL
  const W = Math.ceil((maxX + PAD - ox) / CELL), H = Math.ceil((maxY + PAD - oy) / CELL)
  if (W * H > 9e6) throw new Error('Die Roboterkarte ist ungewöhnlich groß — bitte die Karte im Roboter prüfen.')
  const g = new Grid(ox, oy, W, H)
  polys.forEach((rs, i) => g.fillPoly(rs[0], (k) => { g.room[k] = i }))
  polys.forEach((rs, i) => rs.slice(1).forEach((hole) => g.fillPoly(hole, (k) => { if (g.room[k] === i) g.room[k] = -1 })))

  /* Wände: Laserpixel ins Raster, als Läufe zu Wandstücken, als Kanten für den LiDAR */
  const cell = new Set<number>()
  const KEY = (x: number, y: number) => y * 65536 + x
  for (const [x, y] of m.walls) cell.add(KEY(x, y))
  for (const [x, y] of m.walls) g.fillRect(C(x + 0.5, y + 0.5), R + 0.6, R + 0.6, 0, (k) => { g.opq[k] = 1 })
  const walls: MapWallPiece[] = []
  const used = new Set<number>()
  const byRow = [...m.walls].sort((a, b) => a[1] - b[1] || a[0] - b[0])
  for (let i = 0; i < byRow.length;) {
    let j = i
    while (j + 1 < byRow.length && byRow[j + 1][1] === byRow[i][1] && byRow[j + 1][0] === byRow[j][0] + 1) j++
    if (j > i) {
      const y = byRow[i][1]
      walls.push({ a: C(byRow[i][0], y + 0.5), b: C(byRow[j][0] + 1, y + 0.5), t: R, win: false, extA: 0, extB: 0 })
      for (let q = i; q <= j; q++) used.add(KEY(byRow[q][0], y))
    }
    i = j + 1
  }
  const rest = m.walls.filter(([x, y]) => !used.has(KEY(x, y))).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  for (let i = 0; i < rest.length;) {
    let j = i
    while (j + 1 < rest.length && rest[j + 1][0] === rest[i][0] && rest[j + 1][1] === rest[j][1] + 1) j++
    const x = rest[i][0]
    walls.push({ a: C(x + 0.5, rest[i][1]), b: C(x + 0.5, rest[j][1] + 1), t: R, win: false, extA: 0, extB: 0 })
    i = j + 1
  }
  // Außenkanten der Wandpixel, zu langen Linien zusammengefasst
  const segs: LidarSeg[] = []
  const edges = (pick: (x: number, y: number) => boolean, line: (x: number, y: number) => number, along: (x: number, y: number) => number, mk: (l: number, a: number, b: number) => [V2, V2]) => {
    const es = m.walls.filter(([x, y]) => pick(x, y)).map(([x, y]) => [line(x, y), along(x, y)] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
    for (let i = 0; i < es.length;) {
      let j = i
      while (j + 1 < es.length && es[j + 1][0] === es[i][0] && es[j + 1][1] === es[j][1] + 1) j++
      const [a, b] = mk(es[i][0], es[i][1], es[j][1] + 1)
      segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, k: 0, h: 250 })
      i = j + 1
    }
  }
  edges((x, y) => !cell.has(KEY(x, y - 1)), (_, y) => y, (x) => x, (l, a, b) => [C(a, l), C(b, l)])
  edges((x, y) => !cell.has(KEY(x, y + 1)), (_, y) => y + 1, (x) => x, (l, a, b) => [C(a, l), C(b, l)])
  edges((x, y) => !cell.has(KEY(x - 1, y)), (x) => x, (_, y) => y, (l, a, b) => [C(l, a), C(l, b)])
  edges((x, y) => !cell.has(KEY(x + 1, y)), (x) => x + 1, (_, y) => y, (l, a, b) => [C(l, a), C(l, b)])
  const edgeCells = m.walls.filter(([x, y]) => !cell.has(KEY(x - 1, y)) || !cell.has(KEY(x + 1, y)) || !cell.has(KEY(x, y - 1)) || !cell.has(KEY(x, y + 1)))
  const wallPts = new Float32Array(edgeCells.length * 2)
  edgeCells.forEach(([x, y], i) => { wallPts[i * 2] = (x + 0.5) * R; wallPts[i * 2 + 1] = (y + 0.5) * R })

  const nogos = m.nogo.filter((z) => z.px.length >= 3).map((z) => ({ poly: z.px.map(([x, y]) => C(x, y)), mop: z.mode === 2 }))
  const rebuild = () => {
    for (let k = 0; k < g.N; k++) g.block[k] = g.room[k] < 0 || g.opq[k] ? 1 : 0
    for (const z of nogos) if (!z.mop) g.fillPoly(z.poly, (k) => { g.block[k] = 1 })
    g.distance()
  }
  rebuild()

  /* Station: dort, wo der Roboter laut Karte parkt; Front zur freiesten Richtung */
  let dock: Dock
  if (m.charger) {
    const robot = C(m.charger[0], m.charger[1])
    let best = -Infinity, bn: V2 = { x: 0, y: 1 }
    for (let q = 0; q < 48; q++) {
      const a = (q / 48) * Math.PI * 2, n = { x: Math.cos(a), y: Math.sin(a) }
      let sc = 0
      for (const r of [30, 50, 75, 100]) sc += Math.min(70, g.clr(robot.x + n.x * r, robot.y + n.y * r))
      sc -= Math.min(70, g.clr(robot.x - n.x * 34, robot.y - n.y * 34)) * 1.4
      if (sc > best) { best = sc; bn = n }
    }
    dock = { c: sub(robot, mul(bn, 40)), n: bn, d: { x: -bn.y, y: bn.x }, robot, approach: add(robot, mul(bn, 46)) }
  } else {
    dock = placeDock(g, walls, src.map((r, i) => ({ id: String(r.id), name: r.name, polygon: polys[i][0] })) as Floor['rooms'])
  }

  /* Räume */
  const usedC = new Set<string>()
  const colors = src.map((r) => {
    const hit = NAMED.find(([re]) => re.test(r.name))
    const c = hit && !usedC.has(hit[1]) ? hit[1] : SPARE.find((s) => !usedC.has(s)) ?? SPARE[usedC.size % SPARE.length]
    usedC.add(c); return c
  })
  const pole = new Int32Array(src.length).fill(-1), poleC = new Float32Array(src.length)
  for (let k = 0; k < g.N; k++) { const r = g.room[k]; if (r >= 0 && g.clear[k] > poleC[r]) { poleC[r] = g.clear[k]; pole[r] = k } }
  const rooms: MapRoom[] = src.map((r, i) => ({
    id: String(r.id), name: niceName(r.name, i), poly: polys[i][0], area: r.area, color: colors[i], idx: i,
    label: pole[i] >= 0 ? { x: g.cx(pole[i]), y: g.cy(pole[i]) } : centroid(polys[i][0]), order: 0, viewpoints: [],
    sStart: 0, sEnd: 0, tStart: 0, tEnd: 0, reveal: 0, carpet: false,
  }))

  /* Route → Schlüsselbilder (Zeit aus Weg und Wendungen) */
  const raw: V2[] = [], cut: boolean[] = []
  // Transferfahrten (ohne Reinigung, teils durch Wände) auslassen; danach neu ansetzen statt quer zu verbinden
  const tr = transferMask(m.path, m.origin)
  let skipped = false
  m.path.forEach(([x, y], i) => {
    if (tr[i]) { skipped = true; return }
    const p = C(x, y)
    if (!raw.length || dist(raw[raw.length - 1], p) >= 1) { raw.push(p); cut.push(skipped); skipped = false }
  })
  // Sprung (Neulokalisierung, Lücke im Protokoll): sehr lang oder quer durch eine Wand
  const through = (a: V2, b: V2) => {
    const L = dist(a, b), n = Math.ceil(L / 3)
    for (let q = 2; q < n - 1; q++) { const k = g.idx(a.x + ((b.x - a.x) * q) / n, a.y + ((b.y - a.y) * q) / n); if (k < 0 || g.opq[k] === 1) return true }
    return false
  }
  const jmp = raw.map((p, i) => i > 0 && (cut[i] || dist(raw[i - 1], p) > 600 || (dist(raw[i - 1], p) > 40 && through(raw[i - 1], p))))
  // harte Wenden des Roboters weich ausrunden, sonst franst das Band an jedem Bahnende aus
  const seq: Array<{ p: V2; j: boolean }> = raw.length ? [{ p: raw[0], j: false }] : []
  for (let i = 1; i < raw.length - 1; i++) {
    const a = raw[i - 1], b = raw[i], c = raw[i + 1], L1 = dist(a, b), L2 = dist(b, c)
    const turn = Math.abs(wrap(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)))
    if (turn < 0.35 || jmp[i] || jmp[i + 1]) { seq.push({ p: b, j: jmp[i] }); continue }
    const r = Math.min(14, L1 * 0.45, L2 * 0.45)
    const p1 = add(b, mul(sub(a, b), r / L1)), p2 = add(b, mul(sub(c, b), r / L2))
    const q = Math.max(3, Math.ceil(turn / 0.22))
    for (let j = 0; j <= q; j++) {
      const u = j / q, v = 1 - u
      seq.push({ p: { x: v * v * p1.x + 2 * v * u * b.x + u * u * p2.x, y: v * v * p1.y + 2 * v * u * b.y + u * u * p2.y }, j: false })
    }
  }
  if (raw.length > 1) seq.push({ p: raw[raw.length - 1], j: jmp[raw.length - 1] })
  const kt: number[] = [], kx: number[] = [], ky: number[] = [], kh: number[] = [], ks: number[] = []
  const kk: number[] = [], kr: number[] = [], kp: number[] = [], kc: number[] = [], kb: number[] = [], kpa: number[] = [], krev: number[] = []
  let t = 0, s = 0, par = 0, lastDir = NaN, lastLong = NaN
  let x = seq.length ? seq[0].p.x : dock.robot.x, y = seq.length ? seq[0].p.y : dock.robot.y
  let h = seq.length > 1 ? Math.atan2(seq[1].p.y - seq[0].p.y, seq[1].p.x - seq[0].p.x) : Math.atan2(dock.n.y, dock.n.x)
  const roomS = rooms.map(() => [Infinity, -Infinity, Infinity, -Infinity])
  const push = (k: Kind) => {
    const ci = g.idx(x, y), r = ci >= 0 ? g.room[ci] : -1
    kt.push(t); kx.push(x); ky.push(y); kh.push(h); ks.push(s / 100); kk.push(k); kr.push(r)
    kp.push(par); kc.push(0); kb.push(100); kpa.push(k === 3 ? 3000 : 0); krev.push(0)
    if (r >= 0 && k === 3) { const rs = roomS[r]; rs[0] = Math.min(rs[0], s / 100); rs[1] = s / 100; rs[2] = Math.min(rs[2], t); rs[3] = t }
  }
  push(3)
  for (let i = 1; i < seq.length; i++) {
    const a = seq[i - 1].p, b = seq[i].p, L = dist(a, b), dir = Math.atan2(b.y - a.y, b.x - a.x)
    const jump = seq[i].j
    // Bahnwechsel (Gegenrichtung zur letzten längeren Geraden) → andere Streifen-Parität
    if (L > 40) { if (!Number.isNaN(lastLong) && Math.abs(wrap(dir - lastLong)) > 2.4) par ^= 1; lastLong = dir }
    lastDir = dir
    const dh = wrap(dir - h)
    if (Math.abs(dh) > 0.35 && !jump) { t += Math.abs(dh) / W_MAX; h += dh; push(3) }
    if (jump) { x = b.x; y = b.y; s += L; t += 2; h = dir; push(1); continue }
    const n = Math.max(1, Math.ceil(L / 12))
    for (let q = 1; q <= n; q++) {
      x = a.x + ((b.x - a.x) * q) / n; y = a.y + ((b.y - a.y) * q) / n; s += L / n
      h += wrap(dir - h) * 0.6
      t += L / n / V_LIVE
      push(3)
    }
  }
  void lastDir
  const n = kt.length
  const K = {
    kt: Float32Array.from(kt), kx: Float32Array.from(kx), ky: Float32Array.from(ky), kh: Float32Array.from(kh), ks: Float32Array.from(ks),
    kk: Uint8Array.from(kk), kr: Int8Array.from(kr), kp: Uint8Array.from(kp), kc: Uint8Array.from(kc), kb: Float32Array.from(kb), kpa: Float32Array.from(kpa), krev: Uint8Array.from(krev),
  }
  const end = t
  const T = { mapEnd: 0, cleanStart: 0, cleanEnd: end, returnEnd: end, emptyEnd: end, chargeEnd: end }
  const visited = rooms.map((r, i) => ({ r, rs: roomS[i] })).filter((v) => v.rs[0] < Infinity).sort((a, b) => a.rs[2] - b.rs[2])
  visited.forEach((v, i) => { v.r.order = i + 1; v.r.sStart = v.rs[0]; v.r.sEnd = v.rs[1]; v.r.tStart = v.rs[2]; v.r.tEnd = v.rs[3] })

  /* Raster für die Szene: alles bekannt; „Lücken“ = freie Fläche, die das Band nicht abdeckt.
     `seen` = Aufdeckzeit für den Kartierungs-Auftakt: Weglänge von der Station durch freie Zellen (0,02…0,88),
     Wände blockieren – die Welle läuft wie ein Laser-Scan durch Türen von Raum zu Raum. */
  const seen = new Float32Array(g.N).fill(0.88)
  {
    const sx = Math.floor((dock.robot.x - ox) / CELL), sy = Math.floor((dock.robot.y - oy) / CELL)
    const dist = new Float32Array(g.N).fill(-1), q = new Int32Array(g.N)
    let head = 0, tail = 0, far = 1
    // Start: freie Zelle nahe der Station (die Station selbst ist undurchlässig)
    for (let r = 0; r < 12 && tail === 0; r++) for (let dy = -r; dy <= r && tail === 0; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = sx + dx, y = sy + dy, k = y * W + x
      if (x >= 0 && y >= 0 && x < W && y < H && !g.opq[k]) { dist[k] = 0; q[tail++] = k; break }
    }
    while (head < tail) {
      const k = q[head++], x = k % W, y = (k - x) / W, d = dist[k] + 1
      if (d > far) far = d
      if (x > 0 && dist[k - 1] < 0 && !g.opq[k - 1]) { dist[k - 1] = d; q[tail++] = k - 1 }
      if (x < W - 1 && dist[k + 1] < 0 && !g.opq[k + 1]) { dist[k + 1] = d; q[tail++] = k + 1 }
      if (y > 0 && dist[k - W] < 0 && !g.opq[k - W]) { dist[k - W] = d; q[tail++] = k - W }
      if (y < H - 1 && dist[k + W] < 0 && !g.opq[k + W]) { dist[k + W] = d; q[tail++] = k + W }
    }
    for (let k = 0; k < g.N; k++) if (dist[k] >= 0) seen[k] = 0.02 + 0.86 * dist[k] / far
  }
  const dirt = new Float32Array(g.N)
  for (let k = 0; k < g.N; k++) dirt[k] = g.room[k] >= 0 && !g.opq[k] && g.clear[k] > 1.5 ? 1 : 0

  const totalArea = rooms.reduce((a, r) => a + r.area, 0)
  const cleanArea = rooms.reduce((a, r) => a + (r.order ? r.area : 0), 0)
  const de1 = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const ev: MapEvent[] = []
  if (n > 1) {
    ev.push({ t: 0, kind: 'start', title: 'Letzte Fahrt', detail: `${de1(s / 100)} m Weg` })
    for (const v of visited) {
      ev.push({ t: v.r.tStart, kind: 'clean', title: `Reinigt ${v.r.name}`, room: v.r.idx })
      ev.push({ t: v.r.tEnd, kind: 'roomdone', title: `${v.r.name} fertig`, detail: `${de1(v.r.area)} m²`, room: v.r.idx })
    }
    if (dist({ x, y }, dock.robot) < 60) ev.push({ t: end, kind: 'dock', title: 'Zurück an der Station' })
  }
  ev.sort((a, b) => a.t - b.t)
  const rect = rectCorners(dock.c, 46, 40, Math.atan2(dock.d.y, dock.d.x))
  for (let i = 0; i < 4; i++) { const a = rect[i], b = rect[(i + 1) % 4]; segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, k: 3, h: 46 }) }
  const big = nogos.filter((z) => !z.mop).sort((a, b) => polyArea(b.poly) - polyArea(a.poly))[0]

  return {
    title, grid: { ox, oy, w: W, h: H, cell: CELL }, rooms, walls, furniture: [], carpets: [],
    nogo: big ? { poly: big.poly, label: 'Sperrzone · vom Roboter', c: centroid(big.poly) } : null,
    dock, dockReveal: 0, obstacles: [], seen, clear: g.clear, dirt, roomGrid: g.room, n, ...K, T,
    dust: { n: 0, x: new Float32Array(0), y: new Float32Array(0), size: new Float32Array(0), collect: new Float32Array(0), tone: new Float32Array(0) },
    events: ev, segs, totalArea, cleanArea, pathLen: s / 100,
    stats: { lanes: 0, edges: 0, rooms: visited.length, obstacles: 0, dust: 0 },
    live: {
      res: R, origin: m.origin, wallPts, rid: src.map((r) => r.id), nogos, hasRoute: n > 1, routeLive: m.routeLive, routeAt: m.routeAt, key: m.key,
      vwalls: m.vwalls.map(([ax, ay, bx, by]) => [C(ax, ay), C(bx, by)] as [V2, V2]),
    },
  }
}

/** Plan-Punkt (cm) → Befehls-Koordinate des Roboters (für „Hierhin fahren“). */
export function liveCmd(sim: RoboSim, p: V2): { x: number; y: number } | null {
  const L = sim.live; if (!L) return null
  const r = L.xf ? xfInv(L.xf, p.x, p.y) : p
  const px = r.x / L.res, py = r.y / L.res
  return { x: Math.round(px * 10 - L.origin[0]), y: Math.round(L.origin[1] - py * 10) }
}

/* ══════════════════════════════════════════════════════════════════════
   Live auf dem eigenen Grundriss: Plan-Geometrie + Daten des echten Roboters
   ══════════════════════════════════════════════════════════════════════ */
/** Welche Roboterräume liegen in welchem Planraum (über die Zellen der Roboterkarte). */
export function planRoomMap(plan: RoboSim, robot: RoboSim, T: AlignT): Array<{ ids: number[]; shared: boolean; names: string[] }> {
  const R = robot.live!, P = plan.grid, G = robot.grid
  const nr = robot.rooms.length, np = plan.rooms.length
  const cnt = new Float32Array(nr * np), tot = new Float32Array(nr), ptot = new Float32Array(np)
  for (let k = 0; k < plan.roomGrid.length; k++) if (plan.roomGrid[k] >= 0) ptot[plan.roomGrid[k]]++
  for (let j = 0; j < G.h; j += 2) for (let i = 0; i < G.w; i += 2) {
    const r = robot.roomGrid[j * G.w + i]; if (r < 0) continue
    const q = alignXf(T, G.ox + (i + 0.5) * G.cell, G.oy + (j + 0.5) * G.cell)
    const pi = Math.floor((q.x - P.ox) / P.cell), pj = Math.floor((q.y - P.oy) / P.cell)
    tot[r]++
    if (pi < 0 || pj < 0 || pi >= P.w || pj >= P.h) continue
    const p = plan.roomGrid[pj * P.w + pi]
    if (p >= 0) cnt[r * np + p]++
  }
  const out = plan.rooms.map(() => ({ ids: [] as number[], shared: false, names: [] as string[] }))
  for (let r = 0; r < nr; r++) {
    let bp = -1, bc = 0
    for (let p = 0; p < np; p++) if (cnt[r * np + p] > bc) { bc = cnt[r * np + p]; bp = p }
    if (bp >= 0 && bc >= 0.35 * tot[r]) { out[bp].ids.push(R.rid[r]); out[bp].names.push(robot.rooms[r].name) }
  }
  // Planräume ohne eigenen Roboterraum: den Roboterraum nehmen, der sie am meisten bedeckt
  const scale = (G.cell * 2) ** 2 / (P.cell * P.cell) * T.s * T.s
  for (let p = 0; p < np; p++) {
    if (out[p].ids.length) continue
    let br = -1, bc = 0
    for (let r = 0; r < nr; r++) if (cnt[r * np + p] > bc) { bc = cnt[r * np + p]; br = r }
    if (br >= 0 && bc * scale >= 0.3 * ptot[p]) out[p] = { ids: [R.rid[br]], shared: true, names: [robot.rooms[br].name] }
  }
  return out
}

export function buildLivePlanSim(plan: RoboSim, robot: RoboSim, T: AlignT, title = plan.title): RoboSim {
  const L = robot.live
  if (!L) throw new Error('Keine Live-Daten')
  const { ox, oy, w, h, cell } = plan.grid
  const roomAt = (x: number, y: number) => {
    const i = Math.floor((x - ox) / cell), j = Math.floor((y - oy) / cell)
    return i < 0 || j < 0 || i >= w || j >= h ? -1 : plan.roomGrid[j * w + i]
  }
  const n = robot.n
  const kx = new Float32Array(n), ky = new Float32Array(n), kh = new Float32Array(n), ks = new Float32Array(n), kr = new Int8Array(n)
  for (let i = 0; i < n; i++) {
    const q = alignXf(T, robot.kx[i], robot.ky[i])
    kx[i] = q.x; ky[i] = q.y; kh[i] = xfHeading(T, robot.kh[i]); ks[i] = robot.ks[i] * T.s; kr[i] = roomAt(q.x, q.y)
  }
  const rooms: MapRoom[] = plan.rooms.map((r) => ({ ...r, order: 0, sStart: 0, sEnd: 0, tStart: 0, tEnd: 0, reveal: 0, skipped: undefined }))
  const rs = rooms.map(() => [Infinity, -Infinity, Infinity, -Infinity])
  for (let i = 0; i < n; i++) {
    const r = kr[i]; if (r < 0 || robot.kk[i] !== 3) continue
    const a = rs[r]; a[0] = Math.min(a[0], ks[i]); a[1] = ks[i]; a[2] = Math.min(a[2], robot.kt[i]); a[3] = robot.kt[i]
  }
  const visited = rooms.map((r, i) => ({ r, a: rs[i] })).filter((v) => v.a[0] < Infinity).sort((a, b) => a.a[2] - b.a[2])
  visited.forEach((v, i) => { v.r.order = i + 1; v.r.sStart = v.a[0]; v.r.sEnd = v.a[1]; v.r.tStart = v.a[2]; v.r.tEnd = v.a[3] })

  const rd = robot.dock
  const dock: Dock = { c: alignXf(T, rd.c.x, rd.c.y), robot: alignXf(T, rd.robot.x, rd.robot.y), approach: alignXf(T, rd.approach.x, rd.approach.y), n: xfDir(T, rd.n), d: xfDir(T, rd.d) }
  const segs = plan.segs.filter((sg) => sg.k === 0 || sg.k === 1)
  const rect = rectCorners(dock.c, 46, 40, Math.atan2(dock.d.y, dock.d.x))
  for (let i = 0; i < 4; i++) { const a = rect[i], b = rect[(i + 1) % 4]; segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, k: 3, h: 46 }) }

  const wallPts = new Float32Array(L.wallPts.length)
  for (let i = 0; i < L.wallPts.length; i += 2) { const q = alignXf(T, L.wallPts[i], L.wallPts[i + 1]); wallPts[i] = q.x; wallPts[i + 1] = q.y }
  const nogos = L.nogos.map((z) => ({ poly: z.poly.map((p) => alignXf(T, p.x, p.y)), mop: z.mop }))
  const big = nogos.filter((z) => !z.mop).sort((a, b) => polyArea(b.poly) - polyArea(a.poly))[0]

  const N = w * h
  const dirt = new Float32Array(N)
  for (let k = 0; k < N; k++) dirt[k] = plan.roomGrid[k] >= 0 && plan.clear[k] > 1.5 ? 1 : 0
  const de1 = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const ev: MapEvent[] = []
  const end = robot.T.cleanEnd
  if (n > 1) {
    ev.push({ t: 0, kind: 'start', title: 'Letzte Fahrt', detail: `${de1(robot.pathLen * T.s)} m Weg` })
    for (const v of visited) {
      ev.push({ t: v.r.tStart, kind: 'clean', title: `Reinigt ${v.r.name}`, room: v.r.idx })
      ev.push({ t: v.r.tEnd, kind: 'roomdone', title: `${v.r.name} fertig`, detail: `${de1(v.r.area)} m²`, room: v.r.idx })
    }
    if (dist({ x: kx[n - 1], y: ky[n - 1] }, dock.robot) < 60) ev.push({ t: end, kind: 'dock', title: 'Zurück an der Station' })
  }
  ev.sort((a, b) => a.t - b.t)
  const totalArea = rooms.reduce((a, r) => a + r.area, 0)
  return {
    title, grid: plan.grid, rooms, walls: plan.walls,
    furniture: plan.furniture.map((f) => ({ ...f, reveal: 0 })), carpets: plan.carpets.map((f) => ({ ...f, reveal: 0 })),
    nogo: big ? { poly: big.poly, label: 'Sperrzone · vom Roboter', c: centroid(big.poly) } : null,
    dock, dockReveal: 0, obstacles: [], seen: new Float32Array(N), clear: plan.clear, dirt, roomGrid: plan.roomGrid,
    n, kt: robot.kt, kx, ky, kh, ks, kk: robot.kk, kr, kp: robot.kp, kc: robot.kc, kb: robot.kb, kpa: robot.kpa, krev: robot.krev,
    T: robot.T,
    dust: { n: 0, x: new Float32Array(0), y: new Float32Array(0), size: new Float32Array(0), collect: new Float32Array(0), tone: new Float32Array(0) },
    events: ev, segs, totalArea, cleanArea: visited.reduce((a, v) => a + v.r.area, 0), pathLen: robot.pathLen * T.s,
    stats: { lanes: 0, edges: 0, rooms: visited.length, obstacles: 0, dust: 0 },
    live: { ...L, wallPts, nogos, vwalls: L.vwalls.map(([a, b]) => [alignXf(T, a.x, a.y), alignXf(T, b.x, b.y)] as [V2, V2]), xf: { ...T }, planRooms: planRoomMap(plan, robot, T) },
  }
}
