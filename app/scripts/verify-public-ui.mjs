/** Check built screens, including the production login form. No login,
 * submission or external request. Run after npm run build, from app/. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const output = process.argv[2]
const server = await preview({configFile:false, preview:{host:'127.0.0.1',port:5218,strictPort:true}})
const origin = 'http://127.0.0.1:5218'
async function check(width, height, reduce) {
  const browser = await chromium.launch({channel:'chrome'})
  try {
    const page = await browser.newPage({viewport:{width,height}, locale:'de-DE',
      serviceWorkers:'block',reducedMotion:reduce?'reduce':'no-preference',hasTouch:width<600})
    page.setDefaultTimeout(10500)
    const errors = []
    page.on('pageerror', e => errors.push(e.name))
    page.on('console', m => { if(m.type()==='error') errors.push('Console error on '+new URL(page.url()).pathname) })
    await page.context().routeWebSocket('**/*',()=>{})
    await page.context().route('**/*', r=>{
      const req=r.request(),u=new URL(req.url())
      if(u.origin===origin && req.method()==='GET') {
        if(u.pathname==='/__local/session') return r.fulfill({ json:{enabled:false} })
        if(!/^\/(?:api|__local)\//.test(u.pathname)) return r.continue()
      }
      errors.push('Unexpected request outside static assets')
      return r.abort()
    })
    async function shot(name) {
      await page.evaluate(()=>document.fonts.ready)
      await page.waitForTimeout(reduce?60:620)
      const problems=await page.locator('body,.oa-wrap,.oa-site,.oa-auth-content,.ui-choices,.ui-choices button,.ui-settings').evaluateAll(nodes=>
        nodes.filter(el=>el.offsetWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.className))
      assert.deepEqual(problems,[],name+' · '+width+'px overflow')
      if(output) await page.screenshot({path:join(output,name+'-'+width+'.jpg'),quality:92})
    }
    const group=name=>page.getByRole('group',{name,exact:true})
    async function select(label,name) {
      const button=group(label).getByRole('button',{name,exact:true})
      await button.press('Enter')
      assert.equal(await button.getAttribute('aria-pressed'),'true')
      assert.equal(await group(label).locator('[aria-pressed=true]').count(),1)
      assert.equal(await button.evaluate(el=>getComputedStyle(el,'::before').animationName),reduce?'none':'ui-select')
    }
    try {
      await page.goto(origin+'/login')
      await group('Kontozugang').waitFor()
      if(!reduce) await page.waitForTimeout(1200)
      await shot('login')
      await select('Kontozugang','Registrieren')
      await page.getByLabel('Name',{exact:true}).waitFor()
      await shot('registration')
      await select('Kontozugang','Anmelden')
      assert.equal(await page.getByLabel('Name',{exact:true}).count(),0)
      if(width<980) {
        const menu=page.getByRole('button',{name:'Menü',exact:true})
        await menu.click()
        await shot('menu')
        await page.keyboard.press('Escape')
        assert.ok(await menu.evaluate(b=>b===document.activeElement))
      }
      for(const path of ['funktionen','beispiele','ressourcen','preise','ueber-uns','kontakt','login/passwort','impressum']) {
        await page.goto(origin+'/'+path)
        await page.locator('main h1').first().waitFor()
        await shot(path.replace('/','-'))
      }
      await page.goto(origin+'/settings')
      await group('Darstellung').waitFor()
      await select('3D-Qualität','Maximum')
      await select('Darstellung','Dunkel')
      await shot('settings')
      await select('Darstellung','Hell')
      await select('3D-Qualität','Automatik')
      assert.deepEqual(errors,[])
      console.log('PASS',width,'· sign-in and registration selection, public pages, theme and quality, reduce',reduce)
    } catch (e) {
      if(output) await page.screenshot({path:join(output,'failure-'+width+'.jpg')}).catch(()=>{})
      console.error(errors)
      throw e
    }
  } finally { await browser.close() }
}
try {
  await check(1440,900,false)
  await check(390,844,false)
  await check(320,680,true)
} finally { server.httpServer.close() }
