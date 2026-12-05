/**
 * scanTwin — die echte Laserkarte des Roboters im eigenen Grundriss.
 *
 *   plan = t + s · R(θ) · M · roboter        (wie align.ts; Roboter in cm = Pixel · Auflösung)
 *
 * Anders als align.ts braucht das keine Reinigungssimulation: Plan und Karte werden
 * direkt gerastert (5 cm). Ist im Plan die Station gesetzt und meldet der Roboter seine
 * Ladestation, legt dieser Anker die Verschiebung fest; gesucht werden nur Drehung
 * (1°-Raster, gespiegelt und ungespiegelt) und Maßstab, danach lokale Feinsuche.
 * Das Kostenmaß ist robust (gekappte Distanz zur nächsten Plankante + befahrene
 * Fläche außerhalb der Räume): ein ungenau gezeichneter Raum zieht die Lage nicht weg,
 * er taucht stattdessen als Abweichung auf.
 */
import type { HrVectorMap } from './homerun'
import { inPoly, mapFurnitureItem, planDock, type RoboFloor, type V2 } from './model'
import { xf, type AlignT } from './align'
import { JUMP_CM, transferMask } from './pathKind'


export { JUMP_CM, transferMask } from './pathKind'

const CELL = 5
const TAU = 25

export interface TwinQuality {
  /** Anteil Laserpunkte ≤ 12 cm bzw. ≤ 25 cm an einer Plankante (Wand oder Möbel) */
  wall12: number; wall25: number
  /** Anteil der befahrenen Fläche, die im Plan in einem Raum liegt */
  inside: number
  /** Abstand Ladestation (Karte) ↔ Station (Plan) in cm, wenn beide bekannt */
  dockErr: number | null
  score: number
  anchored: boolean
  /** Lage ist belastbar genug, um Position und Route im Grundriss zu zeigen */
  trusted: boolean
}
export interface TwinRoom { id: number; name: string; area: number; covered: number }
/** Raum, wie ihn der Roboter vermessen hat — im Plan (cm): Außenring zuerst, dann Löcher */
export interface ScanRoom { id: number; name: string; area: number; rings: V2[][]; label: V2 }
/** Stelle im Plan, die der Laserscan widerlegt: der Roboter ist dort gefahren. */
export interface TwinIssue {
  kind: 'wall' | 'furniture'
  id: string; name: string
  /** Anteil der Fläche bzw. Länge, über die der Roboter gefahren ist */
  share: number
  poly?: V2[]
  a?: V2; b?: V2
  h?: number
}
export interface ScanTwin {
  key: string
  T: AlignT
  quality: TwinQuality
  /** Laserpunkte im Plan (cm), paarweise x,y */
  walls: Float32Array
  /** je Laserpunkt: Abstand zur nächsten Plankante (cm) */
  dev: Float32Array
  /** Fahrspur im Plan (cm) */
  path: V2[]
  /** kumulierte Länge der Fahrspur (cm) je Punkt */
  pathLen: number[]
  /** je Spurpunkt 1 = Transferfahrt (ohne Reinigung) */
  transfer: Uint8Array
  /** Länge der Saugstrecken in cm (ohne Transferfahrten und Sprünge) */
  cleanLen: number
  /** Räume in der Reihenfolge der Fahrt (Abschnitte entlang pathLen, kurze Abstecher zusammengelegt) */
  roomSeq: Array<{ room: number; name: string; from: number; to: number }>
  /** Ursprung der Roboterkarte (für die Kennungen weiterer Fahrten) */
  origin: [number, number] | null
  charger: V2 | null
  robot: V2 | null
  routeAt: number | null
  routeLive: boolean
  /** Räume des Plans mit Anteil, den die Fahrspur überstrichen hat */
  coverage: TwinRoom[]
  /** Grundriss-Check: Wände und Möbel, durch die der Roboter laut Scan gefahren ist */
  issues: TwinIssue[]
  /** Räume laut Roboterkarte, in den Plan übertragen */
  rooms: ScanRoom[]
  /** Plan-Raster: Raumzugehörigkeit, freie Fläche laut Plan und laut Scan (für Verlauf und Heatmap) */
  grid: { ox: number; oy: number; w: number; h: number; cell: number; room: Int16Array; free: Uint8Array; scanFree: Uint8Array }
  /** Überstrichene Fläche als Maske im Plan-Raster (für die Bodenebene) */
  cover: { ox: number; oy: number; w: number; h: number; cell: number; mask: Uint8Array } | null
}

/* ── Raster des Plans ── */
interface PlanRaster { ox: number; oy: number; w: number; h: number; d: Float32Array; inn: Uint8Array; room: Int16Array; free: Uint8Array }

function chamfer(d: Float32Array, w: number, h: number, c: number) {
  const a = c, b = c * Math.SQRT2
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i; let v = d[k]
    if (i > 0) v = Math.min(v, d[k - 1] + a)
    if (j > 0) { v = Math.min(v, d[k - w] + a); if (i > 0) v = Math.min(v, d[k - w - 1] + b); if (i < w - 1) v = Math.min(v, d[k - w + 1] + b) }
    d[k] = v
  }
  for (let j = h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) {
    const k = j * w + i; let v = d[k]
    if (i < w - 1) v = Math.min(v, d[k + 1] + a)
    if (j < h - 1) { v = Math.min(v, d[k + w] + a); if (i < w - 1) v = Math.min(v, d[k + w + 1] + b); if (i > 0) v = Math.min(v, d[k + w - 1] + b) }
    d[k] = v
  }
}

