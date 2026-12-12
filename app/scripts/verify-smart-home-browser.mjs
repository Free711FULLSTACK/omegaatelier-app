// Usage: node scripts/verify-smart-home-browser.mjs http://127.0.0.1:5173 [screenshot-directory]
// Start Vite or preview separately. Requires a local installation of Chrome.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const [, , target, output] = process.argv
const url = new URL(target ?? 'http://127.0.0.1:5173')
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) &&
  url.protocol === 'http:' && !url.username && !url.password, 'Use a local HTTP origin.')
const browser = await chromium.launch({ channel: 'chrome', headless: true })

async function verify(width, height, suffix, colorScheme = 'light') {
  const page = await browser.newPage({
    viewport: { width, height }, colorScheme, locale: 'de-DE', serviceWorkers: 'block', reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(12_000)
  const problems = []
  page.on('pageerror', error => problems.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' || /GL_INVALID|WebGL.*error/i.test(message.text())) problems.push(message.text())
  })
  await page.context().route('**/*', route => {
    const request = route.request()
    const { origin, pathname } = new URL(request.url())
    if (origin === url.origin && pathname === '/__local/session') {
      return route.fulfill({ json: { enabled: false } })
    }
    if (origin !== url.origin || request.method() !== 'GET' || /^\/(?:api|__local)\//.test(pathname)) {
      problems.push('Blocked unexpected request: ' + request.method() + ' ' + origin + pathname)
      return route.abort()
    }
    return route.continue()
  })
  await page.context().routeWebSocket('**/*', socket => {
    if (new URL(socket.url()).origin === 'ws://' + url.host) socket.connectToServer()
    else { problems.push('Blocked external WebSocket'); socket.close() }
  })

  const shot = async name => {
    if (output) await page.screenshot({ path: join(output, name + suffix + '.jpg'), quality: 92 })
  }
  const role = (type, name) => page.getByRole(type, { name, exact: true })
  const clickScene = async name => {
    const scene = role('button', name)
    await scene.click()
    assert.equal(await scene.getAttribute('aria-pressed'), 'true', name)
  }
  async function noOverflow(selector) {
    const tooWide = await page.locator(selector).evaluateAll(elements =>
      elements.filter(element => element.scrollWidth > element.clientWidth + 1).map(element => element.className))
    assert.deepEqual(tooWide, [], 'horizontal overflow at ' + width + 'px')
  }

  await page.goto(url.origin + '/app/smart-home')
  await role('heading', 'Guten Morgen.').waitFor()
  await page.evaluate(() => document.fonts.ready)
  assert.ok(await page.locator('html').evaluate((html, theme) => html.classList.contains(theme), colorScheme))
  await noOverflow('body, .at-main, .sh-demo, .sh-header, .sh-room')
  const rows = await page.locator('.sh-header').evaluate(header => {
    const [title, link] = [...header.children].map(element => element.getBoundingClientRect())
    return Math.abs(title.top + title.height / 2 - link.top - link.height / 2)
  })
  assert.ok(rows < 2, 'The headline and device link must fit on one row')
  await shot('smart-home')

  const dimmer = role('slider', 'Helligkeit Wohnzimmer')
  for (const [mode, brightness] of [['Nacht', '0'], ['Abwesenheit', '0'], ['Morgen', '60'], ['Film', '15']]) {
    await clickScene(mode)
    assert.equal(await dimmer.inputValue(), brightness, mode)
  }
  await dimmer.press('End')
  assert.equal(await dimmer.inputValue(), '100')
  await role('button', 'Szene zurücksetzen').click()
  assert.equal(await dimmer.inputValue(), '15')
  await dimmer.press('ArrowRight')
  assert.equal(await dimmer.inputValue(), '16')
  await role('switch', 'Wohnzimmer im Grundriss').press('Enter')
  assert.equal(await dimmer.inputValue(), '0')
  await role('switch', 'Licht Wohnzimmer').click()
  assert.equal(await dimmer.inputValue(), '16')
  await role('combobox', 'Etage im Demo-Haus').selectOption({ label: 'Dachterrasse' })
  assert.equal(await role('slider', 'Helligkeit Dachterrasse').inputValue(), '15')
  await role('combobox', 'Etage im Demo-Haus').selectOption({ label: 'Erdgeschoss' })
  assert.equal(await dimmer.inputValue(), '16')

  await role('button', 'Demo-Haus öffnen').click()
  await page.getByText('Simulation · Film', { exact: true }).waitFor()
  await noOverflow('body, .sim-twin, .sim-room, .sim-map, .sim-readings')
  const overlap = await page.locator('.at-scenes').evaluate(bar => {
    const rect = bar.getBoundingClientRect()
    return [...document.querySelectorAll('.at-tools.top')].some(element => {
      const area = element.getBoundingClientRect()
      return area.width && area.height && area.top < rect.bottom && area.bottom > rect.top &&
        area.left < rect.right && area.right > rect.left
    })
  })
  assert.equal(overlap, false, 'The scene bar must not cover the title or editor controls')
  const lounge = page.locator('.sim-room').filter({ hasText: 'Wohnzimmer' })
  assert.match(await lounge.innerText(), /16 %/)
  const lamp = role('switch', 'Wohnzimmer · Stehlampe')
  const marker = page.locator('.sim-marker').filter({ hasText: 'Stehlampe' })
  await marker.click()
  assert.equal(await lamp.getAttribute('aria-checked'), 'false')
  await marker.click()
  assert.equal(await lamp.getAttribute('aria-checked'), 'true')
  await lamp.click()
  assert.equal(await lamp.getAttribute('aria-checked'), 'false')
  const lampLevel = role('slider', 'Helligkeit Wohnzimmer · Stehlampe')
  await lampLevel.press('End')
  assert.equal(await lamp.getAttribute('aria-checked'), 'true')
  await role('button', 'Geräte anzeigen · Wohnzimmer').press('Enter')
  assert.equal(await page.locator('.sim-room').count(), 1)
  await shot('twin-room')
  await role('button', 'Alle Lichter aus auf dieser Etage').click()
  assert.equal(await lampLevel.inputValue(), '0')
  await role('button', 'Licht wie zuvor auf dieser Etage').click()
  assert.equal(await lampLevel.inputValue(), '100')
  await role('combobox', 'Geräte nach Raum').selectOption({ label: 'Alle Räume' })
  const floor = role('combobox', 'Etage im Grundriss')
  await floor.selectOption({ label: '1. Obergeschoss' })
  await floor.selectOption({ label: 'Erdgeschoss' })
  assert.equal(await lampLevel.inputValue(), '100')
  await clickScene('Film')
  assert.equal(await lampLevel.inputValue(), '16', 'Tapping the active scene restores the saved plan')
  for (const [name, on, locked] of [['Morgen', true, false], ['Film', true, true], ['Nacht', false, true], ['Abwesenheit', false, true]]) {
    await clickScene(name)
    await page.getByText('Simulation · ' + name, { exact: true }).waitFor()
    assert.equal(await lamp.getAttribute('aria-checked'), String(on), name + ' lamp')
    assert.equal(await role('switch', 'Entrée · Haustür verriegelt').getAttribute('aria-checked'), String(locked), name + ' lock')
  }
  await clickScene('Film')
  assert.equal(await lampLevel.inputValue(), '16', 'Switching scenes must not overwrite individual settings')
  await clickScene('Nacht')
  const nightLight = role('slider', 'Helligkeit Küche · Unterschrank-LED')
  assert.equal(await nightLight.inputValue(), '10')
  await role('button', 'Alle Lichter aus auf dieser Etage').click()
  await role('button', 'Licht wie zuvor auf dieser Etage').click()
  assert.equal(await nightLight.inputValue(), '10')
  assert.equal(await lampLevel.inputValue(), '0')
  await clickScene('Morgen')
  await floor.selectOption({ label: '1. Obergeschoss' })
  await role('switch', 'Schlafzimmer · Nachttischlampe').waitFor()
  await floor.selectOption({ label: 'Erdgeschoss' })
  await lamp.waitFor()
  await page.locator('.sim-twin').evaluate(element => { element.scrollTop = 0 })
  await shot('twin')
  await role('button', 'Entwurf schließen').click()
  await role('heading', 'Smart Home').waitFor()
  assert.equal(await page.locator('.sh-home .at-card').count(), 1)
  assert.deepEqual(problems, [])
  const paint = await page.evaluate(() => Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0))
  console.log('PASS ' + width + ' × ' + height + ' · four scenes, dimming, floor transitions, twin handoff and return · FCP ' + paint + ' ms')
  await page.close()
}

try {
  await verify(1440, 900, '')
  await verify(375, 812, '-m')
  await verify(320, 680, '-xs')
  await verify(810, 1000, '-tablet', 'dark')
} finally {
  await browser.close()
}
