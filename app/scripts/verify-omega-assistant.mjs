import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'
import { resolve, dirname } from 'node:path'
import { decodeTuyaMap } from '../../bridge/tuyaMapDecoder.ts'
import { TuyaAdapter } from '../../bridge/tuyaAdapter.ts'
import { createBridgeServer } from '../../bridge/server.ts'

// Isolated in-memory browser globals: no user's plans, credentials or robot.
const storage = new Map()
globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key) }
globalThis.window = { dispatchEvent() {}, location: { origin: 'http://localhost:5173' } }
globalThis.location = { hostname: 'localhost', origin: 'http://localhost:5173', search: '' }
const app = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const vite = await createServer({ root: app, configFile: false, resolve: { alias: { '@': resolve(app, 'src') } }, server: { middlewareMode: true }, appType: 'custom' })
let passed = 0
async function check(name, fn) { await fn(); console.log(`PASS ${name}`); passed++ }
const map = { ok: true, width: 100, height: 100, resolution_cm: 5, origin: [0, 0], walls: [], charger_px: null,
  map_id: 'map-1', floor_id: 'floor-1', floor: 'Erdgeschoss', layout_revision: 'rev-1', map_source: 'realtime',
  rooms: [{ id: 1, name: 'Küche', area_m2: 12, rings: [[[0, 0], [10, 0], [10, 10]]] }, { id: 2, name: 'Flur', area_m2: 5, rings: [] }] }
