// Exercise the real resolvers with synthetic survey results and no network.
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const vite = await createServer({
  root, configFile: false, envFile: false, appType: 'custom',
  resolve: { alias: { '@': root + 'src' } },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false },
})
const originalFetch = globalThis.fetch
let requests = 0
globalThis.fetch = async () => { requests++; throw new Error('Offline test') }
function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

try {
  const { loadNeighbourhood } = await vite.ssrLoadModule('/src/components/3d/useNeighbourhood.ts')
  const { generateNeighbourhood } = await vite.ssrLoadModule('/src/lib/world/index.ts')
  const { localToGeo } = await vite.ssrLoadModule('/src/lib/composer/geo.ts')
  const centre = { x: 10.7, z: 5.25 }
  const input = { planId: 'offline', geo: { lat: 0, lng: 0 }, centre, style: 'de', detail: 'low' }
  const generated = generateNeighbourhood({ ...input, widthM: 21.4, depthM: 10.5, seed: 1 })
  const at = (x, y) => localToGeo(input.geo, { x, y })
  const box = (x, y) => [[-5,-4],[5,-4],[5,4],[-5,4],[-5,-4]].map(([dx,dy]) => at(x + dx, y + dy))
  const asOsm = ({ lat, lng }) => ({ lat, lon: lng })
  const rings = [box(0, 0), box(38, -20)]
  const buildings = rings.map(points => ({
    properties: {}, geometry: { type: 'Polygon', coordinates: [points.map(p => [p.lng, p.lat])] },
  }))
  const cadastre = { fetchSite: async () => ({ buildings, parcels: [] }) }
  const osm = { fetchSite: async () => ({ elements: [
    ...rings.map((points, id) => ({ id, type: 'way', tags: { building: 'yes' }, geometry: points.map(asOsm) })),
    { id: 8, type: 'way', tags: { highway: 'residential' }, geometry: [at(-40, 12), at(40, 20)].map(asOsm) },
    { id: 9, type: 'node', tags: { highway: 'bus_stop' }, ...asOsm(at(0, 16)) },
  ] }) }
  const offline = async () => { throw new Error('Source offline') }
  const none = { osm: { fetchSite: offline }, cadastre: { fetchSite: offline }, lod2: { fetchAround: offline } }
  const stages = []
  const publish = stage => stages.push(stage)
  const signal = new AbortController().signal
  await loadNeighbourhood(input, signal, publish, none)
  assert.equal(stages.length, 0, 'all sources offline must retain the generated map')

  const heights = deferred()
  const pending = loadNeighbourhood(input, signal, publish, {
    ...none, cadastre, lod2: { fetchAround: () => heights.promise },
  })
  await setImmediate()
  assert.equal(stages.length, 1, 'OSM failure or slow LoD2 must not block the cadastre')
  assert.equal(stages[0].source, 'cadastre')
  const measured = [{ at: at(38, -20), heightM: 11.6, roofShape: 'flat' }]
  heights.resolve(measured)
  await pending
  assert.deepEqual(stages.map(s => s.world.houses[0].stories), [1, 4])
  assert.equal(stages[1].world.houses[0].roof, 'flat')
  console.log('PASS Offline fallback, cadastre without OSM and delayed LoD2 refinement')

  await loadNeighbourhood(input, signal, publish, { ...none, osm })
  assert.equal(stages[2].source, 'osm')
  const near = (point, dx, dz) => assert.ok(Math.hypot(point.x - centre.x - dx, point.z - centre.z - dz) < 1e-5)
  for (const { world } of stages) {
    assert.deepEqual(world.network.centre, generated.network.centre)
    assert.equal(world.houses.length, 1, 'exclude the plan itself')
    near(world.houses[0].centre, 38, -20)
  }
  near(stages[2].world.network.segments[0].a, -40, 12)
  near(stages[2].world.furniture[0].at, 0, 16)
  console.log('PASS Matching plan, building, street and bus stop coordinates across providers')

  // The fake transports deliberately ignore abort and resolve after the move.
  const old = new AbortController()
  const lateBase = deferred(), lateHeights = deferred()
  const first = loadNeighbourhood(input, old.signal, publish, { ...none, osm: { fetchSite: () => lateBase.promise } })
  const second = loadNeighbourhood(input, old.signal, publish, {
    ...none, cadastre, lod2: { fetchAround: () => lateHeights.promise },
  })
  await setImmediate()
  assert.equal(stages.length, 4)
  old.abort()
  const moved = { ...input, geo: { lat: 1, lng: 1 } }
  const newRoad = { id: 21, type: 'way', tags: { highway: 'residential' },
    geometry: [-20, 20].map(x => asOsm(localToGeo(moved.geo, { x, y: -3 }))) }
  await loadNeighbourhood(moved, signal, publish, {
    ...none, osm: { fetchSite: async () => ({ elements: [newRoad] }) },
  })
  lateBase.resolve(await osm.fetchSite())
  lateHeights.resolve(measured)
  await Promise.all([first, second])
  assert.equal(stages.length, 5, 'late base map or height update replaced the new location')
  near(stages.at(-1).world.network.segments[0].a, -20, -3)
  assert.equal(requests, 0)
  console.log('PASS No stale updates after a location change, no network requests')
} finally {
  globalThis.fetch = originalFetch
  await vite.close()
}
