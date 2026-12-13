/**
 * Start Vite, then run: node scripts/verify-robot-browser.mjs http://127.0.0.1:5173 [screenshot-directory]
 * Chrome uses a fresh context. Only the local app origin can reach the network.
 */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const app = new URL(process.argv[2] || 'http://127.0.0.1:5173')
assert.ok(app.protocol === 'http:' && ['localhost','127.0.0.1'].includes(app.hostname) && !app.username && !app.password)
const bridge = 'http://127.0.0.1:49377'
assert.notEqual(app.origin, bridge)
const cors = { 'Access-Control-Allow-Origin': app.origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' }
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width:1280, height:800 } })
  page.setDefaultTimeout(15000)
  const writes = [], errors = [], reads = []
  let changed = false
  let release
  const stream = new Promise(resolve => { release = resolve })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error' || /GL_INVALID|GL ERROR|INVALID_OPERATION/.test(m.text())) errors.push(m.text())
  })
  const line = (n, fn) => Array.from({length:n}, (_,i) => fn(i))
  const map = {
    ok:true, width:200, height:100, resolution_cm:5, origin:[0,0], map_id:77, floor_id:'eg', floor:'Erdgeschoss',
    layout_revision:'rev-42', map_source:'stored', room_reference:'last_cleaning', charger_px:[10,68],
    rooms:[
      { id:8, name:'Flur', area_m2:12, rings:[[[0,0],[60,0],[60,80],[0,80]]] },
      { id:41, name:'Küche', area_m2:22, rings:[[[60,0],[170,0],[170,80],[60,80]]] },
    ],
    walls:[...line(170,i=>[i,0]),...line(170,i=>[i,80]),...line(79,i=>[0,i+1]),...line(79,i=>[170,i+1]),...line(58,i=>[60,i+1])],
    path:[[20,30],[25,30],[31,30],[35,30],[35,35],[30,35],[25,35],[20,35]], route_info:{ live:false, points:8 },
  }
  await page.context().route('**/*', async route => {
    const req = route.request(), url = new URL(req.url())
    if (url.origin === app.origin && url.pathname === '/__local/session') return route.fulfill({ json:{ enabled:false } })
    if (url.origin === app.origin && req.method() === 'GET' && !/^\/(?:api|__local)\//.test(url.pathname)) return route.continue()
    if (url.origin !== bridge) { errors.push('Unexpected request outside the app or mock'); return route.abort() }
    if (req.method() === 'OPTIONS') return route.fulfill({ status:204, headers:cors })
    const reply = json => route.fulfill({ json, headers:cors })
    if (req.method() !== 'GET') {
      writes.push({ path:url.pathname, method:req.method(), body:req.postDataJSON() })
      return reply({ ok:true })
    }
    reads.push(url.pathname + url.search)
    switch (url.pathname) {
      case '/api/state':
        return reply({ source:'cloud', state:'docked', connected:true, online:true, battery:91, last_update:Date.now()/1000 })
      case '/api/capabilities':
        return reply({ profile:'cloud', model:'XU7100', features:['map','room_target'] })
      case '/api/map/vector':
        return reply({ ...map, fetched_at:Date.now()/1000, layout_revision:changed ? 'changed' : map.layout_revision })
      case '/api/events':
        // Hold the stream open. This test drives a stable initial device state via /api/state.
        await stream
        return route.abort()
      default:
        errors.push('Unknown bridge read: ' + url.pathname)
        return reply({ ok:false })
    }
  })
  await page.context().routeWebSocket('**/*', socket => {
    if (new URL(socket.url()).origin === 'ws://' + app.host) socket.connectToServer()
    else socket.close()
  })
  const screenshot = async name => {
    if (process.argv[3]) await page.screenshot({path:join(process.argv[3], 'robot-' + name + '.jpg'), quality:92, animations:'disabled'})
  }
  const button = name => page.getByRole('button', { name, exact:true })
  const dialog = page.getByRole('dialog', { name:'Philips-Auftrag bestätigen' })
  const confirm = button('Am Gerät ausführen')
  const review = button('Raumauftrag prüfen')
  await page.goto(app.origin + '/saugroboter?plan=bungalow')
  await button('Philips verbinden').click()
  const setup = page.getByRole('dialog', { name:'Roboter verbinden' })
  await setup.getByPlaceholder('http://localhost:8787').fill('ftp://invalid.local')
  await setup.getByRole('button', { name:'Verbinden', exact:true }).click()
  await setup.getByRole('alert').waitFor()
  await setup.getByPlaceholder('http://localhost:8787').fill(bridge)
  await screenshot('setup')
  assert.deepEqual(reads, [])
  await setup.getByRole('button', { name:'Verbinden', exact:true }).click()
  await review.waitFor()
  assert.equal(await review.isDisabled(), true)
  assert.ok(await page.getByText('Erdgeschoss').isVisible())
  await button('Flur auf der Karte').focus()
  await page.keyboard.press('Enter')
  await button('Küche auf der Karte').click()
  await screenshot('device')
  await review.click()
  assert.ok((await dialog.innerText()).includes('Flur, Küche'))
  assert.equal(await confirm.isDisabled(), true)
  await dialog.getByRole('checkbox').check()
  await screenshot('review')
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  await review.click()
  assert.equal(await confirm.isDisabled(), true)
  assert.deepEqual(writes, [])
  await dialog.getByRole('checkbox').check()
  changed = true
  await confirm.click()
  await page.getByText(/Karte oder Raumnamen haben sich geändert/).waitFor()
  assert.deepEqual(writes, [])
  changed = false
  await button('Karte aktualisieren').click()
  assert.ok(await review.isDisabled())
  await button('Flur auf der Karte').click()
  await button('Küche auf der Karte').click()
  await review.click()
  await dialog.getByRole('checkbox').check()
  await confirm.click()
  await page.getByText(/Die Bridge hat den Auftrag bestätigt/).waitFor()
  await page.setViewportSize({width:390,height:844})
  await screenshot('device-mobile')
  assert.ok(await page.locator('.rs-layout').evaluate(el => el.scrollWidth <= el.clientWidth))
  await button('Zur Simulation').click()
  await button('Simulation starten').waitFor()
  await screenshot('demo-mobile')
  assert.deepEqual(writes, [{
    path:'/api/map/target-clean', method:'POST',
    body:{ mode:'rooms', target:[8,41], passes:1, revision:'rev-42', confirm_floor:true },
  }])
  assert.equal(reads.filter(r => r === '/api/map/vector?force=1').length, 2, 'one fresh check per confirmed room order')
  assert.deepEqual(errors, [])
  console.log('Chrome · setup, synthetic scan, keyboard selection, cancellation, floor confirmation, stale revision, one mocked room order passed.')
  release()
} finally {
  await browser.close()
}
