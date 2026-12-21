/** Inspect a real piece, discard a finish, then place a second piece. Chrome has no network access beyond the static app. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const base=new URL(process.argv[2]||'http://127.0.0.1:5236')
assert.ok(base.protocol==='http:'&&['127.0.0.1','localhost'].includes(base.hostname)&&!['8787','42920'].includes(base.port))
const output=process.argv[3]
for(const [width,height] of [[1440,900],[390,844],[320,680]]){
  const reduced=width===320
  const browser=await chromium.launch({channel:process.env.OA_CHROME||'chrome'})
  try{
    const page=await browser.newPage({serviceWorkers:'block',viewport:{width,height},locale:'de-DE',
      hasTouch:width<900,reducedMotion:reduced?'reduce':'no-preference'})
    const errors=[]
    page.setDefaultTimeout(12000)
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{if(m.type()==='error'||/GL_INVALID|INVALID_OPERATION|WebGL.*error/i.test(m.text()))errors.push(m.text())})
    await page.context().routeWebSocket('**/*',()=>{})
    await page.context().route('**/*',r=>{
      const req=r.request(),url=new URL(req.url())
      if(url.origin===base.origin&&req.method()==='GET'){
        if(url.pathname==='/__local/session')return r.fulfill({json:{enabled:false}})
        if(!/^\/(api|__local)\//.test(url.pathname))return r.continue()
      }
      errors.push('Unexpected request outside static assets')
      return r.abort()
    })
    const role=(role,name)=>page.getByRole(role,{name,exact:true})
    const click=name=>role('button',name).click()

    page.setDefaultTimeout(25000)
    async function shot(name){
      await page.waitForTimeout(reduced?300:1050)
      const failures=await page.locator('.finish-tray,.finish-samples,.finish-actions,.at-placement,.draw-selection,.at-dialog').evaluateAll(nodes=>nodes.filter(el=>{
        const r=el.getBoundingClientRect()
        return r.width&&(r.left< -1||r.right>innerWidth+1||el.scrollWidth>el.clientWidth+1)
      }).map(el=>el.className))
      assert.deepEqual(failures,[],name+' · '+width)
      if(output)await page.screenshot({path:join(output,name+'-'+width+'.jpg'),quality:92})
    }
    try{
      await page.goto(base.origin+'/start')
      await click('Sofort in 3D')
      const camera=page.locator('.at-camera button').first()
      const photo=role('button','Foto')
      await page.locator('.view-3d canvas').first().waitFor()
      await photo.waitFor()
      await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Foto'&&!b.disabled))
      await shot('model')
      await camera.click()
      await shot('shots')
      await page.locator('.finish-link').filter({hasText:'Sofa'}).first().click()
      await click('Stoff Salbei')
      await click('Ansicht rechts drehen')
      await shot('bench')
      await click('Übernehmen')
      await click('Möbelstudio öffnen')
      assert.equal(await role('button','Stoff Salbei').getAttribute('aria-pressed'),'true')
      await click('Leder Cognac')
      await page.keyboard.press('Escape')
      await click('Möbelstudio öffnen')
      assert.equal(await role('button','Stoff Salbei').getAttribute('aria-pressed'),'true')
      await click('Vorschau verwerfen')
      await shot('selection')
      await click('Auswahl aufheben')
      await camera.click()
      await page.locator('.finish-link').filter({hasText:/Bett/i}).first().click()
      await shot('bed')
      await click('Vorschau verwerfen')
      await click('Material')
      await shot('surface')
      await click('Nussbaumparkett')
      await click('Material')
      assert.equal(await role('button','Nussbaumparkett').getAttribute('aria-pressed'),'true')
      await page.keyboard.press('Escape')
      await page.getByRole('button',{name:/Tageszeit:/}).click()
      await shot('evening')
      await click('Hinzufügen')
      const query=page.getByLabel('Katalog durchsuchen')
      await query.fill('xxzz')
      await click('Alle anzeigen')
      await query.fill('Sofa 3-Sitzer')
      await page.locator('.at-cat-item').first().click()
      await page.keyboard.press('ArrowRight')
      await page.keyboard.press('r')
      assert.match(await page.locator('.at-placement strong').innerText(),/90°/)
      await shot('placing')
      await click('Platzieren')
      await click('Möbel verschieben')
      await page.keyboard.press('Escape')
      await click('Rückgängig')
      await click('Grundriss')
      await page.locator('[data-editor-canvas]').waitFor()
      assert.deepEqual(errors,[])
      console.log('PASS',width,'· material preview, cancel, rotation, evening, keyboard placement, undo, plan')
    }catch(error){
      if(output)await page.screenshot({path:join(output,'failure-'+width+'.jpg')}).catch(()=>{})
      console.error(errors)
      throw error
    }
  }finally{await browser.close()}
}
