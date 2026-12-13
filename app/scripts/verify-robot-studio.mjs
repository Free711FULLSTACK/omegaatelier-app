import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

// A generated public floor and a tiny synthetic laser scan. No network or browser storage.
const root = fileURLToPath(new URL('../', import.meta.url))
const vite = await createServer({
  root, configFile: false, appType: 'custom', esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': resolve(root, 'src') } }, server: { middlewareMode: true, hmr: false, ws: false },
})
try {
  const load = name => vite.ssrLoadModule('/src/features/robomap/' + name)
  const { TEMPLATES } = await vite.ssrLoadModule('/src/data/templates.ts')
  const { buildRoboSim, buildLiveSim, newState, sampleSim } = await load('model.ts')
  const { cameraFor, wallChunks, wallShape, chunkHeight, WALL, demoTrail, demoRuns, deviceTrail, previewPlan, devicePosition } = await load('studioGeometry.ts')
  const { scanChunks, labelAnchors } = await load('studioScan.ts')
  const { toLiveInput } = await load('homerun.ts')
  const { StudioMap } = await load('StudioMap.tsx')
  const { LiveStudio } = await load('RobotStudio.tsx')
  const { computeRoboSim } = await load('compute.ts')
  const floor = { ...TEMPLATES.find(t => t.id === 'house-bungalow').build().floors[0], id: 'bungalow-142-eg' }
  const kitchen = floor.rooms.find(r => r.name === 'Küche')
  const selected = [kitchen.id]
  assert.throws(() => previewPlan(floor.rooms, ['absent'], 'sweep'), /neu wählen/)
  assert.throws(() => previewPlan(floor.rooms, [...selected, ...selected], 'sweep'), /neu wählen/)
  await assert.rejects(computeRoboSim(floor, 'Demo', undefined, AbortSignal.abort()), /abort/i)

  const plan = previewPlan(floor.rooms, selected, 'sweep')
  const sim = buildRoboSim(floor, 'Test', plan)
  assert.deepEqual(sim.rooms.filter(r => r.order > 0).map(r => r.id), selected)
  assert.ok(sim.units.length && sim.units.every(u => u.vac && u.water === 'closed'))
  assert.ok(sim.pathLen > 1)
  const end = sampleSim(sim, sim.T.returnEnd, newState())
  assert.ok(end.area > 0 && end.area <= sim.totalArea)
  assert.ok(Math.hypot(end.x-sim.dock.robot.x, end.y-sim.dock.robot.y) < 1)
  const chunks = wallChunks(sim.walls, sim.rooms)
  assert.ok(chunks.some(c => c.roomA && c.roomB) && chunks.some(c => c.roomA !== c.roomB), 'inner and outer walls recognised')
  const runs = demoRuns(sim)
  assert.ok(runs.some(r => r.clean) && runs.some(r => !r.clean), 'lanes and transit separated')
  assert.ok(runs.every((r, i) => r.s1 >= r.s0 && (!i || r.s0 >= runs[i-1].s0) && r.d.startsWith('M') && !r.d.includes('NaN')))
  const path = demoTrail(sim)
  assert.ok(path.startsWith('M') && !path.includes('NaN'))
  assert.ok(path.split('L').length < sim.n)
  for (const turn of [0,1,2,3]) {
    for (const flat of [false,true]) {
      const cam = cameraFor(sim.grid, turn, flat)
      const shapes = chunks.map(c => wallShape(c, cam))
      assert.ok(shapes.length && shapes.every(w => w.top && !/NaN/.test(w.top + w.frame + w.faces.map(f => f.d).join(''))))
      assert.ok(shapes.some(w => w.win) && shapes.some(w => !w.win))
      assert.equal(shapes.some(w => w.faces.length), !flat)
      // Cut-away: a wall never hides a room behind it at full height.
      for (const c of chunks) {
        const h = chunkHeight(c, cam)
        assert.ok(h >= WALL.front * WALL.window - 1e-6 && h <= WALL.back + 1e-6)
      }
      for (const room of sim.rooms) {
        for (const corner of room.poly) {
          const p = cam.at(corner)
          assert.ok(Math.abs(p.x) < cam.width/2 && Math.abs(p.y) < cam.height/2)
        }
      }
    }
  }
  const html = renderToStaticMarkup(createElement(StudioMap, {
    sim, selection: selected, choose: () => {}, position: end, heading: end.h, metres: end.s, active: false,
  }))
  assert.ok(html.includes('Küche auf der Karte') && !/NaN|Infinity|<canvas/.test(html))
  console.log('Demo · kitchen only, sweep program, timeline, worker cancellation and all 8 camera views passed.')

  const map = {
    ok:true, map_source:'realtime', layout_revision:'rev', floor_id:'eg', map_id:2,
    width:120, height:90, resolution_cm:5, origin:[0,0], fetched_at:100, walls:[],
    rooms: [{ id: 8, name:'Flur', area_m2:20, rings:[[[0,0],[100,0],[100,80],[0,80]],[[40,40],[50,40],[50,50],[40,50]]] }],
    path: [[20,20],[24,20],[80,40],[82,40]], charger_px:null, robot_px:[82,40], route_info:{ live:true },
  }
  assert.equal(deviceTrail(map), 'M100,100L120,100M400,200L410,200')
  assert.deepEqual(devicePosition(map, false, 110000), { x:410, y:200 })
  assert.equal(devicePosition(map, false, 145000), null)
  assert.equal(devicePosition(map, true, 110000), null)
  assert.equal(devicePosition({ ...map, route_info:{live:false} }, false, 110000), null)
  assert.notEqual(toLiveInput(map).key, toLiveInput({ ...map, charger_px:[10,30] }).key, 'refresh dock without a layout change')
  const live = buildLiveSim(toLiveInput(map))
  const scan = { resolution_cm:5, walls: [
    ...Array.from({ length:20 }, (_,y) => [7,y]), [8,6], [9,6], [7,24], [7,25], [7,25],
  ] }
  const returns = scanChunks(scan, live.rooms)
  assert.deepEqual(returns, scanChunks({ ...scan, walls: [...scan.walls].reverse() }, live.rooms))
  assert.equal(returns.reduce((sum,c) => sum + Math.hypot(c.a.x-c.b.x,c.a.y-c.b.y), 0), 24*5)
  assert.equal(returns.filter(c => !c.low).length, 2, 'vertical wall not split at isolated hits')
  assert.ok(returns.filter(c => c.low).every(c => chunkHeight(c, cameraFor(live.grid,0,false)) < WALL.front))
  assert.ok(returns.every(c => c.a.y >= 120 || c.b.y <= 100), 'scan gaps retained')
  assert.ok(labelAnchors(live)[0].every(p => p.x < 200 || p.x >= 250 || p.y < 200 || p.y >= 250), 'anchors avoid room holes')
  const props = { sim: live, map, now:110000, cached:false, caps:{profile:'cloud',features:['room_target']},
    state:{state:'idle', battery:87, connected:true, source:'cloud', online:true}, robotUrl:'http://localhost:8787' }
  const view = p => renderToStaticMarkup(createElement(LiveStudio, { ...props, ...p }))
  assert.ok(view().includes('Raumauftrag prüfen'))
  assert.ok(view().includes('M200,200L250,200L250,250L200,250Z'))
  assert.ok(!view().includes('Ladestation'))
  for (const unavailable of [{ cached:true }, { state:null }, { caps:{profile:'sim'} }, { state:{ state:'cleaning' } }]) {
    assert.ok(!view(unavailable).includes('Raumauftrag prüfen'))
  }
  console.log('Bridge · synthetic laser map, gaps, no invented positions or docks, offline and read-only views passed.')
} finally {
  await vite.close()
}