/** Polygon (cm) in ein Raster füllen (Mittelpunktregel, gerade/ungerade). */
function fill(poly: V2[], ox: number, oy: number, w: number, h: number, cb: (k: number) => void) {
  if (poly.length < 3) return
  let y0 = Infinity, y1 = -Infinity
  for (const p of poly) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y) }
  const j0 = Math.max(0, Math.floor((y0 - oy) / CELL)), j1 = Math.min(h - 1, Math.ceil((y1 - oy) / CELL))
  const xs: number[] = []
  for (let j = j0; j <= j1; j++) {
    const y = oy + (j + 0.5) * CELL
    xs.length = 0
    for (let i = 0, n = poly.length; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n]
      if ((a.y <= y) !== (b.y <= y)) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x))
    }
    xs.sort((p, q) => p - q)
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const i0 = Math.max(0, Math.ceil((xs[q] - ox) / CELL - 0.5)), i1 = Math.min(w - 1, Math.floor((xs[q + 1] - ox) / CELL - 0.5))
      for (let i = i0; i <= i1; i++) cb(j * w + i)
    }
  }
}

function planRaster(floor: RoboFloor): PlanRaster {
  const pts: V2[] = [...floor.rooms.flatMap((r) => r.polygon), ...floor.walls.flatMap((w) => [w.a, w.b])]
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y) }
  const PAD = 260
  const ox = Math.floor((x0 - PAD) / CELL) * CELL, oy = Math.floor((y0 - PAD) / CELL) * CELL
  const w = Math.ceil((x1 + PAD - ox) / CELL), h = Math.ceil((y1 + PAD - oy) / CELL)
  const N = w * h
  const d = new Float32Array(N).fill(1e6), inn = new Uint8Array(N), room = new Int16Array(N).fill(-1), free = new Uint8Array(N)
  const mark = (x: number, y: number) => {
    const i = Math.floor((x - ox) / CELL), j = Math.floor((y - oy) / CELL)
    if (i >= 0 && j >= 0 && i < w && j < h) d[j * w + i] = 0
  }
  const seg = (a: V2, b: V2, t = 0) => {
    const L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(L / (CELL * 0.5)))
    const ux = L > 0 ? (b.x - a.x) / L : 0, uy = L > 0 ? (b.y - a.y) / L : 0
    const m = Math.max(0, Math.ceil(t / CELL))
    for (let q = 0; q <= n; q++) {
      const x = a.x + ((b.x - a.x) * q) / n, y = a.y + ((b.y - a.y) * q) / n
      if (!m) { mark(x, y); continue }
      for (let r = -m; r <= m; r++) mark(x - uy * (r * t) / (2 * m), y + ux * (r * t) / (2 * m))
    }
  }
  floor.rooms.forEach((r, idx) => {
    if (r.zoneType === 'outdoor') return
    fill(r.polygon, ox, oy, w, h, (k) => { inn[k] = 1; room[k] = idx; free[k] = 1 })
  })
  // Wände: Fenster bleiben Kanten (der Laser sieht die Brüstung), offene Türen nicht
  for (const wl of floor.walls) if (wl.subtype !== 'door') seg(wl.a, wl.b, wl.thickness ?? 10)
  for (const f of floor.furniture) {
    if ((f as { hidden?: boolean }).hidden) continue
    const it = mapFurnitureItem(f)
    if (!it || it.kind === 'carpet') continue
    const c = it.corners
    for (let i = 0; i < c.length; i++) seg(c[i], c[(i + 1) % c.length])
    if (it.kind === 'solid' || it.kind === 'round' || /bett|bed/i.test(it.fid)) fill(c, ox, oy, w, h, (k) => { free[k] = 0 })
  }
  chamfer(d, w, h, CELL)
  return { ox, oy, w, h, d, inn, room, free }
}

function dAt(P: PlanRaster, x: number, y: number) {
  const gx = (x - P.ox) / CELL - 0.5, gy = (y - P.oy) / CELL - 0.5
  const i = Math.floor(gx), j = Math.floor(gy)
  if (i < 0 || j < 0 || i >= P.w - 1 || j >= P.h - 1) return 300
  const u = gx - i, v = gy - j, k = j * P.w + i
  return (P.d[k] * (1 - u) + P.d[k + 1] * u) * (1 - v) + (P.d[k + P.w] * (1 - u) + P.d[k + P.w + 1] * u) * v
}
function inAt(P: PlanRaster, x: number, y: number) {
  const i = Math.floor((x - P.ox) / CELL), j = Math.floor((y - P.oy) / CELL)
  return i < 0 || j < 0 || i >= P.w || j >= P.h ? 0 : P.inn[j * P.w + i]
}

/* ── Proben aus der Roboterkarte (cm) ── */
interface Samples { wx: Float32Array; wy: Float32Array; fx: Float32Array; fy: Float32Array; allW: Float32Array; c: V2; phi: number
  /** befahrbare Pixel der Roboterkarte (voll aufgelöst) */
  grid: Uint8Array; W: number; H: number; R: number }

