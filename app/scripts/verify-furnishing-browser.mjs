/** Inspect a real piece, discard a finish, then place a second piece. Chrome has no network access beyond the static app. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const base=new URL(process.argv[2]||'http://127.0.0.1:5236')
assert.ok(base.protocol==='http:'&&['127.0.0.1','localhost'].includes(base.hostname)&&!['8787','42920'].includes(base.port))
const output=process.argv[3]
const orbit=process.argv.includes('--orbit')
const sizes=orbit ? [[1440,900,1],[1440,900,2],[390,844,1]] : [[1440,900,1],[390,844,1],[320,680,1]]

// Run separately from functional checks to avoid load from other Chrome instances.
// Compare rAF intervals, not a hardware-independent frame-rate assertion.
async function measureOrbit(page,name,scale) {
  const view=page.locator('.view-3d canvas').first()
  await page.waitForTimeout(1400)
  const before=await view.evaluate(c=>c.width)
  const rect=await view.boundingBox()
  const x=rect.x+rect.width*.22, y=rect.y+rect.height*.405
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+18,y,{steps:10})
  await page.evaluate(()=>{
    let last
    const gaps=[]
    const sample=time=>{
      if(last)gaps.push(time-last)
      last=time
      frame=requestAnimationFrame(sample)
    }
    let frame=requestAnimationFrame(sample)
    window.finishOrbitSample=()=>{
      cancelAnimationFrame(frame)
      return gaps
    }
  })
  await page.mouse.move(x+rect.width*.48,y+16,{steps:160})
  const {gaps,during,error}=await view.evaluate(c=>({
    gaps:window.finishOrbitSample(),during:c.width,error:c.getContext('webgl2').getError()
  }))
  await page.mouse.up()
  assert.equal(error,0)
  assert.ok(gaps.length>0)
  gaps.sort((a,b)=>a-b)
  const percentile=p=>gaps[Math.floor(p*gaps.length)].toFixed(1)
  await page.waitForTimeout(2200)
  const after=await view.evaluate(c=>c.width)
  console.log(name,rect.width+'px ×'+scale,'· buffer',before,during,after,
    '· rAF ms median',percentile(.5),'p95',percentile(.95),'· n',gaps.length)
  assert.ok(after>=rect.width && after>=during, 'restore the idle drawing buffer')
  if(output)await page.screenshot({path:join(output,name+'-'+rect.width+'-x'+scale+'.jpg'),quality:92})
}

for(const [width,height,deviceScaleFactor] of sizes){
  const reduced=width===320
  const browser=await chromium.launch({channel:process.env.OA_CHROME||'chrome'})
  try{
    const page=await browser.newPage({serviceWorkers:'block',viewport:{width,height},deviceScaleFactor,locale:'de-DE',
      hasTouch:width<900,reducedMotion:reduced?'reduce':'no-preference'})
    const errors=[]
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
      if(orbit){
        await measureOrbit(page,'floor',deviceScaleFactor)
        await camera.click()
        await page.locator('.finish-link').filter({hasText:'Sofa'}).first().click()
        await measureOrbit(page,'bench',deviceScaleFactor)
        assert.deepEqual(errors,[])
        continue
      }
      if(width<1024){
        const [index,clock,controls]=await Promise.all(['.index-toggle','.day-clock','.at-camera'].map(s=>page.locator(s).boundingBox()))
        const separate=(a,b)=>a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y
        assert.ok(separate(index,clock)&&separate(clock,controls)&&separate(index,controls),'room, light and camera controls clear')
      }
      await shot('model')
      await camera.click()
      await shot('shots')
      await page.locator('.finish-link').filter({hasText:'Sofa'}).first().click()
      await click('Stoff Salbei')
      await click('Ansicht rechts drehen')
      await shot('bench')
      await click('Original')
      assert.equal(await role('button','Übernehmen').isEnabled(),false)
      assert.notEqual(await page.locator('.finish-caption output').innerText(),'Stoff Salbei')
      await click('Probe')
      assert.equal(await page.locator('.finish-caption output').innerText(),'Stoff Salbei')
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
      for(const [name,label,shotName] of [['Esszimmerstuhl','Leder Cognac','chair'],['Esstisch','Walnuss','table']]){
        await camera.click()
        await page.locator('.finish-link').filter({hasText:name}).first().click()
        await click(label)
        await click('Ansicht rechts drehen')
        await shot(shotName)
        await click('Vorschau verwerfen')
      }
      await click('Lichtverlauf öffnen')
      const clock=page.getByRole('slider',{name:'Uhrzeit im Modell'})
      await clock.press('ArrowRight')
      assert.equal(await clock.inputValue(),'15.25')
      await shot('light')
      await page.keyboard.press('Escape')
      await click('Material')
      await shot('surface')
      const original=await page.locator('.at-swatches [aria-pressed=true]').innerText()
      await click('Muster vergleichen')
      await role('button','Fischgrät Eiche').press('Enter')
      assert.equal(await page.locator('.sample-plates figure').count(),2)
      await shot('pair')
      await page.keyboard.press('Escape')
      await click('Material')
      assert.equal(await page.locator('.at-swatches [aria-pressed=true]').innerText(),original)
      await click('Muster vergleichen')
      await click('Nussbaumparkett')
      await click('Übernehmen')
      await click('Material')
      assert.equal(await role('button','Nussbaumparkett').getAttribute('aria-pressed'),'true')
      await page.getByRole('combobox',{name:'Raum',exact:true}).selectOption({label:'Terrasse'})
      await click('Schiefer')
      await shot('terrace')
      await click('Rückgängig')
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
      if(width>=1024)assert.ok(await page.locator('.room-index').evaluate(el=>el.inert))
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
