/** Run against local Vite. All origins are intercepted. The only network
 * requests are GETs for Vite assets on the supplied development server.
 * The account, status stream, ticket service and Mac live in this browser. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const dev = new URL(process.argv[2] || 'http://127.0.0.1:5216')
assert.equal(dev.protocol, 'http:')
assert.equal(dev.hostname, '127.0.0.1')
assert.ok(!['8787','42920'].includes(dev.port) && !dev.username && !dev.password)
const site = 'https://omegaatelier.de'
const out = process.argv[3]
const browser = await chromium.launch({ channel:'chrome', headless:true })
const page = await browser.newPage({ serviceWorkers:'block', viewport:{width:1280, height:800}, reducedMotion:'reduce' })
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => { if (m.type() === 'error' || /GL_INVALID|GL ERROR|INVALID_OPERATION/.test(m.text())) errors.push(m.text()) })
const shot = async name => { if (out) await page.screenshot({path:join(out,'access-'+name+'.jpg')}) }

try {
  await page.context().routeWebSocket('**/*', () => {}) // no external HMR
  await page.context().route('**/*', async route => {
    const req = route.request(), url = new URL(req.url())
    if (url.origin !== site || req.method() !== 'GET' || /^\/(?:api|__local)\//.test(url.pathname)) {
      errors.push('Unexpected request outside the local Vite assets')
      return route.abort()
    }
    const asset = dev.origin + url.pathname + url.search
    const response = await page.request.get(asset, { maxRedirects:0 })
    return route.fulfill({ response })
  })
  await page.addInitScript(() => {
    const real = window.fetch
    const fake = window.mock = { events:[], mode:'accepted', state:'idle', online:true }
    const state = () => ({ source:'cloud', state:fake.state, connected:true, online:fake.online, battery:94, last_update:Date.now()/1000 })
    const map = {
      ok:true, width:112, height:88, origin:[0,0], resolution_cm:5, charger_px:[10,74], walls:[],
      map_source:'stored', room_reference:'last_cleaning', layout_revision:'rev', floor_id:'eg', map_id:77,
      rooms:[{ id:0, name:'Arbeitszimmer', area_m2:20, rings:[[[0,0],[100,0],[100,80],[0,80]]] }],
    }
    window.fetch = async (input, init = {}) => {
      const url = new URL(input, location.origin)
      const json = (body,status=200) => Response.json(body,{status})
      if (url.origin === 'https://omegaatelier.de' && !url.pathname.startsWith('/api/')) return real(input,init)
      const method = init.method || 'GET'
      const path = url.pathname
      if (url.origin === 'http://localhost:8787' && method === 'GET') {
        if (sessionStorage.getItem('mock-bridge-down')) throw new TypeError('bridge offline')
        if (path === '/api/state') return json(state())
        if (path === '/api/capabilities') return json({
          profile:'cloud', name:'Staubi', fallback:'lan_unreachable',
          features:['start','pause','stop','home','locate','map','map_request','room_target'],
        })
        if (path === '/api/events') return new Response(new ReadableStream({ start(c) {
          fake.emit = (value,online=true) => {
            fake.state=value; fake.online=online
            c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(state())+'\n\n'))
          }
        } }))
        if (path === '/api/map/vector') return json(map)
      }
      const id = url.searchParams.get('id')
      if (method === 'POST' && url.searchParams.get('action') === 'bridge-command') {
        if (url.origin === location.origin && path === '/api/local-access' && init.headers.Authorization === 'Bearer browser-test') {
          fake.events.push(['grant',id])
          if (fake.mode === 'denied') return json({},403)
          if (fake.mode === 'unconfigured') return json({},503)
          if (fake.mode === 'pending') await new Promise(resolve => { fake.release = resolve })
          return json({ticket:'test-grant'})
        }
        if (url.origin === 'http://127.0.0.1:42920' && path === '/api/private-switchbot' &&
          init.headers.Authorization === 'Mac test-grant' && init.credentials === 'omit' && init.redirect === 'error') {
          fake.events.push(['relay',id,JSON.parse(init.body)])
          if (fake.mode === 'unreachable') throw new TypeError('network')
          if (fake.mode === 'expired') return json({},403)
          if (fake.mode === 'bridge') return json({},502)
          if (fake.mode === 'invalid') return json({ok:false})
          return json({ok:true})
        }
      }
      fake.events.push(['unexpected',method,path])
      throw Error('Unexpected mocked API request')
    }
  })
  await page.goto(site + '/saugroboter?live&plan=bungalow')
  const button = name => page.getByRole('button',{name,exact:true})
  const events = () => page.evaluate(() => window.mock.events)
  const account = owner => page.evaluate(async owner => {
    const { useAuthStore } = await import('/src/store/useAuthStore.ts')
    const user = { id:owner ? 'test-owner' : 'test-visitor' }
    useAuthStore.setState({ ownerId:owner ? user.id : null, session:{ user, access_token:'browser-test' }, user })
  },owner)
  const mode = value => page.evaluate(value => { window.mock.mode=value },value)
  const status = (state,online=true) => page.evaluate(([state,online]) => window.mock.emit(state,online),[state,online])
  const send = async name => {
    await button(name).click()
    await button('Am Gerät ausführen').click()
  }
  await page.getByText('Cloud · unterwegs').waitFor()
  await page.locator('.rs-stage').waitFor()
  await account(false)
  await page.getByText(/Nur das bestätigte Eigentümerkonto/).waitFor()
  for (const name of ['Start','Pause','Finden','Zur Station','Arbeitszimmer']) assert.ok(await button(name).isDisabled())
  await shot('guest')
  assert.deepEqual(await events(), [])
  await account(true)
  await button('Arbeitszimmer auf der Karte').waitFor()
  await shot('owner')
  await button('Start').click()
  await page.keyboard.press('Escape')
  assert.deepEqual(await events(), [])
  for (const [variant, message] of [
    ['denied','Zugriffsticket abgelehnt'], ['unconfigured','kein Zugriffsticket'],
    ['expired','Zugriffsticket abgelehnt'], ['unreachable','Mac-Vorschau nicht erreichbar'],
    ['bridge','Keine Bestätigung von der Bridge'], ['invalid','nicht bestätigt'],
  ]) {
    const count = (await events()).length
    await mode(variant)
    await send('Finden')
    await page.getByRole('alert').filter({ hasText:message }).waitFor()
    assert.equal((await events()).length-count, ['denied','unconfigured'].includes(variant) ? 1 : 2)
    if (variant === 'unreachable') await shot('mac')
  }
  await mode('pending')
  await send('Start')
  await page.getByText('Sende Auftrag …').waitFor()
  assert.ok(await button('Finden').isDisabled())
  await page.waitForFunction(() => !!window.mock.release)
  await page.evaluate(() => window.mock.release())
  const accepted = () => page.getByText(/Die Bridge hat den Auftrag bestätigt/).waitFor()
  await accepted()
  await mode('accepted')
  for (const [state,name] of [['cleaning','Pause'],['paused','Zur Station'],['docked','Finden']]) {
    await status(state)
    await send(name)
    await accepted()
  }
  await page.setViewportSize({width:390,height:844})
  await button('Arbeitszimmer auf der Karte').click()
  assert.ok(await button('Start').isDisabled(), 'no whole-home start with a selection')
  await button('Raumauftrag prüfen').click()
  assert.ok(await button('Am Gerät ausführen').isDisabled())
  await page.getByRole('checkbox').check()
  await button('Am Gerät ausführen').click()
  await accepted()
  await shot('mobile')
  await status('idle',false)
  await page.getByText('Kein aktueller Status').waitFor()
  assert.ok(await button('Start').isDisabled())
  const log = await events()
  assert.equal(log.filter(e => e[0] === 'unexpected').length,0)
  assert.equal(log.filter(e => e[0] === 'grant').length,11)
  assert.deepEqual(log.filter(e => e[0] === 'relay').slice(-5), [
    ...['start','pause','home','locate'].map(action => ['relay','/api/command',{action}]),
    ['relay','/api/map/target-clean',{mode:'rooms',target:[0],passes:1,revision:'rev',confirm_floor:true}],
  ])
  await page.evaluate(() => sessionStorage.setItem('mock-bridge-down','1'))
  await page.reload()
  await page.getByText('Bridge nicht erreichbar',{exact:true}).waitFor()
  await account(true)
  await page.getByText(/Prüfe, ob die HomeRun-Bridge/).waitFor()
  for (const name of ['Start','Pause','Finden','Zur Station']) assert.ok(await button(name).isDisabled())
  await shot('offline')
  await page.evaluate(() => sessionStorage.removeItem('mock-bridge-down'))
  await page.getByRole('button',{name:/Neu verbinden|Neu laden/}).click()
  await button('Arbeitszimmer auf der Karte').waitFor()
  assert.deepEqual(await events(), [])
  assert.deepEqual(errors,[])
  console.log('Chrome · hosted owner/guest, no automatic writes, ticket, private preview, bridge, offline, busy and five mock commands passed.')
} catch (e) {
  await shot('failure')
  console.error(errors)
  throw e
} finally { await browser.close() }