function samples(m: HrVectorMap): Samples {
  const R = m.resolution_cm || 5
  const allW = new Float32Array(m.walls.length * 2)
  m.walls.forEach(([x, y], i) => { allW[i * 2] = (x + 0.5) * R; allW[i * 2 + 1] = (y + 0.5) * R })
  // befahrbare Pixel: Raumringe gerade/ungerade füllen
  const W = m.width, H = m.height, grid = new Uint8Array(W * H)
  for (const r of m.rooms) {
    const t = new Uint8Array(W * H)
    for (const ring of r.rings) {
      if (ring.length < 3) continue
      const poly = ring.map(([x, y]) => ({ x, y }))
      // Raster in Pixeleinheiten: CELL-Logik mit Zelle 1 → eigene kleine Füllung
      let y0 = Infinity, y1 = -Infinity
      for (const p of poly) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y) }
      for (let j = Math.max(0, Math.floor(y0)); j <= Math.min(H - 1, Math.ceil(y1)); j++) {
        const y = j + 0.5, xs: number[] = []
        for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; if ((a.y <= y) !== (b.y <= y)) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) }
        xs.sort((p, q) => p - q)
        for (let q = 0; q + 1 < xs.length; q += 2) for (let i = Math.max(0, Math.ceil(xs[q] - 0.5)); i <= Math.min(W - 1, Math.floor(xs[q + 1] - 0.5)); i++) t[j * W + i] ^= 1
      }
    }
    for (let k = 0; k < t.length; k++) grid[k] |= t[k]
  }
  const fxA: number[] = [], fyA: number[] = []
  let cx = 0, cy = 0
  const step = Math.max(2, Math.round(15 / R))
  for (let j = 0; j < H; j += step) for (let i = 0; i < W; i += step) if (grid[j * W + i]) { const x = (i + 0.5) * R, y = (j + 0.5) * R; fxA.push(x); fyA.push(y); cx += x; cy += y }
  const nF = Math.max(1, fxA.length)
  // Hauptrichtung der Wände (mod 90°) aus 3×3-Nachbarschaften
  const set = new Set(m.walls.map(([x, y]) => y * 100003 + x))
  let C = 0, S = 0
  for (const [x, y] of m.walls) {
    const h = set.has(y * 100003 + x - 1) || set.has(y * 100003 + x + 1), v = set.has((y - 1) * 100003 + x) || set.has((y + 1) * 100003 + x)
    if (h !== v) { const a = h ? 0 : Math.PI / 2; C += Math.cos(4 * a); S += Math.sin(4 * a) }
  }
  const thinW = Math.max(1, Math.ceil(m.walls.length / 900)), thinF = Math.max(1, Math.ceil(fxA.length / 700))
  const wx: number[] = [], wy: number[] = []
  for (let i = 0; i < m.walls.length; i += thinW) { wx.push(allW[i * 2]); wy.push(allW[i * 2 + 1]) }
  const fx: number[] = [], fy: number[] = []
  for (let i = 0; i < fxA.length; i += thinF) { fx.push(fxA[i]); fy.push(fyA[i]) }
  return { wx: Float32Array.from(wx), wy: Float32Array.from(wy), fx: Float32Array.from(fx), fy: Float32Array.from(fy), allW, c: { x: cx / nF, y: cy / nF }, phi: Math.atan2(S, C) / 4, grid, W, H, R }
}

/* ── Kosten ── */
function cost(P: PlanRaster, s: Samples, T: AlignT, stride = 1) {
  const mx = T.mir ? -1 : 1, c = Math.cos(T.th) * T.s, sn = Math.sin(T.th) * T.s
  let a = 0, n = 0
  for (let i = 0; i < s.wx.length; i += stride) {
    const x = s.wx[i] * mx, y = s.wy[i]
    a += Math.min(dAt(P, T.tx + c * x - sn * y, T.ty + sn * x + c * y), TAU); n++
  }
  let inside = 0, m = 0
  for (let i = 0; i < s.fx.length; i += stride) {
    const x = s.fx[i] * mx, y = s.fy[i]
    inside += inAt(P, T.tx + c * x - sn * y, T.ty + sn * x + c * y); m++
  }
  return a / Math.max(1, n) / TAU + 0.85 * (1 - (m ? inside / m : 1)) + 0.8 * (T.s - 1) * (T.s - 1)
}

function anchorT(th: number, s: number, mir: boolean, robot: V2, plan: V2): AlignT {
  const x = mir ? -robot.x : robot.x, c = Math.cos(th) * s, sn = Math.sin(th) * s
  return { th, s, mir, tx: plan.x - (c * x - sn * robot.y), ty: plan.y - (sn * x + c * robot.y) }
}

function refine(P: PlanRaster, s: Samples, T0: AlignT, iter = 140): AlignT {
  let T = { ...T0 }, best = cost(P, s, T)
  let st = 6, sth = (0.6 * Math.PI) / 180, ss = 0.006
  for (let it = 0; it < iter; it++) {
    let moved = false
    const tryT = (U: AlignT) => { if (U.s < 0.85 || U.s > 1.15) return; const c = cost(P, s, U); if (c < best - 1e-7) { best = c; T = U; moved = true } }
    for (const sg of [1, -1]) { tryT({ ...T, tx: T.tx + sg * st }); tryT({ ...T, ty: T.ty + sg * st }); tryT({ ...T, th: T.th + sg * sth }); tryT({ ...T, s: T.s + sg * ss }) }
    if (!moved) { st *= 0.5; sth *= 0.5; ss *= 0.5; if (st < 0.25) break }
  }
  return T
}

/** Drehung (+Spiegelung, Maßstab) suchen; mit Anker ist die Verschiebung festgelegt. */
function search(P: PlanRaster, s: Samples, anchor: { robot: V2; plan: V2 } | null, phiPlan: number): AlignT {
  const cand: Array<{ T: AlignT; c: number }> = []
  if (anchor) {
    for (const mir of [false, true]) for (let deg = 0; deg < 360; deg++) for (const sc of [0.94, 0.97, 1, 1.03, 1.06]) {
      const T = anchorT((deg * Math.PI) / 180, sc, mir, anchor.robot, anchor.plan)
      cand.push({ T, c: cost(P, s, T, 3) + (mir ? 0.03 : 0) })
    }
  } else {
    // Manhattan-Annahme: Wandrichtungen von Plan und Karte decken sich bis auf 90°-Vielfache
    let cells: V2[] = []
    for (let j = 0; j < P.h; j += 4) for (let i = 0; i < P.w; i += 4) if (P.inn[j * P.w + i]) cells.push({ x: P.ox + (i + 0.5) * CELL, y: P.oy + (j + 0.5) * CELL })
    if (cells.length > 900) cells = cells.filter((_, i) => i % Math.ceil(cells.length / 900) === 0)
    for (const mir of [false, true]) for (let k = 0; k < 4; k++) for (const dd of [-3, 0, 3]) {
      const th = phiPlan - (mir ? -s.phi : s.phi) + (k * Math.PI) / 2 + (dd * Math.PI) / 180
      for (const c of cells) cand.push({ T: anchorT(th, 1, mir, s.c, c), c: cost(P, s, anchorT(th, 1, mir, s.c, c), 4) + (mir ? 0.03 : 0) })
    }
  }
  cand.sort((a, b) => a.c - b.c)
  let best: AlignT | null = null, bestC = Infinity
  const seen: AlignT[] = []
  for (const { T } of cand) {
    if (seen.length >= 8) break
    if (seen.some((q) => q.mir === T.mir && Math.abs(Math.atan2(Math.sin(q.th - T.th), Math.cos(q.th - T.th))) < 0.07 && Math.hypot(q.tx - T.tx, q.ty - T.ty) < 60)) continue
    seen.push(T)
    // lokale Verschiebung (±40 cm), dann fein
    let L = T, lc = cost(P, s, T, 2)
    for (let oy = -40; oy <= 40; oy += 8) for (let ox = -40; ox <= 40; ox += 8) {
      const U = { ...T, tx: T.tx + ox, ty: T.ty + oy }
      const c = cost(P, s, U, 2)
      if (c < lc) { lc = c; L = U }
    }
    const R = refine(P, s, L)
    const c = cost(P, s, R) + (R.mir ? 0.03 : 0)
    if (c < bestC) { bestC = c; best = R }
  }
  return best ?? { th: 0, s: 1, tx: 0, ty: 0, mir: false }
}

