import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined})
try{
  for(const width of [390,1440]){
    const p=await browser.newPage({viewport:{width,height:900}})
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.route('**/*',r=>r.abort())
    await p.setContent(readFileSync(process.argv[2],'utf8'))
    const check=async n=>assert.equal(await p.locator('#rows details').count(),n)
    await check(279)
    assert.equal(await p.locator('#list section').count(),36)
    assert.equal(await p.locator('#list small').count(),65)
    await p.click('#stops')
    await check(10)
    await p.click('#expand')
    assert.equal(await p.locator('#rows details[open]').count(),10)
    await p.click('#recent')
    await check(27)
    await p.click('#reset')
    for(const [k,n] of Object.entries({P0:65,P1:166,P2:46,Utred:2})){
      await p.click('[data-prio="'+k+'"]');await check(n)
    }
    await p.click('#reset')
    await p.fill('#search','T3')
    await check(1)
    await p.click('#T3 summary')
    await p.locator('#T3 button',{hasText:'T2'}).first().click()
    assert.ok(await p.isVisible('#T2 article'))
    await p.click('#db')
    assert.ok(await p.isVisible('#list'))
    await p.click('#reset')
    await p.click('#expand')
    assert.equal(await p.locator('#rows details[open]').count(),279)
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width)
    assert.deepEqual(errors,[])
    console.log(width,'OK')
    await p.close()
  }
}finally{await browser.close()}
