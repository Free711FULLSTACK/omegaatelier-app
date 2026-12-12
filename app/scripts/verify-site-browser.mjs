// node scripts/verify-site-browser.mjs http://127.0.0.1:5173 [screenshot-directory]
// Works against a Vite dev or preview server with installed Chrome.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const [, , target, output] = process.argv
const url = new URL(target ?? 'http://127.0.0.1:5173')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
  url.protocol === 'http:' && !url.username && !url.password, 'Use a local HTTP origin.')
if (output) await mkdir(output, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true })

async function verify(width, height, suffix) {
  const page = await browser.newPage({
    viewport: { width, height }, locale: 'de-DE', serviceWorkers: 'block',
    reducedMotion: suffix ? 'reduce' : 'no-preference',
  })
  page.setDefaultTimeout(30_000)
  const problems = []
  page.on('pageerror', err => problems.push(err.message))
  page.on('console', msg => {
    if (msg.type() === 'error' || /GL_INVALID|WebGL.*error|INVALID_(OPERATION|ENUM|VALUE)|willReadFrequently/i.test(msg.text())) problems.push(msg.text())
  })
  await page.context().route('**/*', route => {
    const { origin, pathname } = new URL(route.request().url())
    if (origin === url.origin && pathname === '/__local/session') return route.fulfill({ json: { enabled: false } })
    if (origin !== url.origin || route.request().method() !== 'GET' || /^\/(?:api|__local)\//.test(pathname)) {
      problems.push('Blocked request to ' + origin + pathname)
      return route.abort()
    }
    return route.continue()
  })
  await page.context().routeWebSocket('**/*', socket => {
    if (new URL(socket.url()).origin === 'ws://' + url.host) socket.connectToServer()
    else { problems.push('Blocked external WebSocket'); socket.close() }
  })

  // Keep the actual renderer context, without requesting a second context or
  // relying on React, Three internals or dev-only scene globals.
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (...args) {
      const ctx = getContext.apply(this, args)
      if (ctx && args[0] === 'webgl2') window.siteTestContexts.add(ctx)
      return ctx
    }
    window.siteTestContexts = new Set()
    window.siteTestContext = () => [...window.siteTestContexts].find(gl =>
      gl.canvas.isConnected && gl.drawingBufferWidth > 100 && gl.drawingBufferHeight > 100)
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const view = name => page.getByRole('group', { name: '3D-Ansicht' }).getByRole('button', { name, exact: true })
  const checkFrame = async name => {
    const shot = await page.screenshot({ type: 'jpeg', quality: 92 })
    if (output) await writeFile(join(output, name + suffix + '.jpg'), shot)
    // Sample the central part of the composed frame. readPixels() on the GL
    // context after presentation would be undefined without preserveDrawingBuffer.
    const { error, lost, mean, contrast } = await page.evaluate(async encoded => {
      const gl = window.siteTestContext()
      const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
      const frame = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
      const canvas = new OffscreenCanvas(100, 100)
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(frame, frame.width * 0.3, frame.height * 0.32, frame.width * 0.4, frame.height * 0.4, 0, 0, 100, 100)
      frame.close()
      const pixels = ctx.getImageData(0, 0, 100, 100).data
      let sum = 0, squares = 0
      for (let i = 0; i < pixels.length; i += 4) {
        const value = (pixels[i] + 2 * pixels[i + 1] + pixels[i + 2]) / 4
        sum += value
        squares += value * value
      }
      const mean = sum / 10000
      return { error: gl.getError(), lost: gl.isContextLost(), mean, contrast: Math.sqrt(squares / 10000 - mean * mean) }
    }, shot.toString('base64'))
    assert.equal(error, 0, 'WebGL error in ' + name)
    assert.equal(lost, false)
    assert.ok(mean > 15 && contrast > 6, 'Black or blank frame in ' + name)
    assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true)
    assert.deepEqual(problems, [])
    console.log('PASS', name + suffix, 'WebGL OK, mean', Math.round(mean), 'contrast', Math.round(contrast))
    return mean
  }

  await page.goto(url.origin + '/app?vorlage=omega&ansicht=lageplan', { waitUntil: 'domcontentloaded' })
  await page.locator('.oa-site-controls').waitFor()
  await page.waitForFunction(() => window.siteTestContext() && document.querySelector('.oa-site-controls-map svg'))
  await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(b => b.textContent === 'Foto' && !b.disabled))
  assert.equal(await view('Lageplan').getAttribute('aria-pressed'), 'true')
  const traffic = button('Straßenverkehr')
  if (await traffic.getAttribute('aria-pressed') !== 'true') await traffic.click()
  const metrics = await page.evaluate(async () => {
    const ready = performance.now()
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    let previous = await frame()
    const intervals = []
    for (let i = 0; i < 30; i++) {
      const now = await frame()
      intervals.push(now - previous)
      previous = now
    }
    intervals.sort((a, b) => a - b)
    const gl = window.siteTestContext()
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    return { renderer: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL), readyMs: Math.round(ready), rafMedianMs: Math.round(intervals[15]), rafP95Ms: Math.round(intervals[28]) }
  })
  console.log('Headless Chrome', width + '×' + height, metrics)
  const field = page.locator('.oa-site-viewfield')
  await page.waitForFunction(() => document.querySelector('.oa-site-viewfield')?.hasAttribute('d'))
  const angled = await field.getAttribute('d')
  assert.doesNotMatch(angled, /NaN|Infinity/)
  await checkFrame('site')
  await traffic.click()
  assert.equal(await traffic.getAttribute('aria-pressed'), 'false')
  await button('Draufsicht nach Norden').click()
  await page.waitForTimeout(1400)
  await checkFrame('site-north')
  const overhead = await field.getAttribute('d')
  assert.notEqual(overhead, angled)
  assert.doesNotMatch(overhead, /NaN|Infinity/)
  await page.mouse.move(width / 2, height / 2)
  await page.mouse.wheel(0, -160)
  await page.waitForFunction(d => document.querySelector('.oa-site-viewfield')?.getAttribute('d') !== d, overhead)
  await button('Haus zentrieren').click()
  await page.waitForTimeout(1400)
  await checkFrame('site-home')
  if (!suffix) {
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.down({ button: 'right' })
    await page.mouse.move(width * 0.6, height * 0.72, { steps: 12 })
    await page.mouse.up({ button: 'right' })
    await page.waitForTimeout(500)
    await checkFrame('site-pan')
    await button('Zum Haus zurückkehren').click()
    await view('Ich-Perspektive').click()
    await page.waitForTimeout(800)
    await checkFrame('site-walk')
    await view('Puppenhaus').click()
    await page.waitForTimeout(1500)
    await checkFrame('site-interior')
    await view('Lageplan').click()
    await page.waitForTimeout(1500)
    await checkFrame('site-return')
    // Exercise the UI recovery path on this disposable canvas only.
    await page.evaluate(() => window.siteTestContext().canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })))
    await button('Erneut versuchen').click()
    await page.waitForFunction(() => window.siteTestContext() && document.querySelector('.oa-site-viewfield')?.hasAttribute('d'))
    await page.waitForTimeout(1500)
    await checkFrame('site-retry')
    await page.evaluate(() => window.siteTestContext().canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })))
    await button('In 2D weiterarbeiten').click()
    await page.locator('.oa-scene-recovery').waitFor({ state: 'detached' })
    assert.deepEqual(problems, [])
    await page.locator('.at-editor.view-2d canvas').first().waitFor()
    console.log('PASS WebGL retry and recovery to 2D')
  }
  await page.close()
}

try {
  await verify(1430, 860, '')
  await verify(390, 844, '-mobile')
} finally {
  await browser.close()
}