function planPhi(floor: RoboFloor) {
  let C = 0, S = 0
  for (const w of floor.walls) {
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), a = Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x)
    C += Math.cos(4 * a) * L; S += Math.sin(4 * a) * L
  }
  return Math.atan2(S, C) / 4
}

/** Schlüssel für das Merken einer Ausrichtung: Plan + Etage des Roboters. */
export function twinKey(floor: RoboFloor, m: HrVectorMap) {
  let h = 2166136261
  for (const w of floor.walls) for (const v of [w.a.x, w.a.y, w.b.x, w.b.y]) { h ^= Math.round(v); h = Math.imul(h, 16777619) }
  return `twin:${floor.id}:${(h >>> 0).toString(36)}|${m.map_id ?? ''}:${m.width}x${m.height}:${m.charger_px?.join(',') ?? ''}`
}

/**
 * Laserkarte im Grundriss. `fixed`: gemerkte oder von Hand gesetzte Lage (wird nur bewertet).
 */
export function scanTwin(m: HrVectorMap, floor: RoboFloor, fixed?: AlignT | null): ScanTwin {
  const P = planRaster(floor)
  const s = samples(m)
  const R = m.resolution_cm || 5
  const dock = floor.robo?.dock ? planDock(floor.robo.dock) : null
  const charger = m.charger_px ? { x: m.charger_px[0] * R, y: m.charger_px[1] * R } : null
  const anchor = dock && charger ? { robot: charger, plan: dock.c } : null
  const T = fixed ?? search(P, s, anchor, planPhi(floor))

  // Abweichung je Laserpunkt
  const n = s.allW.length / 2
  const walls = new Float32Array(n * 2), dev = new Float32Array(n)
  let near12 = 0, near25 = 0
  for (let i = 0; i < n; i++) {
    const q = xf(T, s.allW[i * 2], s.allW[i * 2 + 1])
    walls[i * 2] = q.x; walls[i * 2 + 1] = q.y
    const d = dAt(P, q.x, q.y)
    dev[i] = d
    if (d <= 12) near12++
    if (d <= 25) near25++
  }
  let inside = 0
  for (let i = 0; i < s.fx.length; i++) { const q = xf(T, s.fx[i], s.fy[i]); inside += inAt(P, q.x, q.y) }
  const insideF = s.fx.length ? inside / s.fx.length : 0
  const ch = charger ? xf(T, charger.x, charger.y) : null
  const dockErr = ch && dock ? Math.hypot(ch.x - dock.c.x, ch.y - dock.c.y) : null
  const wall12 = n ? near12 / n : 0, wall25 = n ? near25 / n : 0
  const score = (0.45 * wall25 + 0.55 * insideF) * (dockErr != null && dockErr > 45 ? 0.6 : 1)
  const trusted = !!fixed || score >= 0.62 || (!!anchor && dockErr != null && dockErr <= 35 && insideF >= 0.85 && wall25 >= 0.45)

  // Fahrspur
  const raw = (m.path ?? []).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
  const path = raw.map(([x, y]) => xf(T, x * R, y * R))
  const transfer = transferMask(raw, m.origin)
  let cleanLen = 0
  for (let i = 1; i < path.length; i++) {
    if (transfer[i] || transfer[i - 1]) continue
    const L = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y)
    if (L <= JUMP_CM) cleanLen += L
  }
  const pathLen: number[] = []
  let acc = 0
  path.forEach((p, i) => { if (i) acc += Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y); pathLen.push(acc) })
  const robot = m.route_info?.live && m.robot_px ? xf(T, m.robot_px[0] * R, m.robot_px[1] * R) : null

  // Raumfolge der Fahrt: Raum je Saugpunkt aus dem Plan-Raster, Abschnitte unter 1,5 m Weg dem Vorgänger zuschlagen
  const raw0: ScanTwin['roomSeq'] = []
  {
    let cur = -1, from = 0, last = 0
    const push = (r: number, a: number, b: number) => {
      if (r < 0 || b <= a) return
      const prev = raw0[raw0.length - 1]
      if (prev && prev.room === r) prev.to = b; else raw0.push({ room: r, name: floor.rooms[r]?.name ?? '', from: a, to: b })
    }
    for (let i = 0; i < path.length; i++) {
      if (transfer[i]) continue
      const p = path[i], ci = Math.floor((p.x - P.ox) / CELL), cj = Math.floor((p.y - P.oy) / CELL)
      const r = ci >= 0 && cj >= 0 && ci < P.w && cj < P.h ? P.room[cj * P.w + ci] : -1
      if (r !== cur) { push(cur, from, pathLen[i]); cur = r; from = pathLen[i] }
      last = pathLen[i]
    }
    push(cur, from, last)
  }
  const roomSeq: ScanTwin['roomSeq'] = []
  for (const sg of raw0) {
    const prev = roomSeq[roomSeq.length - 1]
    if (prev && (prev.room === sg.room || sg.to - sg.from < 150)) { prev.to = sg.to; continue }
    roomSeq.push({ ...sg })
  }

  // Überstrichene Fläche: Bürstenbreite ~30 cm entlang der Spur, Sprünge (> 1,2 m) nicht verbinden
  let cover: ScanTwin['cover'] = null
  const coverage: TwinRoom[] = []
  if (path.length > 1) {
    const mask = new Uint8Array(P.w * P.h), rad = 15 / CELL
    const stamp = (x: number, y: number) => {
      const gi = (x - P.ox) / CELL, gj = (y - P.oy) / CELL
      for (let j = Math.floor(gj - rad); j <= Math.ceil(gj + rad); j++) for (let i = Math.floor(gi - rad); i <= Math.ceil(gi + rad); i++) {
        if (i < 0 || j < 0 || i >= P.w || j >= P.h) continue
        if ((i + 0.5 - gi) ** 2 + (j + 0.5 - gj) ** 2 <= rad * rad) mask[j * P.w + i] = 1
      }
    }
    for (let i = 1; i < path.length; i++) {
      if (transfer[i] || transfer[i - 1]) continue
      const a = path[i - 1], b = path[i], L = Math.hypot(b.x - a.x, b.y - a.y)
      if (L > JUMP_CM) { stamp(b.x, b.y); continue }
      const k = Math.max(1, Math.ceil(L / (CELL * 0.8)))
      for (let q = 0; q <= k; q++) stamp(a.x + ((b.x - a.x) * q) / k, a.y + ((b.y - a.y) * q) / k)
    }
    cover = { ox: P.ox, oy: P.oy, w: P.w, h: P.h, cell: CELL, mask }
    floor.rooms.forEach((r, idx) => {
      if (r.zoneType === 'outdoor') return
      let tot = 0, cov = 0
      for (let k = 0; k < P.room.length; k++) if (P.room[k] === idx && P.free[k]) { tot++; if (mask[k]) cov++ }
      if (tot) coverage.push({ id: idx, name: r.name, area: (tot * CELL * CELL) / 1e4, covered: cov / tot })
    })
  }
  const scanFree = scanFreeMask(P, s, T)
  const issues = trusted ? planCheck(floor, P, scanFree) : []
  const rooms: ScanRoom[] = m.rooms.map((r) => {
    const rings = r.rings.filter((g) => g.length >= 3).map((g) => g.map(([x, y]) => xf(T, x * R, y * R)))
    const area = (g: V2[]) => { let a = 0; for (let i = 0; i < g.length; i++) { const p = g[i], q = g[(i + 1) % g.length]; a += p.x * q.y - q.x * p.y } return Math.abs(a / 2) }
    rings.sort((a, b) => area(b) - area(a))
    const c = r.centroid ? xf(T, r.centroid[0] * R, r.centroid[1] * R) : rings[0]?.[0] ?? { x: 0, y: 0 }
    return { id: r.id, name: r.name, area: r.area_m2, rings, label: c }
  }).filter((r) => r.rings.length > 0)
  const at = m.route_info?.at
  return {
    key: twinKey(floor, m), T,
    quality: { wall12, wall25, inside: insideF, dockErr, score, anchored: !!anchor && !fixed, trusted },
    walls, dev, path, pathLen, transfer, cleanLen, roomSeq, origin: m.origin ?? null, charger: ch, robot,
    routeAt: typeof at === 'number' ? at : at ? Date.parse(String(at)) / 1000 || null : null,
    routeLive: !!m.route_info?.live, coverage, cover, issues, rooms,
    grid: { ox: P.ox, oy: P.oy, w: P.w, h: P.h, cell: CELL, room: P.room, free: P.free, scanFree },
  }
}

