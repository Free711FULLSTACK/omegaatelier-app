/** Test the public funnel, guest workspace and robot simulation in a fresh
 * local-only browser. No plan, credentials, subscription or bridge required. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const origin = new URL(process.argv[2] || 'http://127.0.0.1:5173')
assert.ok(origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname) &&
  !origin.username && !origin.password && origin.port !== '4174')
const output = process.argv[3]
const browser = await chromium.launch({ channel: 'chrome', headless: true })
async function run(width, height, reducedMotion) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion, locale: 'de-DE', serviceWorkers:'block' })
  page.setDefaultTimeout(15000)
  const errors = []
  const downloads = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error' || /GL_INVALID|GL ERROR|INVALID_OPERATION/.test(m.text())) errors.push(m.text())
  })
  await page.context().route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin === origin.origin && url.pathname === '/__local/session') return route.fulfill({ json:{ enabled:false } })
    if (url.origin !== origin.origin || req.method() !== 'GET' || /^\/(?:api|__local)\//.test(url.pathname)) {
      errors.push('Unexpected request: ' + req.method() + ' ' + url.pathname)
      return route.abort()
    }
    downloads.push(url.pathname)
    return route.continue()
  })
  await page.context().routeWebSocket('**/*', socket => {
    if (new URL(socket.url()).origin === 'ws://' + origin.host) socket.connectToServer()
    else socket.close()
  })
  const shot = async name => {
    if (output) await page.screenshot({path:join(output,name+'-'+width+'.jpg'),quality:92})
  }
  const role = (role,name) => page.getByRole(role,{name,exact:true})
  const press = name => role('button',name).click()
  const checkWidth = async selector => {
    const overflow = await page.locator(selector).evaluateAll(nodes =>
      nodes.filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className))
    assert.deepEqual(overflow, [], 'horizontal overflow at ' + width + 'px')
  }
  try {
    await page.goto(origin.origin)
    await page.locator('.oa-cover h1').waitFor()
    await page.evaluate(async () => { await document.fonts.ready; await document.querySelector('.oa-cover-art img').decode() })
    await checkWidth('body,.oa-cover-copy,.oa-header-inner,.oa-entry,.lp-plans')
    assert.equal(await page.locator('.oa-entry a').count(),4)
    assert.equal(downloads.some(path => /\.(webm|mp4)$/.test(path)),false)
    const metrics = await page.evaluate(() => ({
      fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0),
      transferKiB: Math.round(performance.getEntriesByType('resource').reduce((n,r) => n+r.transferSize,0)/1024),
    }))
    await page.waitForFunction(() => document.getAnimations().every(animation =>
      !animation.effect?.target?.closest('.oa-cover') || animation.playState === 'finished'))
    await shot('landing')
    await press('Nächste Ansicht')
    await page.getByText('Entwurfsskizze',{exact:true}).waitFor()
    await press('Nächste Ansicht')
    const film = page.locator('.oa-cover video')
    await film.waitFor()
    if (reducedMotion === 'reduce') {
      assert.equal(await film.evaluate(el => el.paused),true)
      await press('Film abspielen')
    }
    await page.waitForFunction(() => document.querySelector('.oa-cover video')?.currentTime > 0)
    await press('Film pausieren')
    await press('Nächste Ansicht')
    await page.locator('.oa-cover-actions a[href="#unternehmen"]').click()
    await page.waitForFunction(() => {
      const section = document.getElementById('unternehmen').getBoundingClientRect()
      return section.top >= -1 && section.top < 150
    })
    await page.locator('#unternehmen a[href*="thema=unternehmen"]').waitFor()
    await page.locator('.oa-cover-actions a[href="/app"]').click()
    if (reducedMotion === 'no-preference') {
      await page.locator('.atelier-intro').waitFor()
      await page.waitForTimeout(760)
      await shot('intro')
    }
    await page.locator('.membership').waitFor()
    assert.equal(await page.locator('.atelier-intro').count(),0)
    await page.waitForTimeout(450)
    await checkWidth('.membership,.member-options,.member-content')
    assert.equal(await page.locator('.member-options button').count(),3)
    await shot('membership')
    for (const [label,id] of [['Wöchentlich','woche'],['Monatlich','monat'],['Jährlich','jahr']]) {
      const option = page.locator('.member-options button').filter({ hasText:label })
      await option.click()
      assert.equal(await option.getAttribute('aria-pressed'),'true')
      assert.equal(await page.locator('.member-cta').getAttribute('href'),'/kontakt?paket=pro&laufzeit='+id)
    }
    await press('Kostenlos weiterplanen')
    await page.locator('.membership').waitFor({state:'hidden'})
    await checkWidth('.at-account,.at-main,.at-mobile')
    await shot('workspace')
    await press('Pro & Credits')
    await page.keyboard.press('Escape')
    await page.reload()
    await role('heading','Mein Atelier').waitFor()
    assert.equal(await page.locator('.membership,.atelier-intro').count(),0)
    await press('Pro & Credits')
    await page.locator('.member-options button').last().click()
    await role('link','Jahresabo anfragen').click()
    await page.locator('#contact-message').waitFor()
    assert.match(await page.locator('#contact-message').inputValue(),/Jährlich/)
    await page.goto(origin.origin + '/saugroboter?plan=bungalow')
    await page.locator('.rs-studio .rs-tools').waitFor()
    await checkWidth('.rs-studio,.rs-layout,.rs-panel')
    await shot('robot')
    await press('2D')
    await role('group','Roboterkarte in Draufsicht').waitFor()
    await press('3D')
    await press('Karte drehen')
    await press('Karte vergrößern')
    await press('Karte einpassen')
    await press('Saugen')
    await press('Küche auf der Karte')
    await press('Simulation starten')
    await page.waitForFunction(() => Number(document.querySelector('#rs-time')?.value) >= 5)
    await press('Pause')
    await role('heading','Pausiert').waitFor()
    const paused = await page.locator('#rs-time').inputValue()
    await shot('robot-paused')
    assert.equal(await page.locator('#rs-time').inputValue(),paused)
    await press('Fortsetzen')
    await page.waitForFunction(t => Number(document.querySelector('#rs-time')?.value) > t,Number(paused))
    await press('Zurücksetzen')
    await role('button','Simulation starten').waitFor()
    assert.deepEqual(errors,[])
    console.log(`PASS ${width} × ${height} · landing FCP ${metrics.fcp} ms, initial resources ${metrics.transferKiB} KiB · onboarding, credits, enquiry, robot map and timeline`)
  } catch (error) {
    await shot('failure')
    console.error(errors)
    throw error
  } finally { await page.close() }
}
try {
  await run(1440,900,'no-preference')
  await run(390,844,'reduce')
  await run(320,680,'reduce')
} finally { await browser.close() }
