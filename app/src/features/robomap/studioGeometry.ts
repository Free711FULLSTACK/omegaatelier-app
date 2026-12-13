import type { HrVectorMap } from './homerun'
import { normPlan, type CleanPlan, type MapRoom, type MapWallPiece, type RoboSim, type V2, type Work } from './model'
import { cleanStretches, JUMP_CM } from './pathKind'

/** The two oblique views and the plan view, as continuous camera parameters so views can blend. */
export const VIEW = { bearing: -Math.PI / 6, elevation: 0.9, flatElevation: Math.PI / 2 }
export const viewFor = (turn: number, flat: boolean) =>
  ({ bearing: (flat ? 0 : VIEW.bearing) + turn * Math.PI / 2, elevation: flat ? VIEW.flatElevation : VIEW.elevation })

/** Oblique bird's-eye camera. All geometric quantities (including height) are centimetres. */
export function cameraFor(grid: RoboSim['grid'], turn: number, flat: boolean) {
  const v = viewFor(turn, flat)
  return cameraAt(grid, v.bearing, v.elevation)
}
export function cameraAt(grid: RoboSim['grid'], bearing: number, elevation: number) {
  const c = Math.cos(bearing), s = Math.sin(bearing)
  const k = Math.sin(elevation), rise = Math.max(0, Math.cos(elevation))
  const cx = grid.ox + grid.w * grid.cell / 2, cy = grid.oy + grid.h * grid.cell / 2
  const at = ({ x, y }: V2, z = 0) => ({
    x: c * (x - cx) - s * (y - cy),
    y: k * (s * (x - cx) + c * (y - cy)) - rise * z,
  })
  const matrix = (offset: V2, rotate = 0, z = 0) => {
    const p = at(offset, z), cos = Math.cos(bearing + rotate), sin = Math.sin(bearing + rotate)
    return `matrix(${fmt3(cos)} ${fmt3(sin * k)} ${fmt3(-sin)} ${fmt3(cos * k)} ${fmt(p.x)} ${fmt(p.y)})`
  }
  const width = (Math.abs(c) * grid.w + Math.abs(s) * grid.h) * grid.cell
  const height = (Math.abs(s) * grid.w + Math.abs(c) * grid.h) * grid.cell * k + rise * 108
  /** Plan direction that points towards the viewer (screen y grows along it). */
  const toward = { x: s, y: c }
  return { at, matrix, width, height, k, rise, bearing, toward, plane: matrix({ x: 0, y: 0 }) }
}
export type Camera = ReturnType<typeof cameraFor>

const fmt = (n: number) => Math.round(n * 10) / 10
const fmt3 = (n: number) => Math.round(n * 1000) / 1000
export const outline = (poly: V2[]) => poly.length ? 'M' + poly.map(({ x, y }) => fmt(x) + ',' + fmt(y)).join('L') + 'Z' : ''

export function inside(poly: V2[], p: V2) {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) hit = !hit
  }
  return hit
}

/** Wall heights of the cut-away model (cm): rooms behind a wall stay visible. */
export const WALL = { back: 68, inner: 38, front: 18, window: .72 }
export interface WallChunk {
  a: V2; b: V2; t: number; win: boolean; first: boolean; last: boolean
  /** Normal of side A and whether a room lies on side A / side B. */
  n: V2; roomA: boolean; roomB: boolean; mullion: boolean; low?: boolean
}

/** Split walls into short chunks so they can be depth-sorted with furniture. Static per map. */
export function wallChunks(walls: MapWallPiece[], rooms: Pick<MapRoom, 'poly'>[], step = 60): WallChunk[] {
  const out: WallChunk[] = []
  const room = (p: V2) => rooms.some(r => r.poly.length > 2 && inside(r.poly, p))
  for (const { a, b, t, extA, extB, win } of walls) {
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length < 0.1) continue
    const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length
    const n = { x: -uy, y: ux }
    const from = -extA, to = length + extB, count = Math.max(1, Math.round((to - from) / step))
    for (let i = 0; i < count; i++) {
      const x0 = from + (to - from) * i / count, x1 = from + (to - from) * (i + 1) / count
      const mid = (x0 + x1) / 2, off = t / 2 + 22
      const m = { x: a.x + mid * ux, y: a.y + mid * uy }
      out.push({
        a: { x: a.x + x0 * ux, y: a.y + x0 * uy }, b: { x: a.x + x1 * ux, y: a.y + x1 * uy }, t, win,
        first: i === 0, last: i === count - 1, n,
        roomA: room({ x: m.x + n.x * off, y: m.y + n.y * off }), roomB: room({ x: m.x - n.x * off, y: m.y - n.y * off }),
        mullion: win && i > 0,
      })
    }
  }
  return out
}

const smooth = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t) }
/** Height of a chunk for this camera. Blends smoothly while the camera turns. */
export function chunkHeight(w: WallChunk, camera: Camera) {
  if (w.low) return 9
  const behind = (room: boolean, front: boolean) => !room ? WALL.back : front ? WALL.inner : WALL.front
  const aFront = smooth(-.3, .3, w.n.x * camera.toward.x + w.n.y * camera.toward.y)
  const h = behind(w.roomB, w.roomA) * aFront + behind(w.roomA, w.roomB) * (1 - aFront)
  return w.win ? h * WALL.window : h
}