/**
 * Grundriss-Check: Wo der Roboter laut Karte frei gefahren ist, kann im Plan weder eine
 * Wand noch ein bodenstehendes Möbel sein. Die befahrbaren Pixel der Karte werden in das
 * Plan-Raster übertragen; Wände und Möbel, die zu einem guten Teil darin liegen, sind verdächtig.
 */
function scanFreeMask(P: PlanRaster, s: Samples, T: AlignT): Uint8Array {
  const N = P.w * P.h, free = new Uint8Array(N)
  for (let j = 0; j < s.H; j++) for (let i = 0; i < s.W; i++) {
    if (!s.grid[j * s.W + i]) continue
    // nur Pixel mit befahrbaren Nachbarn: einzelne Randpixel sind Messrauschen
    if (!s.grid[j * s.W + i - 1] || !s.grid[j * s.W + i + 1] || !s.grid[(j - 1) * s.W + i] || !s.grid[(j + 1) * s.W + i]) continue
    const q = xf(T, (i + 0.5) * s.R, (j + 0.5) * s.R)
    const ci = Math.floor((q.x - P.ox) / CELL), cj = Math.floor((q.y - P.oy) / CELL)
    if (ci >= 0 && cj >= 0 && ci < P.w && cj < P.h) free[cj * P.w + ci] = 1
  }
  // Lücken durch das Drehen schließen (ein Schritt Dilatation in 4er-Nachbarschaft, nur wo 3 Nachbarn frei)
  const fill2 = free.slice()
  for (let j = 1; j < P.h - 1; j++) for (let i = 1; i < P.w - 1; i++) {
    const k = j * P.w + i
    if (!free[k] && free[k - 1] + free[k + 1] + free[k - P.w] + free[k + P.w] >= 3) fill2[k] = 1
  }
  return fill2
}

