/** Local Chrome, no access to accounts or devices.
 * node scripts/verify-landing-motion.mjs http://127.0.0.1:5216 /tmp/oa-film/check */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const dev = new URL(process.argv[2] || 'http://127.0.0.1:5216')
assert.equal(dev.protocol, 'http:')
assert.ok(['localhost','127.0.0.1'].includes(dev.hostname) && !dev.username && !dev.password)
assert.ok(!['8787','42920'].includes(dev.port))
const out = process.argv[3]
async function run(browser, width, height, reduced = false, blocked = false) {
  const page = await browser.newPage({ viewport:{ width,height }, serviceWorkers:'block',
    hasTouch:width < 900, reducedMotion:reduced ? 'reduce' : 'no-preference', locale:'de-DE' })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error' || /GL_INVALID|GL ERROR|INVALID_OPERATION|House projection:/.test(m.text())) errors.push(m.text())
  })
  await page.context().routeWebSocket('**/*', () => {})
  await page.context().route('**/*', r => {
    const req = r.request(), url = new URL(req.url())
    if (url.origin === dev.origin && url.pathname === '/__local/session') return r.fulfill({ json:{enabled:false} })
    if (url.origin === dev.origin && req.method() === 'GET' && !/^\/(?:api|__local)\//.test(url.pathname)) return r.continue()
    errors.push('Request outside local assets')
    return r.abort()
  })
  if (blocked) await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function(type,...args) {
      return type === 'webgl2' ? null : getContext.call(this,type,...args)
    }
  })
  const shot = async name => {
    if (out) await page.screenshot({path:join(out,name+'-'+width+'.jpg'),quality:92})
  }
  const jump = async selector => {
    await page.locator(selector).evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}))
    await page.waitForTimeout(reduced ? 130 : 960)
  }
  const button = name => page.getByRole('button',{name,exact:true})
  const range = page.getByRole('slider',{name:'Tageszeit im Titelbild'})
  const canvas = page.locator('.oa-projection')
  const film = page.locator('.ps-film video')
  try {
    await page.goto(dev.origin)
    await jump('.oa-cover')
    await page.locator('.oa-study img').evaluate(image => image.decode())
    await page.evaluate(() => document.fonts.ready)
    if (blocked) {
      await page.locator('.oa-time').waitFor({state:'detached'})
      assert.ok(await page.locator('.oa-study img').isVisible())
      assert.equal(await canvas.getAttribute('data-painted'),null)
      await page.waitForTimeout(1800)
      await shot('poster')
      for (const w of [721,768,981,1024,1100]) {
        await page.setViewportSize({width:w,height:1366})
        const lamp = await page.locator('.oa-study-light').boundingBox()
        const title = await page.locator('.oa-cover h1').boundingBox()
        assert.ok(lamp.x > title.x+title.width, 'lamp clear of title on tall screens at '+w)
      }
      assert.deepEqual(errors,[])
      return
    }
    assert.equal(await page.locator('.villa canvas').getAttribute('data-ready'), null, 'defer the offscreen model')
    if (reduced) {
      assert.equal(await canvas.getAttribute('data-painted'),null)
      assert.equal(await page.locator('.oa-cover').evaluate(el => el.getAnimations({subtree:true}).length),0)
      await button('Abendlicht abspielen').click()
    }
    await button('Abendlicht anhalten').waitFor()
    const gaps = await page.evaluate(() => new Promise(resolve => {
      const t = []
      const sample = now => {
        t.push(now)
        if (t.length < 121) requestAnimationFrame(sample)
        else resolve(t.slice(1).map((v,i)=>v-t[i]).sort((a,b)=>a-b))
      }
      requestAnimationFrame(sample)
    }))
    console.log(width, 'px · hero frame ms · median',gaps[60].toFixed(1),'p95',gaps[114].toFixed(1))
    await button('Abendlicht anhalten').click()
    const now = await range.inputValue()
    assert.ok(Number(now)>0)
    await page.waitForTimeout(140)
    assert.equal(await range.inputValue(),now)
    for (const selector of ['.oa-study-link','.oa-study-link span','.oa-cover-actions a','.oa-cover-controls button']) {
      assert.ok(await page.locator(selector).evaluateAll(els => els.every(el=>{
        const r = el.getBoundingClientRect()
        return r.left >= 0 && r.right <= innerWidth
      })), 'visible '+selector)
    }
    // Read pixels synchronously in the drawing task, before the compositor
    // releases the WebGL backbuffer. No preserveDrawingBuffer in production.
    const seek = async value => range.evaluate((slider,n) => {
      slider.value = n
      slider.dispatchEvent(new Event('input',{bubbles:true}))
      const el = document.querySelector('.oa-projection')
      const gl = el.getContext('webgl2')
      const frame = new Uint8Array(el.width * el.height * 4)
      gl.readPixels(0,0,el.width,el.height,gl.RGBA,gl.UNSIGNED_BYTE,frame)
      let total = 0, pixels = 0
      for (let i=0;i<frame.length;i+=4*103) {
        total += (frame[i]+frame[i+1]+frame[i+2])/3
        pixels++
      }
      return {mean:total/pixels,error:gl.getError()}
    },value)
    const daylight = await seek(0)
    const sundown = await seek(370)
    await shot('sunset')
    const night = await seek(1000)
    await shot('dusk')
    for (const sample of [daylight,sundown,night]) assert.ok(!sample.error && sample.mean>16)
    assert.ok(daylight.mean > night.mean+30,'exposure changed from afternoon to night')
    await range.focus()
    await page.keyboard.press('ArrowLeft')
    assert.equal(await range.inputValue(),'999')
    await page.keyboard.press('End')
    await button('Abendlicht wiederholen').click()
    await page.waitForFunction(()=>Number(document.querySelector('.oa-time input').value)<300)
    await button('Nächste Ansicht').click()
    await page.getByText('Entwurfsskizze',{exact:true}).waitFor()
    await page.waitForTimeout(930)
    await shot('sketch')
    await button('Vorherige Ansicht').click()
    await button('Abendlicht abspielen').waitFor()
    await button('Abendlicht abspielen').click()

    await jump('.ps-bar')
    await page.locator('#ps-tab-planen').focus()
    await page.keyboard.press('ArrowRight')
    await film.waitFor()
    if (reduced) {
      assert.equal(await film.evaluate(v=>v.paused),true)
      await page.locator('.ps-play').click()
    }
    await page.waitForFunction(()=>document.querySelector('.ps-film video')?.currentTime>.18)
    await page.waitForTimeout(750)
    await button('Rundgang anhalten').click()
    await button('Abendlicht abspielen').waitFor({state:'attached'})
    const scrub=page.getByRole('slider',{name:'Position im Rundgang'})
    await scrub.press('Home')
    await page.waitForFunction(()=>document.querySelector('.ps-film video').currentTime<.1)
    await scrub.press('ArrowRight')
    await page.waitForFunction(()=>document.querySelector('.walk-track input').value==='1')
    assert.equal(await film.evaluate(v=>v.paused),true)
    const marker = await page.locator('.ps-me').getAttribute('transform')
    await button('Küche').click()
    await page.waitForFunction(()=>{const v=document.querySelector('.ps-film video'); return !v.seeking && v.currentTime>9})
    assert.equal(await film.evaluate(v=>v.paused),true)
    assert.notEqual(await page.locator('.ps-me').getAttribute('transform'),marker)
    await jump('.ps-film')
    await shot('walk')
    if (width===1440) {
      // Simulate a decoder failure after a seek. The other format must keep
      // the selected chapter and the user's explicit pause.
      const previous = await film.evaluate(v=>{
        const src=v.currentSrc
        v.dispatchEvent(new Event('error'))
        return src
      })
      await page.waitForFunction(src=>{
        const v=document.querySelector('.ps-film video')
        return v.currentSrc!==src && (document.querySelector('.ps-film-error') ||
          (v.readyState>=2 && !v.seeking && v.currentTime>9))
      },previous)
      const retry=page.locator('.ps-film-error').getByRole('button',{name:'Erneut versuchen'})
      if (!await retry.isVisible()) {
        assert.equal(await film.evaluate(v=>v.paused),true)
        console.log('PASS · fallback format preserves the paused chapter')
        await film.evaluate(v=>v.dispatchEvent(new Event('error')))
      } else {
        assert.ok(await film.evaluate(v=>v.error?.code), 'the second decoder reported a real failure')
        console.log('Second decoder failed, checking manual recovery')
      }
      await retry.waitFor()
      await shot('retry')
      await retry.press('Enter')
      await button('Rundgang anhalten').waitFor()
      await page.waitForFunction(()=>{
        const v=document.querySelector('.ps-film video')
        return !v.paused && !v.seeking && v.readyState>=2
      })
      assert.ok(await film.evaluate(v=>v.currentTime>9),'retry resumes in the kitchen')
    } else {
      await button('Rundgang abspielen').click()
      await button('Rundgang anhalten').waitFor()
    }
    await jump('.villa')
    await page.locator('.villa canvas[data-ready]').waitFor()
    assert.equal(await film.evaluate(v=>v.paused),true)
    const sun=page.getByRole('slider',{name:'Sonnenstand'})
    await sun.press('End')
    assert.equal(await sun.inputValue(),'23')
    await button('Graphit').click()
    assert.equal(await button('Graphit').getAttribute('aria-pressed'),'true')
    await button('Geschosse trennen').click()
    await button('Geschosse schließen').waitFor()
    await page.waitForTimeout(reduced ? 120 : 1250)
    await shot('villa')
    await button('Erdgeschoss zeigen').click()
    await button('Geschosse trennen').waitFor()
    assert.equal(await button('Erdgeschoss zeigen').getAttribute('aria-pressed'),'true')
    await page.waitForTimeout(reduced ? 120 : 1250)
    await shot('cutaway')
    assert.equal(await page.locator('.villa canvas').evaluate(el=>el.getContext('webgl2').getError()),0)
    await jump('.lp-plate')
    const views=page.getByRole('group',{name:'Ansicht vergleichen'})
    const split=page.getByRole('slider',{name:'Vergleich Grundriss und 3D-Ansicht'})
    if (width!==1440) {
      await page.waitForFunction(()=>document.querySelector('.lp-cmp-range')?.value==='50')
    }
    for (const [label,value] of [['3D','0'],['Plan','100'],['Vergleich','50']]) {
      await views.getByRole('button',{name:label,exact:true}).click()
      assert.equal(await split.inputValue(),value)
      assert.equal(await page.locator('.lp-cmp-tag').count(),value==='50'?2:1)
    }
    await split.press('ArrowRight')
    assert.equal(await split.inputValue(),'51')
    await shot('compare')
    assert.deepEqual(await page.locator('.villa-bar,.villa-tools,.lp-views,.ps-walk,.oa-cover-controls,.oa-entry,.rh-copy').evaluateAll(nodes =>
      nodes.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className)),[])
    await jump('.oa-cover')
    await canvas.evaluate(el=>el.dispatchEvent(new Event('webglcontextlost',{cancelable:true})))
    await page.locator('.oa-time').waitFor({state:'detached'})
    assert.equal(await canvas.getAttribute('data-painted'),null)
    assert.ok(await page.locator('.oa-study img').isVisible())
    assert.deepEqual(errors,[])
    console.log('PASS',width,'· camera, keyboard, replay, room walk, light, facade, fallback')
  } catch (e) {
    await shot('failure').catch(()=>{})
    console.error(errors)
    throw e
  } finally { await page.close().catch(()=>{}) }
}
// Release the entire graphics context between motion preferences and sizes.
for (const [w,h,reduced,blocked] of [[1440,900],[390,844],[320,680,true],[810,1080,false,true]]) {
  const browser = await chromium.launch({ channel:'chrome', headless:true })
  try { await run(browser,w,h,reduced,blocked) } finally { await browser.close() }
}
console.log('PASS · still house study when WebGL is unavailable')
