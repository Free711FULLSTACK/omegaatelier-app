// Device traffic is captured in memory. No real bridge, credentials or plans are needed.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const vite = await createServer({ root, configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
const originalFetch = globalThis.fetch
const map = {
  ok: true, map_source: 'realtime', layout_revision: 'A', floor: 'EG', floor_id: 1, map_id: 'home',
  rooms: [{ id: 1, name: 'Küche' }, { id: 4, name: 'Flur' }],
}
const stored = { ...map, map_source: 'stored', room_reference: 'last_cleaning' }
let fresh = map
const writes = []
try {
  const { HomeRun } = await vite.ssrLoadModule('/src/features/robomap/homerun.ts')
  const hr = new HomeRun({ url: 'http://localhost:8787' })
  globalThis.location = { hostname: 'localhost' }
  globalThis.fetch = async (url, options) => {
    assert.equal(options.redirect, 'error')
    if (options.method === 'GET') {
      assert.equal(url, 'http://localhost:8787/api/map/vector?force=1')
      return Response.json(fresh)
    }
    assert.equal(url, 'http://localhost:8787/api/map/target-clean')
    writes.push(JSON.parse(options.body))
    return Response.json({ ok: true })
  }

  for (const change of [
    { ...stored }, { ok: false, error: 'Keine Karte' }, { map_source: 'cached' }, { layout_revision: 'B' },
    { floor: 'OG' }, { floor_id: 2 }, { map_id: 'other' },
    { rooms: [map.rooms[0]] }, { rooms: [...map.rooms, map.rooms[1]] },
    { rooms: [map.rooms[0], { id: 4, name: 'Bad' }] },
  ]) {
    fresh = { ...map, ...change }
    await assert.rejects(hr.cleanMapRooms(map, [1, 4], 1, true), /geändert|Keine Karte/)
  }
  fresh = map
  for (const ids of [[], [4, 4], [-1], [1.5], [256]]) {
    await assert.rejects(hr.cleanMapRooms(map, ids, 1, false), /Ungültige/)
  }
  for (const count of [0, 6, 1.5]) await assert.rejects(hr.cleanMapRooms(map, [1], count, false), /Ungültige/)
  fresh = stored
  await assert.rejects(hr.cleanMapRooms(stored, [1], 1, false), /Etage/)
  assert.equal(writes.length, 0)
  await hr.cleanMapRooms(stored, [4, 1], 2, true)
  assert.deepEqual(writes, [{ mode: 'rooms', target: [4, 1], passes: 2, revision: 'A', confirm_floor: true }])
  for (const body of [{}, { ok:false }, null]) {
    globalThis.fetch = async () => Response.json(body)
    await assert.rejects(hr.command('locate'), /nicht bestätigt|HTTP/)
  }
  console.log('HomeRun · 19 unsafe selections blocked, one multi-room request, 3 missing or negative acknowledgements rejected.')
} finally {
  globalThis.fetch = originalFetch
  await vite.close()
}
