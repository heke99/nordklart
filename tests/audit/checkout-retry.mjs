// Real purchase form, local simulated HTTP only. Never navigate outside the test origin.
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
const {chromium}=createRequire(import.meta.url)('playwright')

const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {BillingActions} from '@/components/billing/BillingActions'
  const periods=[2026,2099].map(y=>({id:String(y),name:String(y),periodStart:y+'-01-01',periodEnd:y+'-12-31'}))
  createRoot(document.querySelector('main')).render(<BillingActions
    companyId="33333333-3333-4333-8333-333333333333" companyName="Testbolag" companyEntity={window.entity} companyFramework="k3"
    plans={[{id:'p',name:'Bokslut',productType:'one_time',productCode:'year_end',planCode:'year_end_one_time',
    billingInterval:'one_time',price:2495,currency:'SEK',stripeReady:true}]}
    fiscalPeriods={periods} hasActiveBaseSubscription={false} hasBaseCommercialAccess={false}
    hasStripeCustomer={true} changeRequests={[]} />)
`},define:{'process.env.NODE_ENV':'"production"'},bundle:true,jsx:'automatic',write:false})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try{
  for(const width of [390,1280]) for(const entity of ['aktiebolag','enskild_firma']){
    const page=await browser.newPage({viewport:{width,height:844},locale:'sv-SE'})
    const origin='http://127.0.0.1:38300'
    const requests=[],errors=[],portals=[]
    const companyId='33333333-3333-4333-8333-333333333333'
    const changed='Du har bytt aktivt företag. Ladda om sidan och kontrollera företaget innan du fortsätter.'
    let resume
    const ready=new Promise(r=>resume=r)
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/*',async r=>{
      const url=new URL(r.request().url())
      if(url.origin!==origin) return r.abort()
      if(url.pathname==='/api/billing/portal'){
        portals.push(r.request().postDataJSON())
        return r.fulfill({status:409,json:{error:changed}})
      }
      if(url.pathname==='/api/billing/checkout'){
        requests.push(r.request().postDataJSON())
        if(requests.length===1){await ready;return r.abort()}
        return r.fulfill({json:{url:origin+'/existing-checkout'}})
      }
      return r.fulfill({contentType:'text/html',body:'<main></main>'})
    })
    await page.goto(origin)
    await page.evaluate(value=>window.entity=value,entity)
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await page.getByRole('button',{name:'Fakturor och betalmetod'}).press('Enter')
    await page.getByRole('alert').filter({hasText:changed}).waitFor()
    assert.deepEqual(portals,[{companyId}])
    assert.equal(page.url(),origin+'/')
    const select=page.getByRole('combobox',{name:'Räkenskapsår'})
    const buy=page.getByRole('button',{name:'Köp bokslut'})
    assert(await buy.isDisabled())
    await select.selectOption('2099')
    await page.getByText(/Bokslut kan köpas/).waitFor()
    assert(await buy.isDisabled())
    await select.selectOption('new')
    const invalidYears=[
      ['2024-01-01','2025-12-31','högst 18 månader'],
      ['2025-01-01','2025-12-30','sista dagen i en månad'],
      ['2026-03-01','2026-12-31','överlappar'],
      ...(entity==='enskild_firma'?[['2025-01-01','2025-06-30','31 december']]:[]),
    ]
    for (const [start,end,message] of invalidYears) {
      await page.getByLabel('Första dagen').fill(start)
      await page.getByLabel('Sista dagen').fill(end)
      assert((await page.locator('article').innerText()).includes(message))
      assert.equal(await page.getByLabel(/Skapa räkenskapsåret/).count(),0)
      assert(await buy.isDisabled())
    }
    assert.deepEqual(requests,[])
    await page.getByLabel('Första dagen').fill('2025-01-01')
    await page.getByLabel('Sista dagen').fill('2025-12-31')
    await page.getByLabel(/Skapa räkenskapsåret/).check()
    if(entity==='aktiebolag'){
      assert(await buy.isDisabled())
      await page.getByLabel(/Jag vill köpa bokslut/).check()
      assert.match(await page.locator('article').innerText(),/INK2/)
    } else assert.match(await page.locator('article').innerText(),/NE-bilaga för enskild firma/)
    await buy.press('Enter')
    await page.waitForFunction(()=>document.querySelector('select').matches(':disabled'))
    assert(await buy.isDisabled())
    resume()
    await page.getByRole('alert').filter({hasText:'Kontakten med kassan bröts'}).waitFor()
    assert(await select.isEnabled())
    await buy.press('Enter')
    await page.waitForURL(origin+'/existing-checkout')
    const expected={companyId,planVersionId:'p',newFiscalPeriod:{start:'2025-01-01',end:'2025-12-31',confirmCreation:true},
      ...(entity==='aktiebolag'?{externalCompletion:true}:{})}
    assert.deepEqual(requests,[expected,expected])
    assert.deepEqual(errors,[])
    console.log('PASS',width,entity)
    await page.close()
  }
} finally { await browser.close() }
