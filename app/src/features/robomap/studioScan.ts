import type { HrVectorMap } from './homerun'
import type { MapWallPiece, RoboSim, V2 } from './model'
import { wallChunks } from './studioGeometry'

/**
 * Display only. Grow both axes before choosing the longer run at a corner or
 * junction. A return belongs to one run, and gaps (in particular doors) stay
 * open. Keep isolated hits, e.g. table legs, as low relief. The robot's grid
 * and the coordinates used for room orders always retain the original scan.
 */
export function scanChunks(map: Pick<HrVectorMap, 'walls' | 'resolution_cm'>, rooms: RoboSim['rooms']) {
  const res = map.resolution_cm || 5
  const cells = new Set(map.walls.map(([x, y]) => x + ',' + y))
  const runs: { x: number; y: number; dx: number; dy: number; length: number }[] = []
  for (const [x, y] of map.walls) {
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      if (cells.has((x - dx) + ',' + (y - dy))) continue
      let length = 1
      while (cells.has((x + dx * length) + ',' + (y + dy * length))) length++
      runs.push({ x, y, dx, dy, length })
    }
  }
  runs.sort((a, b) => b.length - a.length || a.y - b.y || a.x - b.x || b.dx - a.dx)
  const walls: MapWallPiece[] = [], hits: MapWallPiece[] = []
  for (const { x, y, dx, dy, length } of runs) {
    const point = (i: number) => ({ x: (x + dx * i + dy / 2) * res, y: (y + dy * i + dx / 2) * res })
    let start = 0
    for (let i = 0; i <= length; i++) {
      if (i < length && cells.delete((x + dx * i) + ',' + (y + dy * i))) continue
      if (i > start) {
        const short = length * res < 24
        const pieces = short ? hits : walls
        pieces.push({ a: point(start), b: point(i), t: short ? res : Math.max(res, 9), extA: 0, extB: 0, win: false })
      }
      start = i + 1
    }
  }
  return [...wallChunks(walls, rooms), ...wallChunks(hits, rooms).map(w => ({ ...w, low: true }))]
}

/** Several well-inside alternatives for narrow/irregular rooms. Use the actual
 * room mask (including holes), not the centre of its bounding rectangle. */
export function labelAnchors(sim: Pick<RoboSim, 'rooms' | 'roomGrid' | 'grid' | 'clear' | 'live'>) {
  const { grid: { ox, oy, cell, w, h }, clear, roomGrid } = sim
  const step = Math.max(1, Math.round(14 / cell), Math.ceil(Math.sqrt(w * h / 20000)))
  const samples = sim.rooms.map(() => [] as (V2 & { clearance: number })[])
  for (let j = 0; j < h; j += step) for (let i = 0; i < w; i += step) {
    const k = j * w + i, r = roomGrid[k]
    if (r >= 0 && clear[k] >= 12) samples[r]?.push({ x: ox + (i + .5) * cell, y: oy + (j + .5) * cell, clearance: clear[k] })
  }
  return sim.rooms.map((room, i) => {
    const points = samples[i]
    if (!points.length) return [room.label]
    const cx = points.reduce((s, p) => s + p.x, 0) / points.length
    const cy = points.reduce((s, p) => s + p.y, 0) / points.length
    const rank = (p: typeof points[number]) => Math.hypot(p.x - cx, p.y - cy) - Math.min(75, p.clearance) * .85
    points.sort((a, b) => rank(a) - rank(b))
    const result = sim.live ? [points[0]] : [room.label]
    for (const p of points) {
      if (result.every(q => Math.hypot(q.x - p.x, q.y - p.y) >= 24)) result.push(p)
      if (result.length >= 48) break
    }
    return result
  })
}
