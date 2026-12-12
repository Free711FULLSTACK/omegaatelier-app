import assert from 'node:assert/strict'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three'
import { createServer } from 'vite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const vite = await createServer({
  root, configFile: false, resolve: { alias: { '@': resolve(root, 'src') } },
  define: { __OMEGA_MODELS__: JSON.stringify(['chair-dining', 'city/paris-2k']) },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true }, appType: 'custom',
})
try {
  const { sitePose, siteOverview, nextDetailAnchor, gardenBounds } = await vite.ssrLoadModule('/src/components/3d/sitePlan.ts')
  const { generateNeighbourhood, CITY_STYLES, seedForPlan } = await vite.ssrLoadModule('/src/lib/world/index.ts')
  const { batchStatic } = await vite.ssrLoadModule('/src/components/3d/Static.tsx')
  const { hasModel } = await vite.ssrLoadModule('/src/assets/modelRegistry.ts')
  const { CITY_IDS, CITIES } = await vite.ssrLoadModule('/src/components/3d/cities.ts')
  assert.equal(hasModel('plant'), false)
  assert.equal(hasModel('chair-dining'), true)
  assert.equal(hasModel('toString'), false)
  assert.deepEqual(CITY_IDS, ['paris'])
  assert.equal(CITIES.paris.full, '/models/city/paris-2k.glb')
  assert.equal(CITIES.paris.full, CITIES.paris.light)
  console.log('PASS Missing GLBs stay procedural, available city resolution is reused')

  let scenes = 0
  for (const style of CITY_STYLES) {
    for (const [width, depth] of [[6, 8], [21.4, 10.5], [30, 20]]) {
      const centre = { x: width / 2, z: depth / 2 }
      const input = { style, centre, widthM: width, depthM: depth, detail: 'medium', seed: seedForPlan('demo', style) }
      const world = generateNeighbourhood(input)
      const bounds = gardenBounds(world)
      const block = world.network.blocks.find(b => b.gi === 0 && b.gj === 0)
      assert.ok(bounds && bounds.west < 0 && bounds.east > width && bounds.north < 0 && bounds.south > depth)
      assert.ok(bounds.north > block.minZ && bounds.south < block.maxZ)
      assert.ok(bounds.west > block.minX && bounds.east < block.maxX)
      for (const p of world.plots.filter(p => p.blockId === block.id && p.use !== 'reserved')) {
        assert.ok(p.centre.x + p.widthM / 2 < bounds.west || p.centre.x - p.widthM / 2 > bounds.east,
          'garden must leave room for every neighbouring plot')
      }
      const door = (x, y, dx = 0.6, dy = 0) => ({
        subtype: 'door', a: { x: 100 * (x - dx), y: 100 * (y - dy) }, b: { x: 100 * (x + dx), y: 100 * (y + dy) },
      })
      const west = gardenBounds(world, [door(2, 2), { ...door(2, depth), openingWidth: 340 }, door(0, 3, 0, 0.6)])
      assert.deepEqual(west.start, { x: 0, z: 3 })
      assert.ok(west.gateX > bounds.west + 1.4 && west.gateX < -1.5)
      const east = gardenBounds(world, [door(width, 3, 0, 0.6)])
      assert.ok(east.gateX < bounds.east - 1.4 && east.gateX > width + 1.5)
      assert.equal(gardenBounds(world, [door(2, 0)]).fromNorth, true)
      assert.equal(gardenBounds(world, [door(2, depth)]).fromNorth, false)
      assert.equal(gardenBounds({ ...world, network: { ...world.network, blocks: [] } }), null)
      const mini = siteOverview(world, width, depth)
      assert.ok(mini.streets.startsWith('M') && mini.buildings.endsWith('Z'))
      assert.doesNotMatch(mini.streets + mini.buildings, /NaN|Infinity|undefined/)
      assert.deepEqual(siteOverview(generateNeighbourhood(input), width, depth), mini)
      assert.deepEqual(world.network.centre, centre)
      for (const aspect of [390 / 844, 1, 1440 / 900]) {
        for (const overhead of [false, true]) {
          const { pos, target } = sitePose({ cx: centre.x, cz: centre.z, span: Math.max(width, depth), aspect }, overhead)
          const camera = new PerspectiveCamera(38, aspect, 0.1, 1000)
          camera.position.copy(pos)
          camera.lookAt(target)
          camera.updateMatrixWorld()
          const visible = (x, y, z) => {
            const screen = new Vector3(x, y, z).project(camera)
            return Math.max(Math.abs(screen.x), Math.abs(screen.y), Math.abs(screen.z)) < 1
          }
          for (const x of [0, width]) for (const z of [0, depth]) {
            assert.ok(visible(x, 0, z) && visible(x, 9, z), 'whole building must fit including the roof')
          }
          const streetVisible = world.network.segments.some(({ a, b }) => Array.from({ length: 11 }, (_, i) =>
            visible(a.x + (b.x - a.x) * i / 10, 0, a.z + (b.z - a.z) * i / 10)).some(Boolean))
          assert.ok(streetVisible, 'street must be visible in ' + [style, width, aspect, overhead].join('/'))
          scenes++
        }
      }
    }
  }
  console.log('PASS ' + scenes + ' camera projections across all neighbourhood styles and screen shapes')
  console.log('PASS Garden clearances, access on all four sides and surveyed-site exclusion')

  const original = { x: 10, z: 5 }
  assert.equal(nextDetailAnchor(original, { x: 25, z: -13 }), original)
  const moved = nextDetailAnchor(original, { x: 36, z: 43 })
  assert.deepEqual(moved, { x: 35, z: 55 })
  assert.equal(nextDetailAnchor(moved, { x: 36, z: 43 }), moved)
  console.log('PASS Orbit and small focus changes keep static geometry intact')

  const group = new Group()
  group.position.set(45, 0, 0)
  const geo = new BoxGeometry()
  const stone = new MeshStandardMaterial()
  for (let x = 0; x < 12; x++) {
    const mesh = new Mesh(geo, stone)
    mesh.position.x = x
    group.add(mesh)
  }
  const glass = new Mesh(geo, new MeshStandardMaterial({ transparent: true }))
  group.add(glass)
  group.updateMatrixWorld(true)
  const { created, hidden } = batchStatic(group)
  assert.equal(hidden.length, 12)
  assert.equal(created.length, 1)
  assert.equal(glass.visible, true)
  created[0].geometry.computeBoundingBox()
  assert.equal(created[0].geometry.boundingBox.min.x, -0.5)
  assert.equal(created[0].geometry.boundingBox.max.x, 11.5)
  console.log('PASS Static batching retains world transforms and transparent surfaces')
} finally {
  await vite.close()
}
