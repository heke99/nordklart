// CHROMIUM=/usr/bin/chromium node tests/audit/ef-form.mjs
// Real wizard controls with a deterministic HTTP fixture. The engine and the
// HTTP/MCP contract are covered in ef-declaration-preview.test.ts.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const bundle = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('../../', import.meta.url)), loader:'tsx',
    contents:`
      import { EfDeclarationSection } from '@/components/bookkeeping/year-end/EfDeclarationSection'
      import {createRoot} from 'react-dom/client'
      createRoot(document.querySelector('main')).render(<EfDeclarationSection companyId="c" fiscalPeriodId="p" bookedSurplus={0} fiscalYear={2025}/>)
    `,
  },
  define:{'process.env.NODE_ENV':'"production"'},
  bundle:true,write:false,jsx:'automatic',
})

const browser = await chromium.launch({executablePath:process.env.CHROMIUM})
try {
  for (const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:900}})
    page.setDefaultTimeout(15000)
    const requests=[]
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message))
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.pathname==='/') return route.fulfill({contentType:'text/html',body:'<main></main><script src="/fixture.js"></script>'})
      if(url.pathname==='/fixture.js') return route.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text})
      if(!url.pathname.endsWith('/p/ef-declaration')) return route.abort()
      const inputs=Object.fromEntries(url.searchParams)
      requests.push(inputs)
      if(inputs.pfondDesiredAmount==='-1') return route.fulfill({status:400,json:{error:'Ogiltigt belopp'}})
      return route.fulfill({json:{data:{
        draft:true,inputWarnings:['Kontrollera föregående NE'],bookedSurplus:100000,rutor:{R11:100000},balance:{B10:100000},
        scenario:{R34:Number(inputs.pfondDesiredAmount??0),R43:inputs.category?17500:null},
        items:inputs.category?[{kind:'egenavgifter',label:'Egenavgifter',ne_ruta:'R43',description:'Test',warnings:[]}]:[],
      }}})
    })
    await page.goto('http://ef.invalid/')
    await page.getByText('Kontrollera föregående NE').waitFor()
    await page.locator('#ef-category').selectOption('full')
    await page.locator('#ef-kapitalunderlag').fill('1000000')
    await page.locator('#ef-expansionsfondKapitalunderlag').fill('20000')
    await page.locator('#ef-pfondDesiredAmount').fill('30000')
    await page.getByText('R43 · Egenavgifter').waitFor()
    await page.locator('#ef-pensionDeduction').fill('10000')
    await page.locator('#ef-pensionTaxExempt').fill('5000')
    await page.locator('#ef-sicknessBenefit').fill('2000')
    await page.locator('#ef-lossUsedCapital').fill('0')
    await page.locator('#ef-lossUsedGeneral').fill('0')
    await page.reload()
    await page.getByText('R43 · Egenavgifter').waitFor()
    assert.equal(await page.locator('#ef-pfondDesiredAmount').inputValue(),'30000')
    assert.deepEqual(requests.at(-1),{company_id:'c',category:'full',kapitalunderlag:'1000000',expansionsfondKapitalunderlag:'20000',pfondDesiredAmount:'30000',pensionDeduction:'10000',pensionTaxExempt:'5000',sicknessBenefit:'2000',lossUsedCapital:'0',lossUsedGeneral:'0'})
    await page.locator('summary').click()
    await page.getByText('B10',{exact:true}).waitFor()
    assert.equal(await page.locator('a').count(),0)
    await page.locator('#ef-pfondDesiredAmount').fill('-1')
    await page.getByText('Ogiltigt belopp').waitFor()
    assert.equal(await page.getByText('R43 · Egenavgifter').count(),0)
    assert.deepEqual(errors,[])
    console.log('B6 UI OK',width)
    await page.close()
  }
} finally {
  await browser.close()
}
