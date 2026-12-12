// The demo, store and React rendering all run in one isolated process. No real
// browser data, external network requests or authentication are involved.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server.js'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const vite = await createServer({
  root, configFile: false, envFile: false, appType: 'custom',
  resolve: { alias: { '@': root + 'src' } }, esbuild: { jsx: 'automatic' },
  server: { middlewareMode: true, hmr: false },
})
let checks = 0
function check(name, run) {
  run()
  console.log('PASS', name)
  checks++
}

const storage = new Map()
const requests = []
const originalFetch = globalThis.fetch
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
}
globalThis.location = { hostname: 'localhost', origin: 'http://localhost:5173', search: '' }
globalThis.fetch = async url => {
  requests.push(url)
  throw new Error('Tests must not contact external devices')
}

try {
  const { buildOmegaPlan } = await vite.ssrLoadModule('/src/data/templates.ts')
  const { HOME_SCENES, previewHouse, lightsByRoom, locateDevices, simulationDevices } =
    await vite.ssrLoadModule('/src/atelier/smartHomeModel.ts')
  const { usePlanStore } = await vite.ssrLoadModule('/src/store/usePlanStore.ts')
  const { findCapability } = await vite.ssrLoadModule('/src/domain/index.ts')
  const { default: SmartHome } = await vite.ssrLoadModule('/src/atelier/SmartHome.tsx')
  const { FloorSimulation } = await vite.ssrLoadModule('/src/components/twin/DigitalTwinView.tsx')
  const render = element => renderToStaticMarkup(createElement(StaticRouter, { location: '/app/smart-home' }, element))
  const house = buildOmegaPlan()
  const pristine = structuredClone(house)
  const ground = house.floors.find(f => f.id === house.activeFloorId)
  const kitchen = ground.rooms.find(room => room.name === 'Küche')
  const lounge = ground.rooms.find(room => room.name === 'Wohnzimmer')
  const lightIn = (floor, mode, room) => lightsByRoom(floor, mode).find(group => group.room.id === room.id)
  const currentFloor = () => {
    const { doc } = usePlanStore.getState()
    return doc.floors.find(f => f.id === doc.activeFloorId)
  }

  check('The guest view exposes all four scenes and device entry points', () => {
    const html = render(createElement(SmartHome, { drafts: [house], open: assert.fail }))
    for (const text of ['Morgen', 'Film', 'Nacht', 'Abwesenheit', '/saugroboter', '/app/mein-zwilling', '/app/kurzbefehle', 'Simulation', house.title]) {
      assert.ok(html.includes(text), text)
    }
    assert.equal((html.match(/type="range"/g) ?? []).length, 4)
    assert.equal(storage.size, 0)
  })

  check('All four floors have addressable lighting with no duplicate devices', () => {
    assert.equal(house.floors.length, 4)
    for (const floor of house.floors) {
      const groups = lightsByRoom(floor, 'morning')
      const ids = groups.flatMap(group => group.fixtures.map(light => light.deviceId))
      assert.ok(ids.length > 0)
      assert.equal(new Set(ids).size, ids.length)
      assert.equal(ids.length, simulationDevices(floor, 'morning').filter(device => device.category === 'light').length)
    }
  })

  check('Explicit room bindings win, deleted rooms fall back to geometry and outside stays unassigned', () => {
    const fixture = ground.devices.find(device => device.note === 'Unterschrank-LED')
    const devices = [
      { ...fixture, roomId: lounge.id },
      { ...fixture, roomId: 'missing' },
      { ...fixture, position: { x: -40, y: -40 } },
    ]
    assert.deepEqual(locateDevices({ ...ground, devices }).map(d => d.roomId), [lounge.id, kitchen.id, undefined])
  })

  assert.deepEqual(HOME_SCENES, ['morning', 'film', 'night', 'away'])
  const expected = {
    morning: { brightness: 60, locked: false },
    film: { brightness: 15, locked: true },
    night: { brightness: 0, locked: true },
    away: { brightness: 0, locked: true },
  }
  for (const mode of HOME_SCENES) {
    check(mode + ' preserves its settings through the editor and twin', () => {
      const preview = previewHouse(house, mode, ground.id, new Map())
      const store = usePlanStore.getState()
      store.loadDocument(preview)
      assert.equal(usePlanStore.getState().doc.activeModeKey, mode)
      assert.equal(lightIn(currentFloor(), mode, lounge).brightness, expected[mode].brightness)
      assert.ok(render(createElement(FloorSimulation, { floor: currentFloor(), mode })).includes('Stehlampe'))
      store.setActiveMode(mode)
      const result = store.applyMode(mode)
      assert.ok(result.applied > 0)
      const devices = simulationDevices(currentFloor(), mode)
      const lamp = devices.find(item => item.name === 'Stehlampe')
      const lock = devices.find(item => item.name === 'Haustür')
      assert.equal(lamp.roomId, lounge.id)
      assert.equal(findCapability(lamp.capabilities, 'Brightness').percent, expected[mode].brightness)
      assert.equal(findCapability(lamp.capabilities, 'OnOff').on, expected[mode].brightness > 0)
      assert.equal(findCapability(lock.capabilities, 'Lock').locked, expected[mode].locked)
    })
  }

  check('Individual night lights survive the preview and the handoff', () => {
    const preview = previewHouse(house, 'night', ground.id, new Map())
    assert.equal(lightIn(preview.floors.find(f => f.id === ground.id), 'night', kitchen).brightness, 10)
    usePlanStore.getState().loadDocument(preview)
    const lamp = simulationDevices(currentFloor(), 'night').find(device => device.name === 'Unterschrank-LED')
    assert.equal(findCapability(lamp.capabilities, 'Brightness').percent, 10)
  })

  check('Dimming targets only one room and survives a floor switch', () => {
    const upper = house.floors.find(f => f.index === 1)
    const preview = previewHouse(house, 'morning', upper.id, new Map([[lounge.id, 38]]))
    const store = usePlanStore.getState()
    store.loadDocument(preview)
    assert.equal(currentFloor().id, upper.id)
    store.setActiveFloor(ground.id)
    assert.equal(lightIn(currentFloor(), 'morning', lounge).brightness, 38)
    assert.equal(lightIn(currentFloor(), 'morning', kitchen).brightness, 60)
    assert.equal(lightIn(currentFloor(), 'film', lounge).brightness, 15)
    assert.deepEqual(house, pristine)
  })

  check('Invalid levels cannot inject an invalid percentage', () => {
    for (const [level, expectedValue] of [[255, 100], [-50, 0], [NaN, 60]]) {
      const preview = previewHouse(house, 'morning', ground.id, new Map([[kitchen.id, level]]))
      assert.equal(lightIn(preview.floors.find(f => f.id === ground.id), 'morning', kitchen).brightness, expectedValue)
    }
  })

  check('No network traffic', () => assert.deepEqual(requests, []))
  console.log(checks + ' smart home checks passed.')
} finally {
  globalThis.fetch = originalFetch
  await vite.close()
}