export interface WallShape { depth: number; faces: { d: string; light: boolean }[]; top: string; win: boolean; frame: string }
/** Visible faces of one chunk. Ends are drawn only where the wall really ends. */
export function wallShape(w: WallChunk, camera: Camera): WallShape {
  const ux = (w.b.x - w.a.x), uy = (w.b.y - w.a.y), len = Math.hypot(ux, uy) || 1
  const ex = ux / len * .6, ey = uy / len * .6 // hairline overlap between chunks
  const h = chunkHeight(w, camera), half = w.t / 2
  const ring = [
    { x: w.a.x - ex - w.n.x * half, y: w.a.y - ey - w.n.y * half }, { x: w.b.x + ex - w.n.x * half, y: w.b.y + ey - w.n.y * half },
    { x: w.b.x + ex + w.n.x * half, y: w.b.y + ey + w.n.y * half }, { x: w.a.x - ex + w.n.x * half, y: w.a.y - ey + w.n.y * half },
  ]
  const top = ring.map(p => camera.at(p, h)), base = ring.map(p => camera.at(p))
  const faces: WallShape['faces'] = []
  let frame = ''
  if (camera.rise > .01) for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    if (base[i].x <= base[j].x) continue
    if ((i === 1 && !w.last) || (i === 3 && !w.first)) continue
    faces.push({ d: outline([top[i], top[j], base[j], base[i]]), light: top[i].y < top[j].y })
    if (w.mullion && (i === 0 || i === 2)) frame += outline([base[i], top[i]]).slice(0, -1)
  }
  if (w.win) frame += outline([camera.at(w.a, h), camera.at(w.b, h)]).slice(0, -1)
  const mid = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }
  return { depth: camera.at(mid).y, faces, top: outline(top), win: w.win, frame }
}

/** Contact shadow of all walls on the floor, one path. */
export function wallFootprint(chunks: WallChunk[], camera: Camera) {
  let d = ''
  for (const w of chunks) {
    const half = w.t / 2
    d += outline([
      { x: w.a.x - w.n.x * half, y: w.a.y - w.n.y * half }, { x: w.b.x - w.n.x * half, y: w.b.y - w.n.y * half },
      { x: w.b.x + w.n.x * half, y: w.b.y + w.n.y * half }, { x: w.a.x + w.n.x * half, y: w.a.y + w.n.y * half },
    ].map(p => camera.at(p)))
  }
  return d
}

/** Keep all turns, discard repeated samples and collinear intermediate steps. */
export function demoTrail(sim: Pick<RoboSim, 'kx' | 'ky' | 'n'>) {
  const points: V2[] = []
  for (let i = 0; i < sim.n; i++) {
    const p = { x: sim.kx[i], y: sim.ky[i] }
    const a = points[points.length - 2], b = points[points.length - 1]
    if (b && b.x === p.x && b.y === p.y) continue
    if (a && (b.x - a.x) * (p.x - b.x) + (b.y - a.y) * (p.y - b.y) > 0 &&
      Math.abs((b.x - a.x) * (p.y - b.y) - (b.y - a.y) * (p.x - b.x)) < .01) points.pop()
    points.push(p)
  }
  return outline(points).slice(0, -1)
}

export interface TrailRun { clean: boolean; s0: number; s1: number; d: string }
/** The demo route split into cleaning lanes (edge and lane passes) and transit (mapping, transfer, return). */
export function demoRuns(sim: Pick<RoboSim, 'kx' | 'ky' | 'ks' | 'kk' | 'n'>): TrailRun[] {
  const runs: TrailRun[] = []
  let pts: V2[] = [], clean = false, s0 = 0
  const flush = (s1: number) => { if (pts.length > 1) runs.push({ clean, s0, s1, d: outline(pts).slice(0, -1) }) }
  for (let i = 1; i < sim.n; i++) {
    const kind = sim.kk[i] === 2 || sim.kk[i] === 3
    const p = { x: sim.kx[i], y: sim.ky[i] }
    if (!pts.length || kind !== clean) {
      flush(sim.ks[i - 1])
      clean = kind; s0 = sim.ks[i - 1]; pts = [{ x: sim.kx[i - 1], y: sim.ky[i - 1] }]
    }
    const a = pts[pts.length - 2], b = pts[pts.length - 1]
    if (b.x === p.x && b.y === p.y) continue
    if (a && (b.x - a.x) * (p.x - b.x) + (b.y - a.y) * (p.y - b.y) > 0 &&
      Math.abs((b.x - a.x) * (p.y - b.y) - (b.y - a.y) * (p.x - b.x)) < .01) pts.pop()
    pts.push(p)
  }
  flush(sim.n ? sim.ks[sim.n - 1] : 0)
  return runs
}

export function deviceTrail(map: HrVectorMap) {
  const res = map.resolution_cm || 5
  return cleanStretches(map.path ?? [], map.origin, JUMP_CM / res)
    .map(line => 'M' + line.map(([x, y]) => fmt(x * res) + ',' + fmt(y * res)).join('L')).join('')
}

/** The planner must never turn an invalid subset into a whole-home run. Live uses the bridge's own IDs. */
export function previewPlan(rooms: Pick<MapRoom, 'id'>[], ids: string[], work: Work): CleanPlan {
  const chosen = new Set(ids)
  if (chosen.size !== ids.length || ids.some(id => !rooms.some(r => r.id === id))) throw new Error('Bitte die Räume neu wählen.')
  return normPlan({
    custom: ids.length > 0, work, order: ids,
    rooms: Object.fromEntries(rooms.map(r => [r.id, { skip: !chosen.has(r.id) && ids.length > 0 }])),
  })
}

/** Live observations must not borrow a synthetic dock or the last point of a historical route. */
export function devicePosition(map: HrVectorMap, docked: boolean, nowMs: number): V2 | null {
  const age = nowMs / 1000 - (map.fetched_at ?? 0)
  const fresh = map.map_source === 'realtime' && map.route_info?.live && age >= -5 && age < 45
  const p = docked ? map.charger_px : fresh ? map.robot_px : null
  return p && p.every(Number.isFinite) ? { x: p[0] * map.resolution_cm, y: p[1] * map.resolution_cm } : null
}
