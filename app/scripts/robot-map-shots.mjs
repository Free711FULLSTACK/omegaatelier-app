/**
 * Screenshots of every robot map state for visual review, plus a frame-time sample while the demo runs.
 * Start Vite, then: node scripts/robot-map-shots.mjs http://127.0.0.1:5216 /tmp/robo-shots/after
 * Optionally replay a local saved GET via ROBOT_MAP_FILE (never fetched over the network). The mocked bridge is never a real device and every write is answered locally.
 */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const app = new URL(process.argv[2] || 'http://127.0.0.1:5173')
const out = process.argv[3] || '/tmp/robo-shots'
assert.ok(!['8787','42920','49377'].includes(app.port) && !app.username && !app.password)
assert.ok(app.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(app.hostname))
mkdirSync(out, { recursive: true })
const bridge = 'http://127.0.0.1:49377'
const cors = { 'Access-Control-Allow-Origin': app.origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' }

const line = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
/** Three rooms in robot pixels (5 cm), a no-go zone, a mop-free zone, one virtual wall and a lane pattern. */
function liveMap(variant) {
  const lanes = []
  for (let y = 12; y < 70; y += 6) { lanes.push([12, y], [52, y]); lanes.push([52, y + 3], [12, y + 3]) }
  const kitchen = []
  for (let x = 70; x < 160; x += 6) { kitchen.push([x, 10], [x, 70]); kitchen.push([x + 3, 70], [x + 3, 10]) }
  const dense = pts => pts.flatMap((p, i) => {
    const q = pts[i + 1]
    if (!q) return [p]
    const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 4))
    return line(n, k => [p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n])
  })
  const path = dense([...lanes, ...kitchen.slice(0, variant === 'cleaning' ? 16 : kitchen.length)])
  return {
    ok: true, width: 200, height: 130, resolution_cm: 5, origin: [0, 0], map_id: 77, floor_id: 'eg', floor: 'Erdgeschoss',
    layout_revision: 'rev-42', map_source: variant === 'cleaning' ? 'realtime' : 'stored', room_reference: 'last_cleaning',
    charger_px: [4, 74],
    robot_px: variant === 'cleaning' ? path[path.length - 1] : null,
    rooms: [
      { id: 8, name: 'Flur', area_m2: 12, rings: [[[0, 0], [60, 0], [60, 80], [0, 80]]] },
      { id: 41, name: 'Küche', area_m2: 22, rings: [[[60, 0], [170, 0], [170, 80], [60, 80]]] },
      { id: 12, name: 'Schlafzimmer', area_m2: 16, rings: [[[0, 80], [110, 80], [110, 125], [0, 125]]] },
    ],
    walls: [...line(170, i => [i, 0]), ...line(170, i => [i, 80]), ...line(110, i => [i, 125]), ...line(79, i => [0, i + 1]),
      ...line(45, i => [0, i + 81]), ...line(45, i => [110, i + 81]), ...line(79, i => [170, i + 1]), ...line(58, i => [60, i + 1])],
    no_go_zones: [{ mode: 1, px: [[130, 50], [160, 50], [160, 72], [130, 72]] }, { mode: 2, px: [[20, 95], [55, 95], [55, 118], [20, 118]] }],
    virtual_walls: [{ px: [70, 100, 104, 100] }],
    path, route_info: { live: variant === 'cleaning', points: path.length },
    fetched_at: Date.now() / 1000,
  }
}

