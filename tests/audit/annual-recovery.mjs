// Reproduce a legacy row that prevents the normal K2 report from loading.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(), loader:'tsx',
    contents:`
      import { PresentationRecovery } from '@/components/bookkeeping/year-end/PresentationRecovery'
      import { createRoot } from 'react-dom/client'
      createRoot(document.querySelector('main')).render(<PresentationRecovery endpoint="/changes?company_id=c" />)
    `,
  },
  define:{'process.env.NODE_ENV':'"production"'},
  bundle:true,write:false,jsx:'automatic',
})

const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  for (const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:900}})
    let locked=true, revoked=false, calls=0
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message))
    await page.route('**/*',async route=>{
      const req=route.request()
      const path=new URL(req.url()).pathname
      if(path==='/') return route.fulfill({contentType:'text/html',body:'<main></main><script src="/fixture.js"></script>'})
      if(path==='/fixture.js') return route.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text})
      if(path!=='/changes') return route.abort()
      assert.equal(new URL(req.url()).searchParams.get('company_id'),'c')
      if(req.method()==='DELETE'){
        assert.deepEqual(req.postDataJSON(), {id:'active',reason:'Felaktigt underlag för 2025'})
        if(++calls===1) return route.fulfill({status:422,json:{error:{message:'Kontrollera låsningen'}}})
        revoked=true
        return route.fulfill({json:{data:{id:'active',revoked:true}}})
      }
      const entry={account_number:'2611',id:'active',amount:17.55,target_presentation:'Fordran',reason:'Avstämning 2025'}
      return route.fulfill({json:{annual_report_locked:locked,data:[
        {...entry,id:'old',account_number:'2612',revoked_at:'2025-01-02'},
        {...entry,revoked_at:revoked?'2025-01-03':null},
      ]}})
    })
    await page.goto('http://k2.invalid/')
    await page.getByText('Återkallelse är inte tillgänglig.',{exact:false}).waitFor()
    assert.equal(await page.getByText(/2612/).count(),0)
    const begin=page.getByRole('button',{name:/Återkalla ändring/})
    assert.equal(await begin.count(),0)
    locked=false
    await page.reload()
    await begin.click()
    const field=page.getByLabel(/Ange skäl/)
    await field.fill('för kort')
    const confirm=page.getByRole('button',{name:'Bekräfta återkallelse'})
    assert(await confirm.isDisabled())
    await field.fill('Felaktigt underlag för 2025')
    await confirm.click()
    await page.getByRole('alert').waitFor()
    assert.equal(await field.inputValue(),'Felaktigt underlag för 2025')
    await Promise.all([page.waitForEvent('load'),confirm.click()])
    assert(revoked)
    assert.equal(calls,2)
    await page.getByRole('button',{name:'Läs om sidan'}).waitFor()
    assert.equal(await begin.count(),0)
    assert.deepEqual(errors,[])
    console.log('F77 OK',width)
    await page.close()
  }
} finally { await browser.close() }