let sidecar
try {
  const router = await vite.ssrLoadModule('/src/services/universalIntentRouter.ts')
  const actions = await vite.ssrLoadModule('/src/services/omegaAssistantActions.ts')
  const { usePlanStore } = await vite.ssrLoadModule('/src/store/usePlanStore.ts')
  const { HomeRun } = await vite.ssrLoadModule('/src/features/robomap/homerun.ts')
  const { createDemoPlan } = await vite.ssrLoadModule('/src/data/demoPlan.ts')
  const doc = createDemoPlan()
  const floor = doc.floors.find(f => f.id === doc.activeFloorId)
  const room = floor.rooms.find(r => r.name === 'Küche')
  assert.ok(room)
  const context = { doc, map, robotUrl: 'http://localhost:8787', selection: { type: 'furniture', ids: [floor.furniture[0].id] } }
  const route = input => router.routeUniversalIntent(input, context)
  for (const input of ['', 'constructor', 'toString', 'Lösche alle Wände', 'Reinige Küche oder Flur', 'Reinige Küche nicht', 'Reinige Küche morgen', 'Reinige Küche danach Flur', 'Reinige Keller', 'Reinige Küche und Küche', 'x'.repeat(1001)]) {
    await check(`reject ${JSON.stringify(input.slice(0, 45))}`, () => assert.equal(route(input).kind, 'message'))
  }
  await check('multiple rooms are one atomic job', () => {
    const proposal = route('Bitte reinige Küche und Flur zweimal')
    assert.equal(proposal.kind, 'cleaning'); assert.equal(proposal.chain.steps.length, 1)
    assert.deepEqual(proposal.chain.steps[0].roomIds, [1, 2]); assert.equal(proposal.chain.steps[0].passes, 2)
  })
  await check('missing map never falls back to whole-home start', () => assert.equal(router.routeUniversalIntent('Reinige Küche', { ...context, map: null }).kind, 'message'))
  await check('cached map is not targetable', () => assert.equal(router.routeUniversalIntent('Reinige Küche', { ...context, map: { ...map, map_source: 'cached' } }).kind, 'message'))
  await check('saved map requires explicit floor confirmation', () => assert.equal(router.routeUniversalIntent('Reinige Küche', { ...context, map: { ...map, map_source: 'stored', room_reference: 'last_cleaning' } }).requiresFloorConfirmation, true))
  await check('explicit whole-home action', () => assert.equal(route('Reinige die ganze Wohnung').chain.steps[0].action, 'start'))
  await check('unknown requests need no map read', () => assert.equal(router.requiresRobotMap('Reinige Küche nicht'), false))
  const rename = route('Benenne Raum Küche in Kochbereich um')
  await check('rename plans without mutating source', () => { assert.equal(rename.kind, 'floorplan'); assert.equal(room.name, 'Küche') })
  usePlanStore.getState().loadDocument(doc)
  const viewport = { ...usePlanStore.getState().viewport }
  await check('rename uses existing history and preserves viewport', () => {
    actions.applyFloorplanMutation(rename.mutation)
    assert.equal(usePlanStore.getState().doc.floors[0].rooms.find(r => r.id === room.id).name, 'Kochbereich')
    assert.equal(usePlanStore.getState().past.length, 1); assert.deepEqual(usePlanStore.getState().viewport, viewport)
  })
  await check('existing undo restores rename', () => { usePlanStore.getState().undo(); assert.equal(usePlanStore.getState().doc.floors[0].rooms.find(r => r.id === room.id).name, 'Küche') })
  await check('changed document rejects stale mutation', () => assert.throws(() => actions.applyFloorplanMutation({ ...rename.mutation, updatedAt: 'stale' }), /geändert/))
  await check('selected furniture move', () => { assert.equal(route('Verschiebe Auswahl 20 cm nach rechts').kind, 'floorplan') })
  await check('locked furniture is not moved', () => {
    const copy = structuredClone(doc); copy.floors[0].furniture[0].locked = true
    assert.equal(router.routeUniversalIntent('Verschiebe Auswahl 20 cm nach rechts', { ...context, doc: copy }).kind, 'message')
  })
  await check('public bridge rejected', () => assert.throws(() => actions.assertLocalBridge('https://example.com'), /lokale/))
  await check('private LAN bridge accepted', () => actions.assertLocalBridge('http://192.168.1.10:8787'))
  await check('public hostname with private-looking prefix rejected', () => assert.throws(() => actions.assertLocalBridge('https://10.example.com'), /lokale/))
  await check('credential URL rejected', () => assert.throws(() => actions.assertLocalBridge('http://user:secret@localhost:8787'), /lokale/))
  await check('map normalization validation', () => assert.deepEqual(decodeTuyaMap(JSON.stringify(map)), map))
  await check('invalid binary map rejected', () => assert.throws(() => decodeTuyaMap('not-tuya-json')))
  await check('duplicate room IDs rejected', () => assert.throws(() => decodeTuyaMap({ ...map, rooms: [map.rooms[0], map.rooms[0]] })))
  await check('nonfinite coordinates rejected', () => assert.throws(() => decodeTuyaMap({ ...map, origin: [NaN, 0] })))

  let writes = 0, reads = 0, currentMap = map
  let currentCaps = { profile: 'cloud', features: ['start', 'pause', 'home', 'room_target'] }
  HomeRun.prototype.req = async (path, body) => {
    if (body !== undefined) { writes++; return { ok: true } }
    if (path === '/api/state') return { source: 'sim', connected: true, state: 'idle' }
    if (path === '/api/capabilities') return currentCaps
    if (path.startsWith('/api/map/vector')) { reads++; return structuredClone(currentMap) }
    throw new Error('Unexpected mock endpoint: ' + path)
  }
  await check('planning performs reads only', async () => { await actions.planAssistantIntent('Reinige Küche'); assert.equal(writes, 0); assert.ok(reads) })
  await check('confirmed room job reaches existing target-clean once', async () => {
    await actions.executeCleaningChain(route('Reinige Küche').chain, false); assert.equal(writes, 1)
  })
  await check('stale map never sends a command', async () => {
    currentMap = { ...map, layout_revision: 'changed' }
    await assert.rejects(actions.executeCleaningChain(route('Reinige Küche').chain), /geändert/); assert.equal(writes, 1); currentMap = map
  })
  await check('saved floor cannot run without confirmation', async () => {
    currentMap = { ...map, map_source: 'stored', room_reference: 'last_cleaning' }
    const proposal = router.routeUniversalIntent('Reinige Küche', { ...context, map: currentMap })
    await assert.rejects(actions.executeCleaningChain(proposal.chain, false), /Etage/); assert.equal(writes, 1); currentMap = map
  })
  await check('multi-step chain rejected', async () => await assert.rejects(actions.executeCleaningChain({ robotUrl: context.robotUrl, steps: [{ kind: 'command', action: 'start' }, { kind: 'command', action: 'home' }] }), /atomarer/))
  await check('unsupported room capability never writes', async () => {
    currentCaps = { profile: 'generic', features: ['start'] }
    await assert.rejects(actions.executeCleaningChain(route('Reinige Küche').chain), /keine überprüfte/); assert.equal(writes, 1)
  })
  await check('bridge adapter rejects public upstream', () => assert.throws(() => new TuyaAdapter({ baseUrl: 'https://example.com' }), /loopback/))
  const adapter = new TuyaAdapter({ fetcher: async () => new Response(JSON.stringify(map), { headers: { 'Content-Type': 'application/json' } }) })
  await check('bridge adapter validates normalized upstream', async () => assert.deepEqual(await adapter.map(), map))
  sidecar = createBridgeServer({ adapter })
  await new Promise(resolve => sidecar.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${sidecar.address().port}`
  await check('sidecar health is read-only', async () => assert.equal((await (await fetch(url + '/api/health')).json()).read_only, true))
  await check('sidecar rejects writes', async () => assert.equal((await fetch(url + '/api/command', { method: 'POST' })).status, 405))
  await check('sidecar rejects foreign origin', async () => assert.equal((await fetch(url + '/api/state', { headers: { Origin: 'https://example.com' } })).status, 403))
  await check('sidecar rejects malformed target and stays available', async () => assert.equal((await fetch(url + '//[')).status, 400))
  await check('sidecar proxies valid map', async () => assert.deepEqual(await (await fetch(url + '/api/map/vector')).json(), map))
  console.log(`\n${passed} checks passed. No real robot command was sent.`)
} finally {
  if (sidecar) { sidecar.closeAllConnections(); await new Promise(resolve => sidecar.close(resolve)) }
  await vite.close()
}