const snapshot = process.env.ROBOT_MAP_FILE ? JSON.parse(readFileSync(process.env.ROBOT_MAP_FILE, 'utf8')) : null
const errors = []
let browser
async function open(viewport, variant) {
  const page = await browser.newPage({ serviceWorkers: 'block', viewport, hasTouch: viewport.width < 500, deviceScaleFactor: 2 })
  page.setDefaultTimeout(20000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' || /GL_INVALID|GL ERROR|INVALID_OPERATION/.test(m.text())) errors.push(m.text()) })
  await page.context().route('**/*', async route => {
    const req = route.request(), url = new URL(req.url())
    if (url.origin === app.origin && url.pathname === '/__local/session') return route.fulfill({ json: { enabled: false } })
    if (url.origin === app.origin && req.method() === 'GET' && !/^\/(?:api|__local)\//.test(url.pathname)) return route.continue()
    if (url.origin !== bridge) { errors.push('Unexpected request outside the app or mock'); return route.abort() }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const reply = json => route.fulfill({ json, headers: cors })
    if (req.method() !== 'GET') return reply({ ok: true })
    switch (url.pathname) {
      case '/api/state': return reply({ source: 'cloud', state: variant === 'cleaning' ? 'cleaning' : 'docked', connected: true, online: true, battery: 74, clean_area: 18, clean_time: 21, last_update: Date.now() / 1000 })
      case '/api/capabilities': return reply({ profile: 'cloud', model: 'XU7100', fallback: variant === 'snapshot' ? 'lan_unreachable' : null, features: ['start', 'locate', 'map', 'room_target', 'pause', 'stop', 'home'] })
      case '/api/map/vector':
        if (variant === 'snapshot') return reply(snapshot)
        return variant === 'empty' ? reply({ ok: false, error: 'Noch keine Karte gespeichert.', width: 0, height: 0, resolution_cm: 5, origin: [0, 0], rooms: [], walls: [], charger_px: null })
        : reply(liveMap(variant))
      case '/api/events': return new Promise(() => {})
      default: return reply({ ok: false })
    }
  })
  await page.context().routeWebSocket('**/*', socket => {
    if (new URL(socket.url()).origin === 'ws://' + app.host) socket.connectToServer()
    else socket.close()
  })
  return page
}
const shot = (page, name) => page.screenshot({ path: join(out, name + '.jpg'), quality: 88 })
const settle = page => page.waitForTimeout(700)

/** Chrome on this Mac is sometimes terminated from outside (updater). Each scenario gets a fresh browser and one retry. */
async function scenario(label, run) {
  if (process.env.ONLY && !label.startsWith(process.env.ONLY)) return
  for (let attempt = 1; ; attempt++) {
    browser = await chromium.launch({ channel: 'chrome', headless: true })
    try { await run(); return }
    catch (e) {
      if (attempt >= 3 || browser.isConnected()) throw e
      console.log(label + ': browser closed from outside, retrying')
    } finally { await browser.close().catch(() => {}) }
  }
}

async function zoomTest(page, mobile) {
  const stage = page.locator('.rs-stage')
  const read = () => stage.locator('svg.rs-layer').first().evaluate(s => s.getAttribute('viewBox').split(' ').map(Number))
  const initial = await read()
  if (mobile) {
    const client = await page.context().newCDPSession(page)
    const { x, y, width, height } = await stage.boundingBox()
    const finger = (id, offset) => ({ id, x: x + width*.5 + offset, y: y + height*.5 })
    const touch = (type, ...touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints })
    await touch('touchStart', finger(1,-40), finger(2,40))
    for (const n of [50,65,80]) await touch('touchMove', finger(1,-n), finger(2,n))
    await touch('touchEnd')
    await page.waitForFunction(w => document.querySelector('.rs-layer').viewBox.baseVal.width < w*.6, initial[2])
    assert.equal(await page.locator('.rs-room[aria-pressed=true]').count(), 0, 'pinch must not select')
    await shot(page, 'demo-pinch')
    await page.emulateMedia({ reducedMotion: 'reduce' })
  } else {
    await page.getByRole('button', { name: 'Karte vergrößern' }).click()
    await page.waitForFunction(w => document.querySelector('.rs-layer').viewBox.baseVal.width < w, initial[2])
    assert.ok((await read())[2] > initial[2]/1.5, 'zoom interpolates')
    await settle(page)
  }
  await stage.focus()
  const before = await read()
  await page.keyboard.press('ArrowRight')
  assert.ok((await read())[0] > before[0])
  await page.keyboard.press('0')
  if (!mobile) await settle(page)
  assert.deepEqual(await read(), initial, 'fit restores all bounds')
}
  // Demo
  for (const [name, viewport] of [['demo', { width: 1440, height: 900 }], ['demo-mobile', { width: 390, height: 844 }]]) await scenario(name, async () => {
    const page = await open(viewport)
    await page.goto(app.origin + '/saugroboter?plan=bungalow')
    await page.getByRole('button', { name: 'Simulation starten' }).waitFor()
    await settle(page)
    await shot(page, name + '-idle')
    await zoomTest(page, viewport.width < 500)
    await page.getByRole('button', { name: 'Küche auf der Karte' }).click()
    await page.getByRole('button', { name: 'Bad auf der Karte' }).click()
    await settle(page)
    await shot(page, name + '-selected')
    if (name === 'demo') {
      await page.getByRole('button', { name: '2D', exact: true }).click()
      await page.waitForTimeout(330)
      await shot(page, name + '-morph')
      await settle(page)
      await shot(page, name + '-flat')
      await page.getByRole('button', { name: '3D', exact: true }).click()
      await page.getByRole('button', { name: 'Karte vergrößern' }).click()
      await page.getByRole('button', { name: 'Karte vergrößern' }).click()
      await settle(page)
      await shot(page, name + '-zoom')
      await page.getByRole('button', { name: 'Karte einpassen' }).click()
    }
    await page.getByRole('button', { name: 'Auswahl löschen' }).click()
    await page.getByRole('button', { name: 'Simulation starten' }).click()
    await page.getByRole('button', { name: 'Pause' }).waitFor()
    // Frame pacing while the robot drives
    const frames = await page.evaluate(() => new Promise(resolve => {
      const t = []
      const tick = now => { t.push(now); if (t.length < 120) requestAnimationFrame(tick); else resolve(t) }
      requestAnimationFrame(tick)
    }))
    const gaps = frames.slice(1).map((v, i) => v - frames[i]).sort((a, b) => a - b)
    console.log(name, 'frame ms median', gaps[gaps.length >> 1].toFixed(1), 'p95', gaps[Math.floor(gaps.length * .95)].toFixed(1))
    await page.getByRole('button', { name: 'Pause' }).click()
    const slider = page.locator('#rs-time')
    await slider.evaluate(el => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      set.call(el, String(Number(el.max) * .45)); el.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle(page)
    await shot(page, name + '-running')
  })
  // Live, mocked bridge
  for (const [variant, viewport] of [['stored', { width: 1440, height: 900 }], ['cleaning', { width: 1440, height: 900 }], ['cleaning', { width: 390, height: 844 }], ['empty', { width: 1440, height: 900 }]]) await scenario('live-' + variant, async () => {
    const page = await open(viewport, variant)
    await page.goto(app.origin + '/saugroboter?plan=bungalow')
    await page.getByRole('button', { name: 'Philips verbinden', exact: true }).click()
    const setup = page.getByRole('dialog', { name: 'Roboter verbinden' })
    await setup.getByPlaceholder('http://localhost:8787').fill(bridge)
    await setup.getByRole('button', { name: 'Verbinden', exact: true }).click()
    await page.waitForTimeout(2500)
    if (variant === 'stored') {
      await page.getByRole('button', { name: 'Küche auf der Karte' }).click()
      await settle(page)
    }
    await shot(page, `live-${variant}${viewport.width < 500 ? '-mobile' : ''}`)
  })
if (snapshot) for (const width of [1440, 390, 320]) await scenario('snapshot', async () => {
  const page = await open({ width, height: width === 320 ? 680 : width === 390 ? 844 : 900 }, 'snapshot')
  await page.goto(app.origin + '/saugroboter?plan=bungalow')
  await page.getByRole('button', { name: 'Philips verbinden', exact: true }).click()
  const setup = page.getByRole('dialog', { name: 'Roboter verbinden' })
  await setup.getByPlaceholder('http://localhost:8787').fill(bridge)
  await setup.getByRole('button', { name: 'Verbinden', exact: true }).click()
  await page.locator('.rs-stage').waitFor()
  const names = await page.locator('.rs-rooms button span').allTextContents()
  assert.deepEqual(names, snapshot.rooms.filter(r => r.area_m2 >= .4).map((r, i) =>
    r.name.trim().replace(/^room\s*(\d+)$/i, 'Raum $1') || 'Raum ' + (i + 1)))
  assert.equal(await page.locator('.rs-stage title').filter({ hasText: /^Ladestation$/ }).count(), snapshot.charger_px ? 1 : 0)
  assert.ok(await page.locator('.rs-legend').getByText('Letzte Fahrt').isVisible() || snapshot.route_info?.live || !snapshot.path?.length)
  await settle(page)
  const tags = await page.locator('.rs-tag').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().toJSON()))
  assert.equal(tags.length, names.length, 'all room labels shown')
  for (const [i,a] of tags.entries()) for (const b of tags.slice(i+1)) {
    assert.ok(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom, 'room labels do not overlap')
  }
  if (snapshot.charger_px) {
    const offset = await page.locator('.rs-stage').evaluate(el => {
      const pin = el.querySelector('.rs-station-pin path')
      const tip = pin.getPointAtLength(pin.getTotalLength()).matrixTransform(pin.getScreenCTM())
      const robot = el.querySelector('.rs-robot circle').getBoundingClientRect()
      return Math.hypot(tip.x - robot.x - robot.width/2, tip.y - robot.y - robot.height/2)
    })
    assert.ok(offset < 1, 'station marker points to the measured docked position')
  }
  await shot(page, 'snapshot-' + width)
  // Use real touch coordinates rather than the SVG button's accessibility name.
  // Especially on narrow screens a label may extend beyond its room polygon.
  if (await page.getByRole('button', { name:'Raumauftrag prüfen' }).count()) {
    for (const i of tags.keys()) {
      const label = page.locator('.rs-tag').nth(i)
      const tag = await label.boundingBox()
      const x = tag.x + tag.width/2, y = tag.y + tag.height/2
      const id = await label.getAttribute('data-room')
      if (width < 500) await page.touchscreen.tap(x,y)
      else await page.mouse.click(x,y)
      assert.equal(await page.locator('.rs-tag[data-chosen=true]').getAttribute('data-room'), id)
      assert.equal(await page.locator('.rs-rooms button[aria-pressed=true]').count(),1)
      if (i === 0) await shot(page, 'snapshot-selected-' + width)
      await page.getByRole('button', {name:'Auswahl löschen'}).click()
    }
  }
  await page.getByRole('button', { name: '2D', exact:true }).click()
  await page.waitForTimeout(820)
  await shot(page, 'snapshot-flat-' + width)
})
assert.deepEqual(errors, [])
console.log('Errors: none')
