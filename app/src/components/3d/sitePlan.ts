import { Vector3 } from 'three'
import type { Wall } from '@/types'
import type { Neighbourhood, Vec2 } from '@/lib/world'

export interface SiteFrame {
  cx: number
  cz: number
  span: number
  city?: boolean
  aspect?: number
}

/** Both overview buttons frame the same street, even on a portrait phone.
 * Keep a small offset at the pole so OrbitControls has a stable north. */
export function sitePose({ cx, cz, span, city, aspect = 1 }: SiteFrame, overhead = false) {
  const scale = Math.max(1, 0.68 / Math.max(0.35, aspect))
  const radius = Math.min(230, Math.max(74, span * 3.8) * scale)
  const angle = city ? 0.38 : Math.PI / 4
  const reach = radius * Math.cos(0.76)
  return {
    target: new Vector3(cx, 0.2, cz),
    pos: overhead
      ? new Vector3(cx, Math.max(108, radius), cz + 0.01)
      : new Vector3(cx + reach * Math.sin(angle), radius * Math.sin(0.76), cz + reach * Math.cos(angle)),
  }
}

export interface SiteOverview {
  streets: string
  buildings: string
  width: number
  depth: number
  radius: number
}

/** Small north-up SVG built from the same metres as the rendered scene.
 * A pair of paths keeps the DOM cost independent of the number of parcels. */
export function siteOverview(world: Neighbourhood, width: number, depth: number): SiteOverview {
  const origin = world.network.centre
  const radius = Math.max(70, width, depth)
  const point = ({ x, z }: Vec2) => (x - origin.x).toFixed(1) + ' ' + (z - origin.z).toFixed(1)
  const streets = world.network.segments
    .filter(({ a, b }) => Math.min(a.x, b.x) <= origin.x + radius && Math.max(a.x, b.x) >= origin.x - radius
      && Math.min(a.z, b.z) <= origin.z + radius && Math.max(a.z, b.z) >= origin.z - radius)
    .map(({ a, b }) => 'M' + point(a) + 'L' + point(b)).join('')
  const buildings: string[] = []
  for (const house of world.houses) {
    const { centre, widthM, depthM, plot } = house
    if (Math.abs(centre.x - origin.x) > radius + widthM || Math.abs(centre.z - origin.z) > radius + depthM) continue
    const w = widthM / 2, d = depthM / 2
    const ring = house.footprint ?? [{ x: -w, z: -d }, { x: w, z: -d }, { x: w, z: d }, { x: -w, z: d }]
    const cos = Math.cos(plot.rotationY), sin = Math.sin(plot.rotationY)
    if (ring.length >= 3) buildings.push('M' + ring.map(({ x, z }) => point({
      x: centre.x + x * cos + z * sin,
      z: centre.z - x * sin + z * cos,
    })).join('L') + 'Z')
  }
  return { streets, buildings: buildings.join(''), width, depth, radius }
}

/** Focus, not camera position, controls the detail budget. An orbit around
 * the same house must never rebuild the entire district as its azimuth changes. */
export function nextDetailAnchor(current: Vec2, focus: Vec2): Vec2 {
  const step = 25
  const dx = focus.x - current.x, dz = focus.z - current.z
  if (Math.max(Math.abs(dx), Math.abs(dz)) < step * 0.8) return current
  return {
    x: current.x + Math.round(dx / step) * step,
    z: current.z + Math.round(dz / step) * step,
  }
}


/** Fit the two sides independently. A neighbouring parcel on one side
 * shouldn't erase the entire garden. Surveyed streets have no model blocks. */
export function gardenBounds({ network, plots }: Neighbourhood, walls: readonly Wall[] = []) {
  const block = network.blocks.find(b => b.gi === 0 && b.gj === 0)
  if (!block) return null
  const { x, z } = network.centre
  const width = 2 * x, depth = 2 * z
  let west = block.minX, east = block.maxX
  for (const p of plots) {
    if (p.blockId !== block.id || p.use === 'reserved') continue
    if (p.centre.x < x) west = Math.max(west, p.centre.x + p.widthM / 2)
    else east = Math.min(east, p.centre.x - p.widthM / 2)
  }
  west += 0.6
  east -= 0.6
  const north = block.minZ + 0.8, south = block.maxZ - 0.8
  if (west > -0.5 || east < width + 0.5 || north > -1 || south < depth + 1) return null

  // Match HouseFacade: wide sliding doors are terrace openings. Only
  // connect a door on the perimeter, never an internal partition.
  let start = { x, z: depth }
  let gateX = x, fromNorth = false
  for (const wall of walls) {
    if (wall.subtype !== 'door' || (wall.openingWidth ?? 90) >= 140) continue
    const px = (wall.a.x + wall.b.x) / 200, pz = (wall.a.y + wall.b.y) / 200
    if (px < 0 || px > width || pz < 0 || pz > depth) continue
    if (Math.min(pz, depth - pz) < 0.05 && Math.abs(wall.a.y - wall.b.y) < 5) {
      gateX = px
      fromNorth = pz < z
    } else if (Math.min(px, width - px) < 0.05 && Math.abs(wall.a.x - wall.b.x) < 5) {
      gateX = px < x ? Math.max(west + 1.8, -4) : Math.min(east - 1.8, width + 4)
      if (gateX > -2 && gateX < width + 2) continue
      fromNorth = pz < z * 0.7
    } else continue
    start = { x: px, z: pz }
    break
  }
  return { west, east, north, south, width, depth, start, gateX, fromNorth }
}
