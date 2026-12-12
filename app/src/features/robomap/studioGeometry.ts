import type { HrVectorMap } from './homerun'
import { normPlan, type CleanPlan, type MapRoom, type MapWallPiece, type RoboSim, type V2, type Work } from './model'
import { cleanStretches, JUMP_CM } from './pathKind'

/** Oblique bird's-eye camera. All geometric quantities (including height) are centimetres. */
export function cameraFor(grid: RoboSim['grid'], turn: number, flat: boolean) {
  const bearing = (flat ? 0 : -Math.PI / 6) + turn * Math.PI / 2
  const elevation = flat ? Math.PI / 2 : Math.PI / 4
  const c = Math.cos(bearing), s = Math.sin(bearing)
  const k = Math.sin(elevation), rise = Math.cos(elevation)
  const cx = grid.ox + grid.w * grid.cell / 2, cy = grid.oy + grid.h * grid.cell / 2
  const at = ({ x, y }: V2, z = 0) => ({
    x: c * (x - cx) - s * (y - cy),
    y: k * (s * (x - cx) + c * (y - cy)) - rise * z,
  })
  const matrix = (offset: V2, rotate = 0, z = 0) => {
    const p = at(offset, z), cos = Math.cos(bearing + rotate), sin = Math.sin(bearing + rotate)
    return `matrix(${cos} ${sin * k} ${-sin} ${cos * k} ${p.x} ${p.y})`
  }
  const width = (Math.abs(c) * grid.w + Math.abs(s) * grid.h) * grid.cell
  const height = (Math.abs(s) * grid.w + Math.abs(c) * grid.h) * grid.cell * k + rise * 108
  return { at, matrix, width, height, k, rise, bearing, plane: matrix({ x: 0, y: 0 }) }
}
export type Camera = ReturnType<typeof cameraFor>

const fmt = (n: number) => Math.round(n * 10) / 10
export const outline = (poly: V2[]) => poly.length ? 'M' + poly.map(({ x, y }) => fmt(x) + ',' + fmt(y)).join('L') + 'Z' : ''

/** Group all visible wall faces by material. Thousands of laser pixels cost only a few SVG paths. */
export function wallsFor(walls: MapWallPiece[], camera: Camera) {
  const paths = { left: '', right: '', caps: '', glass: '', panes: '', frames: '', shade: '' }
  for (const { a, b, t, extA, extB, win } of walls) {
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length < 0.1) continue
    const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length
    const corner = (x: number, y: number) => ({ x: a.x + x * ux - y * uy, y: a.y + x * uy + y * ux })
    const ring = [corner(-extA, -t/2), corner(length + extB, -t/2), corner(length + extB, t/2), corner(-extA, t/2)]
    const height = win ? 49 : 68
    const top = ring.map(p => camera.at(p, height)), base = ring.map(p => camera.at(p))
    paths[win ? 'glass' : 'caps'] += outline(top)
    paths.shade += outline(base)
    if (win) {
      // The pane sits between two solid jambs. Keep profiles out of laser maps.
      paths.frames += outline([camera.at(a, height), camera.at(b, height)]).slice(0, -1)
      const count = Math.ceil(length / 110)
      for (let i = 1; i < count; ++i) {
        const x = length * i / count
        paths.frames += outline([camera.at(corner(x, -t/2), height), camera.at(corner(x, t/2), height)]).slice(0, -1)
      }
    }
    if (camera.rise < .01) continue
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      if (base[i].x <= base[j].x) continue
      const side = win ? 'panes' : top[i].y < top[j].y ? 'left' : 'right'
      paths[side] += outline([top[i], top[j], base[j], base[i]])
      if (win && (i === 0 || i === 2)) {
        const count = Math.ceil(length / 110)
        for (let m = 1; m < count; ++m) {
          const point = corner(length * m / count, i ? t/2 : -t/2)
          paths.frames += outline([camera.at(point), camera.at(point, height)]).slice(0, -1)
        }
      }
    }
  }
  return paths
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