function planCheck(floor: RoboFloor, P: PlanRaster, fill2: Uint8Array): TwinIssue[] {
  const isFree = (x: number, y: number) => {
    const i = Math.floor((x - P.ox) / CELL), j = Math.floor((y - P.oy) / CELL)
    return i >= 0 && j >= 0 && i < P.w && j < P.h && fill2[j * P.w + i] === 1
  }
  const out: TwinIssue[] = []
  for (const wl of floor.walls) {
    if (wl.subtype === 'door') continue
    const L = Math.hypot(wl.b.x - wl.a.x, wl.b.y - wl.a.y)
    if (L < 40) continue
    const n = Math.max(2, Math.round(L / 5))
    let hits = 0, t0 = -1, t1 = -1
    for (let q = 0; q <= n; q++) {
      const u = q / n, x = wl.a.x + (wl.b.x - wl.a.x) * u, y = wl.a.y + (wl.b.y - wl.a.y) * u
      if (isFree(x, y)) { hits++; if (t0 < 0) t0 = u; t1 = u }
    }
    const share = hits / (n + 1)
    if (share >= 0.35 && hits * 5 >= 50) {
      const A = { x: wl.a.x + (wl.b.x - wl.a.x) * t0, y: wl.a.y + (wl.b.y - wl.a.y) * t0 }
      const B = { x: wl.a.x + (wl.b.x - wl.a.x) * t1, y: wl.a.y + (wl.b.y - wl.a.y) * t1 }
      const room = roomName(floor, (A.x + B.x) / 2, (A.y + B.y) / 2)
      out.push({ kind: 'wall', id: wl.id, name: room ? `Wand bei ${room}` : 'Wand', share, a: A, b: B })
    }
  }
  for (const f of floor.furniture) {
    if ((f as { hidden?: boolean }).hidden) continue
    const it = mapFurnitureItem(f)
    // Duschen sind oft bodengleich: dort darf der Roboter hineinfahren
    if (!it || it.kind === 'carpet' || it.kind === 'legs' && !/bett|bed/i.test(it.fid) || /dusche|shower/i.test(it.fid)) continue
    // 12 cm Rand abziehen: unter Sockelblenden, Überständen und Kufen fährt der Roboter ein Stück hinein
    const shape = (f as { mapShape?: { contour?: V2[] } }).mapShape?.contour?.length ? it.corners : inset(it.c, it.w, it.d, it.rot, 12)
    if (!shape) continue
    let tot = 0, hit = 0
    fill(shape, P.ox, P.oy, P.w, P.h, (k) => { tot++; if (fill2[k]) hit++ })
    if (tot >= 24 && hit / tot >= 0.55) out.push({ kind: 'furniture', id: it.id, name: it.name, share: hit / tot, poly: it.corners, h: Math.min(1.2, Math.max(0.3, it.h / 100)) })
  }
  return out.sort((a, b) => b.share - a.share).slice(0, 12)
}

function inset(c: V2, w: number, d: number, rot: number, m: number): V2[] | null {
  const W = w - 2 * m, D = d - 2 * m
  if (W < 20 || D < 20) return null
  const cs = Math.cos(rot), sn = Math.sin(rot)
  return [[-W / 2, -D / 2], [W / 2, -D / 2], [W / 2, D / 2], [-W / 2, D / 2]].map(([x, y]) => ({ x: c.x + x * cs - y * sn, y: c.y + x * sn + y * cs }))
}

function roomName(floor: RoboFloor, x: number, y: number) {
  let best: string | null = null, bd = Infinity
  for (const r of floor.rooms) {
    if (r.polygon.length < 3) continue
    let cx = 0, cy = 0
    for (const p of r.polygon) { cx += p.x; cy += p.y }
    cx /= r.polygon.length; cy /= r.polygon.length
    const d = Math.hypot(cx - x, cy - y)
    if (d < bd) { bd = d; best = r.name }
  }
  return best
}

/* ── Verlauf: alle aufgezeichneten Fahrten übereinander ── */
export interface HistoryRun { id: string; at: number | null; points: Array<[number, number]> }
export interface ForgottenSpot { room: string; area: number; c: V2; r: number; under: string | null; box: { x0: number; y0: number; x1: number; y1: number } }
export interface HistoryHeat {
  runs: number; from: number | null; to: number | null
  /** je Zelle: in wie vielen Fahrten überfahren */
  count: Uint8Array; max: number
  rooms: Array<{ name: string; area: number; any: number; avg: number; perRun: number[]; last: number | null }>
  /** Fahrten in zeitlicher Reihenfolge (Spalten von perRun) */
  order: Array<{ id: string; at: number | null }>
  /** befahrbar laut Scan, aber in keiner Fahrt überfahren (zusammenhängend ≥ 0,15 m²) */
  forgotten: ForgottenSpot[]
  /** Zellen dieser Flächen (für die Bodenebene) */
  mask: Uint8Array
  /** je Fahrt (zeitlich) die gesaugten Zellen, für den Zeitraffer */
  masks: Uint8Array[]
}

