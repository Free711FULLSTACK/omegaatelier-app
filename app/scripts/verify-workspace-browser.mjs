/** Test the public funnel, guest workspace and robot simulation in a fresh
 * local-only browser. No plan, credentials, subscription or bridge required. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const origin = new URL(process.argv[2] || 'http://127.0.0.1:5173')
assert.ok(!['8787','42920'].includes(origin.port) && origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname) &&
  !origin.username && !origin.password && origin.port !== '4174')
const output = process.argv[3]
async function run(browser, width, height, reducedMotion) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500, reducedMotion, locale: 'de-DE', serviceWorkers:'block' })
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
  // Full navigations otherwise leave a chain of HMR sockets in Playwright.
  await page.context().routeWebSocket('**/*', () => {})
  const shot = async name => {
    if (!output) return
    if (['start','start-saved','workspace','recent','dark','create','houses','designs','editor'].includes(name)) {
      // Capture the settled interface, without waiting on infinite status indicators.
      await page.evaluate(() => Promise.allSettled(document.getAnimations().filter(a =>
        a.effect?.getComputedTiming().endTime < 3000 && a.playState === 'running').map(a => a.finished)))
    }
    await page.screenshot({path:join(output,name+'-'+width+'.jpg'),quality:92})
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
    await page.locator('.villa canvas, .villa-fallback').waitFor()
    await page.evaluate(async () => { await document.fonts.ready; await document.querySelector('.oa-cover-art img').decode() })
    await checkWidth('body,.rh,.villa,.oa-cover-copy,.oa-header-inner,.oa-entry,.lp-plans')
    assert.equal(await page.locator('.oa-entry a').count(),4)
    assert.equal(downloads.some(path => /\.(webm|mp4)$/.test(path)),false)
    const metrics = await page.evaluate(() => ({
      fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0),
      transferKiB: Math.round(performance.getEntriesByType('resource').reduce((n,r) => n+r.transferSize,0)/1024),
    }))
    await shot('landing')
    await page.locator('.oa-cover').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
    await page.waitForFunction(() => document.getAnimations().every(animation =>
      !animation.effect?.target?.closest('.oa-cover') || animation.playState === 'finished' ||
      animation.effect?.getTiming().iterations === Infinity))
    for (const link of ['Tageslicht testen','Fassaden vergleichen']) {
      const pin = role('link',link)
      const bounds = await pin.locator('span').boundingBox()
      assert.ok(bounds && bounds.x >= 0 && bounds.x+bounds.width <= width, 'visible label for '+link)
    }
    if (width > 980) {
      await role('button','Haus zeigen').focus()
      await page.keyboard.press('ArrowRight')
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Skizze zeigen')
      await page.keyboard.press('Home')
      assert.equal(await role('button','Haus zeigen').getAttribute('aria-pressed'),'true')
    } else {
      const client = await page.context().newCDPSession(page)
      const touch = (type,x) => client.send('Input.dispatchTouchEvent',{type,touchPoints:x ? [{x,y:height*.43}] : []})
      await touch('touchStart',width*.75)
      await touch('touchMove',width*.5)
      await touch('touchMove',width*.25)
      await touch('touchEnd')
      await page.getByText('Entwurfsskizze',{exact:true}).waitFor()
      await press('Vorherige Ansicht')
    }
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
    await page.locator('.at-home').waitFor()
    assert.equal(await page.locator('.membership,.atelier-intro').count(),0)
    await press('Pro & Credits')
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
    await role('group','Vorlage im Atelier').getByRole('button',{name:'Loft',exact:true}).click()
    await role('button','Loft in 3D').waitFor()
    await press('Draufsicht')
    await shot('proof')
    await checkWidth('.at-home,.at-quick')
    assert.equal(await page.locator('.at-quick a[href^="/saugroboter"]').getAttribute('href'),'/saugroboter')
    if (width < 768) {
      const dock = await page.locator('.at-mobile').boundingBox()
      const bubble = await page.locator('.omega-side-bubble__trigger').boundingBox()
      assert.ok(bubble.x > dock.x + dock.width && bubble.y >= dock.y && bubble.y+bubble.height <= dock.y+dock.height,
        'assistant beside the dock, clear of the controls above')
      assert.ok(await page.locator('.at-mobile a').evaluateAll(links => links.every(el =>
        el.clientWidth >= 40 && el.scrollWidth <= el.clientWidth + 1)), 'tab labels fit')
      await press('Omega Assistent öffnen')
      const panel = await page.locator('.omega-side-bubble__panel').boundingBox()
      assert.ok(panel.y >= 0 && panel.y + panel.height < dock.y)
      await page.keyboard.press('Escape')
      await role('button','Omega Assistent öffnen').waitFor()
    }
    const nav = page.locator(width < 768 ? '.at-mobile' : '.at-sidebar nav')
    const selected = async control => {
      assert.equal(await control.getAttribute('data-gliding') !== null, reducedMotion !== 'reduce')
      if (reducedMotion !== 'reduce') {
        assert.equal(await control.evaluate(el => getComputedStyle(el,'::before').animationName),'ui-select')
      }
    }
    const more = role('button','Mehr')
    await more.click()
    await press('Dunkel')
    await page.keyboard.press('Escape')
    await page.locator('.at-dialog').waitFor({state:'hidden'})
    assert.ok(await more.evaluate(el => el === document.activeElement))
    await shot('dark')
    await more.click()
    await press('Hell')
    await page.keyboard.press('Escape')
    await nav.getByRole('link',{name:'Meine Entwürfe'}).click()
    await role('heading','Meine Entwürfe').waitFor()
    await selected(nav.locator('[aria-current=page]'))
    await checkWidth('.at-main,.at-grid,.at-sectiontitle')
    await shot('designs')
    await nav.getByRole('link',{name:'Erstellen'}).click()
    await role('dialog','Erstellen').waitFor()
    await shot('create')
    await page.keyboard.press('Escape')
    await role('dialog','Erstellen').waitFor({state:'hidden'})
    await nav.getByRole('link',{name:'Startseite'}).click()
    await press('Haus')
    await selected(role('button','Haus'))
    const cards = page.locator('.at-templates strong')
    assert.deepEqual(await cards.allTextContents(),['Bungalow','Einfamilienhaus'])
    await shot('houses')
    await press('Wohnen')
    assert.deepEqual(await cards.allTextContents(),['Studio','2-Zimmer-Wohnung','Loft'])
    const studio = page.locator('.at-templates button').first()
    await studio.focus()
    await page.keyboard.press('Enter')
    await role('dialog','Studio').waitFor()
    const furnishing=role('checkbox','Möbel übernehmen')
    await furnishing.uncheck()
    assert.equal(await page.locator('.at-dialog .at-study-interior > g').count(),0)
    await furnishing.check()
    assert.ok(await page.locator('.at-dialog .at-study-interior > g').count()>0)
    await shot('template')
    await page.keyboard.press('Escape')
    await role('dialog','Studio').waitFor({state:'hidden'})
    assert.ok(await studio.evaluate(el=>el === document.activeElement))
    await role('link','Demo ansehen').click()
    await page.locator('.start-print svg').waitFor()
    await checkWidth('.omega-start,.omega-start header,.start-actions,.start-choices')
    await shot('start')
    for (const mode of ['Plan','Tag','Abend']) {
      const choice=role('group','Vorschau der Demo-Wohnung').getByRole('button',{name:mode,exact:true})
      await choice.press('Enter')
      assert.equal(await choice.getAttribute('aria-pressed'),'true')
      assert.equal(await page.locator('.start-print').getAttribute('data-mode'),mode)
    }
    await page.getByRole('link',{name:/Ganze Etage/}).click()
    await role('heading','Ganze Etage').waitFor()
    await checkWidth('.at-main,.floor-options,.at-templates')
    await shot('floor')
    await role('link','Maße eingeben').click()
    await page.getByLabel('Breite in Metern').waitFor()
    await page.goto(origin.origin + '/start')
    await page.getByRole('link',{name:/Ein Zimmer/}).press('Enter')
    await page.getByLabel('Raum suchen').waitFor()
    await shot('room-types')
    await page.goto(origin.origin + '/start')
    const watch = page.getByRole('button',{name:/Demo-Video/})
    if (await watch.count()) {
      await watch.click()
      const dialog = role('dialog','Omega Atelier Demo-Video')
      await dialog.waitFor()
      if (reducedMotion === 'reduce') assert.ok(await dialog.locator('video').evaluate(v => v.paused))
      await page.keyboard.press('Escape')
      await dialog.waitFor({state:'hidden'})
      assert.ok(await watch.evaluate(b => b === document.activeElement))
      await page.locator('.start-film-dialog video').waitFor({state:'detached'})
    }
    await press('Grundriss öffnen')
    await page.locator('.at-editor.view-2d').waitFor()
    await shot('editor')
    await page.waitForLoadState('networkidle')
    await page.goto(origin.origin + '/app')
    await role('button','Entwurf fortsetzen').waitFor()
    await page.locator('.at-home .at-study').waitFor()
    await checkWidth('.at-home,.at-quick')
    await shot('recent')
    await page.goto(origin.origin + '/start')
    await page.getByRole('button', {name:/Fortsetzen/}).waitFor()
    await shot('start-saved')
    await page.getByRole('button',{name:/Neuer Plan/}).click()
    await page.locator('.at-editor.view-2d').waitFor()
    assert.ok(await page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('omega.atelier.draft.') &&
      JSON.parse(localStorage[k]).floors[0].rooms.length > 0)), 'demo archived on new plan')
    await page.waitForLoadState('networkidle')
    await page.goto(origin.origin + '/app')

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
    await shot('failure').catch(() => {})
    console.error(errors)
    throw error
  } finally { await page.close().catch(() => {}) }
}
// Release the entire graphics process between viewports and motion settings.
for (const [width,height,motion] of [[1440,900,'no-preference'],[390,844,'no-preference'],[320,680,'reduce']]) {
  const browser = await chromium.launch({ channel:'chrome', headless:true })
  try { await run(browser,width,height,motion) } finally { await browser.close() }
}