export function historyHeat(twin: ScanTwin, floor: RoboFloor, runs: HistoryRun[], resCm: number): HistoryHeat | null {
  const g = twin.grid
  if (!runs.length) return null
  const N = g.w * g.h, count = new Uint8Array(N)
  const rad = 15 / g.cell
  const order = [...runs].sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
  const seenAll: Uint8Array[] = []
  for (const run of order) {
    const seen = new Uint8Array(N)
    seenAll.push(seen)
    const stamp = (x: number, y: number) => {
      const gi = (x - g.ox) / g.cell, gj = (y - g.oy) / g.cell
      for (let j = Math.floor(gj - rad); j <= Math.ceil(gj + rad); j++) for (let i = Math.floor(gi - rad); i <= Math.ceil(gi + rad); i++) {
        if (i < 0 || j < 0 || i >= g.w || j >= g.h) continue
        if ((i + 0.5 - gi) ** 2 + (j + 0.5 - gj) ** 2 <= rad * rad) seen[j * g.w + i] = 1
      }
    }
    let prev: V2 | null = null
    const tr = transferMask(run.points, twin.origin)
    for (let pi = 0; pi < run.points.length; pi++) {
      const [px, py] = run.points[pi]
      const q = xf(twin.T, px * resCm, py * resCm)
      if (tr[pi] || (pi > 0 && tr[pi - 1])) { prev = q; continue }
      if (prev) {
        const L = Math.hypot(q.x - prev.x, q.y - prev.y)
        if (L <= JUMP_CM) { const n = Math.max(1, Math.ceil(L / (g.cell * 0.8))); for (let k = 1; k <= n; k++) stamp(prev.x + ((q.x - prev.x) * k) / n, prev.y + ((q.y - prev.y) * k) / n) }
        else stamp(q.x, q.y)
      } else stamp(q.x, q.y)
      prev = q
    }
    for (let k = 0; k < N; k++) if (seen[k] && count[k] < 255) count[k]++
  }
  let max = 0
  for (let k = 0; k < N; k++) if (count[k] > max) max = count[k]
  // Sperrzonen und virtuelle Wände sperren; erreichbar ist, was von überfahrenen Zellen aus frei verbunden ist
  const block = new Uint8Array(N)
  for (const z of floor.robo?.nogo ?? []) {
    if (z.poly.length < 3) continue
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const v of z.poly) { x0 = Math.min(x0, v.x); y0 = Math.min(y0, v.y); x1 = Math.max(x1, v.x); y1 = Math.max(y1, v.y) }
    const i0 = Math.max(0, Math.floor((x0 - g.ox) / g.cell)), i1 = Math.min(g.w - 1, Math.floor((x1 - g.ox) / g.cell))
    const j0 = Math.max(0, Math.floor((y0 - g.oy) / g.cell)), j1 = Math.min(g.h - 1, Math.floor((y1 - g.oy) / g.cell))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (inPoly({ x: g.ox + (i + 0.5) * g.cell, y: g.oy + (j + 0.5) * g.cell }, z.poly)) block[j * g.w + i] = 1
  }
  for (const wl of floor.robo?.vwalls ?? []) {
    const L = Math.hypot(wl.b.x - wl.a.x, wl.b.y - wl.a.y), n = Math.max(1, Math.ceil(L / (g.cell * 0.4)))
    for (let k = 0; k <= n; k++) {
      const i = Math.floor((wl.a.x + ((wl.b.x - wl.a.x) * k) / n - g.ox) / g.cell), j = Math.floor((wl.a.y + ((wl.b.y - wl.a.y) * k) / n - g.oy) / g.cell)
      if (i >= 0 && j >= 0 && i < g.w && j < g.h) block[j * g.w + i] = 1
    }
  }
  const reach = new Uint8Array(N), queue: number[] = []
  for (let k = 0; k < N; k++) if (count[k] && !block[k]) { reach[k] = 1; queue.push(k) }
  for (let qi = 0; qi < queue.length; qi++) {
    const c = queue[qi], i = c % g.w
    for (const d of [i > 0 ? c - 1 : -1, i < g.w - 1 ? c + 1 : -1, c - g.w, c + g.w]) {
      if (d < 0 || d >= N || reach[d] || block[d] || !g.scanFree[d]) continue
      reach[d] = 1; queue.push(d)
    }
  }
  const rooms: HistoryHeat['rooms'] = []
  floor.rooms.forEach((r, idx) => {
    if (r.zoneType === 'outdoor') return
    let tot = 0, any = 0, sum = 0
    const per = new Array<number>(seenAll.length).fill(0)
    for (let k = 0; k < N; k++) if (g.room[k] === idx && g.scanFree[k] && reach[k]) {
      tot++; if (count[k]) any++; sum += count[k]
      for (let q = 0; q < seenAll.length; q++) if (seenAll[q][k]) per[q]++
    }
    if (tot * g.cell * g.cell < 5000) return
    const perRun = per.map((v) => v / tot)
    // zuletzt gesaugt: jüngste Fahrt, die mindestens ein Fünftel des Raums erreicht hat
    let last: number | null = null
    perRun.forEach((v, q) => { const at = order[q].at; if (v >= 0.2 && at != null && (last == null || at > last)) last = at })
    rooms.push({ name: r.name, area: (tot * g.cell * g.cell) / 1e4, any: any / tot, avg: sum / tot / runs.length, perRun, last })
  })
  // vergessene Stellen: befahrbar (Scan) im Raum, nie überfahren — zusammenhängende Flächen
  // Möbel je Zelle: erklärt, warum eine freie Stelle nie erreicht wird (Stuhlbeine, zu niedriges Sofa …)
  const furnAt = new Int16Array(N).fill(-1), furnName: string[] = []
  for (const f of floor.furniture) {
    if ((f as { hidden?: boolean }).hidden) continue
    const it = mapFurnitureItem(f)
    if (!it || it.kind === 'carpet' || !it.corners?.length) continue
    const idx = furnName.push(shortFurn(it.name, it.fid)) - 1
    fill(it.corners, g.ox, g.oy, g.w, g.h, (k) => { furnAt[k] = idx })
  }
  const lab = new Int32Array(N).fill(-1), out: ForgottenSpot[] = [], mask = new Uint8Array(N)
  const stack: number[] = [], cells: number[] = []
  for (let k = 0; k < N; k++) {
    if (lab[k] !== -1 || !reach[k] || count[k] || g.room[k] < 0) continue
    let n = 0, sx = 0, sy = 0
    lab[k] = k; stack.push(k); cells.length = 0
    while (stack.length) {
      const c = stack.pop()!, i = c % g.w, j = (c - i) / g.w
      n++; sx += i; sy += j; cells.push(c)
      for (const d of [c - 1, c + 1, c - g.w, c + g.w]) {
        if (d < 0 || d >= N || lab[d] !== -1 || !reach[d] || count[d] || g.room[d] < 0) continue
        if ((d === c - 1 && i === 0) || (d === c + 1 && i === g.w - 1)) continue
        lab[d] = k; stack.push(d)
      }
    }
    const area = (n * g.cell * g.cell) / 1e4
    if (area < 0.15) continue
    // Marke auf eine Zelle der Fläche selbst setzen (Schwerpunkt kann bei L-Formen außerhalb liegen)
    const mx = sx / n, my = sy / n
    let best = cells[0], bd = Infinity
    for (const c of cells) { mask[c] = 1; const i = c % g.w, j = (c - i) / g.w, d = (i - mx) ** 2 + (j - my) ** 2; if (d < bd) { bd = d; best = c } }
    const bi = best % g.w, bj = (best - bi) / g.w
    const c = { x: g.ox + (bi + 0.5) * g.cell, y: g.oy + (bj + 0.5) * g.cell }
    const tally = new Map<number, number>()
    for (const q of cells) if (furnAt[q] >= 0) tally.set(furnAt[q], (tally.get(furnAt[q]) ?? 0) + 1)
    let under: string | null = null, top = 0
    for (const [fi, v] of tally) if (v > top) { top = v; under = furnName[fi] }
    if (top < cells.length * 0.3) under = null
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity
    for (const q of cells) { const i = q % g.w, j = (q - i) / g.w; bx0 = Math.min(bx0, i); by0 = Math.min(by0, j); bx1 = Math.max(bx1, i + 1); by1 = Math.max(by1, j + 1) }
    const box = { x0: g.ox + bx0 * g.cell, y0: g.oy + by0 * g.cell, x1: g.ox + bx1 * g.cell, y1: g.oy + by1 * g.cell }
    out.push({ room: floor.rooms[g.room[best]]?.name ?? 'Raum', area, c, r: Math.sqrt((area * 1e4) / Math.PI), under, box })
  }
  out.sort((a, b) => b.area - a.area)
  const at = runs.map((r) => r.at).filter((v): v is number => typeof v === 'number')
  return { runs: runs.length, from: at.length ? Math.min(...at) : null, to: at.length ? Math.max(...at) : null, count, max, rooms, forgotten: out.slice(0, 8), mask, masks: seenAll, order: order.map((r) => ({ id: r.id, at: r.at })) }
}

/** Kurzer Möbelname für Hinweise („unter Esstisch“) statt des langen Katalognamens. */
function shortFurn(name: string, fid: string) {
  const t = (name + ' ' + fid).toLowerCase()
  const map: Array<[RegExp, string]> = [
    [/esstisch|dining.?table/, 'Esstisch'], [/couchtisch|coffee.?table|beistelltisch/, 'Couchtisch'], [/schreibtisch|desk/, 'Schreibtisch'],
    [/stuhl|stühle|chair/, 'Stühlen'], [/sofa|couch/, 'Sofa'], [/sessel|armchair/, 'Sessel'], [/bett|bed/, 'Bett'],
    [/lowboard|tv/, 'TV-Möbel'], [/sideboard|kommode|dresser/, 'Kommode'], [/regal|shelf/, 'Regal'], [/schrank|wardrobe|cabinet/, 'Schrank'],
    [/küche|kitchen|zeile/, 'Küchenzeile'], [/tisch|table/, 'Tisch'], [/wanne|tub/, 'Wanne'], [/waschtisch|sink/, 'Waschtisch'],
  ]
  for (const [re, v] of map) if (re.test(t)) return v
  return name.length > 22 ? name.slice(0, 21) + '…' : name
}

/* ── Abgleich: was der Laser sieht, der Plan aber nicht kennt ── */
export interface ScanBlob { room: string | null; len: number; a: V2; b: V2; c: V2; n: number }

/**
 * Laserpunkte weit weg von jeder Plankante (> 32 cm) zu Kanten bündeln: fehlende Möbel, Wände an
 * anderer Stelle, Küchenzeile verschoben. Ergebnis: längste zuerst, ab 50 cm.
 */
export function scanBlobs(twin: ScanTwin, floor: RoboFloor, far = 32): ScanBlob[] {
  const n = twin.dev.length, CELLB = 15
  const cells = new Map<string, number[]>()
  for (let i = 0; i < n; i++) {
    if (twin.dev[i] <= far) continue
    const x = twin.walls[i * 2], y = twin.walls[i * 2 + 1]
    const k = Math.floor(x / CELLB) + ',' + Math.floor(y / CELLB)
    const list = cells.get(k); if (list) list.push(i); else cells.set(k, [i])
  }
  const seen = new Set<string>(), out: ScanBlob[] = []
  for (const start of cells.keys()) {
    if (seen.has(start)) continue
    const stack = [start], idx: number[] = []
    seen.add(start)
    while (stack.length) {
      const k = stack.pop()!, [ci, cj] = k.split(',').map(Number)
      idx.push(...cells.get(k)!)
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const q = (ci + di) + ',' + (cj + dj)
        if (!seen.has(q) && cells.has(q)) { seen.add(q); stack.push(q) }
      }
    }
    if (idx.length < 8) continue
    // Hauptachse (PCA) und Ausdehnung entlang der Achse
    let mx = 0, my = 0
    for (const i of idx) { mx += twin.walls[i * 2]; my += twin.walls[i * 2 + 1] }
    mx /= idx.length; my /= idx.length
    let sxx = 0, syy = 0, sxy = 0
    for (const i of idx) { const dx = twin.walls[i * 2] - mx, dy = twin.walls[i * 2 + 1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(ang), uy = Math.sin(ang)
    let t0 = Infinity, t1 = -Infinity
    for (const i of idx) { const t = (twin.walls[i * 2] - mx) * ux + (twin.walls[i * 2 + 1] - my) * uy; t0 = Math.min(t0, t); t1 = Math.max(t1, t) }
    const len = t1 - t0
    if (len < 50) continue
    out.push({ room: roomAt(floor, mx, my), len, n: idx.length, c: { x: mx, y: my }, a: { x: mx + ux * t0, y: my + uy * t0 }, b: { x: mx + ux * t1, y: my + uy * t1 } })
  }
  return out.sort((p, q) => q.len - p.len).slice(0, 6)
}

/** Raum, in dessen Umriss der Punkt liegt (sonst null). */
function roomAt(floor: RoboFloor, x: number, y: number) {
  for (const r of floor.rooms) if (r.polygon.length >= 3 && r.zoneType !== 'outdoor' && inPoly({ x, y }, r.polygon)) return r.name
  return null
}
