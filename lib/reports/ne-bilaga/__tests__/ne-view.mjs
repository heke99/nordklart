// Run from the repo root with node. Browser and API responses stay local.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')

const bundle = await build({
  bundle:true, jsx:'automatic', write:false, define:{'process.env.NODE_ENV':'"production"'},
  stdin:{ resolveDir:process.cwd(),loader:'tsx', contents:`
    import {createRoot} from 'react-dom/client'
    import {NEDeclarationView} from '@/components/reports/NEDeclarationView'
    const root = createRoot(document.querySelector('main'))
    window.show = id => root.render(<NEDeclarationView periodId={id}/>)
    window.show('2025')
  ` },
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  for (const width of [390,1280]) {
    const page = await browser.newPage({viewport:{width,height:900},locale:'sv-SE'})
    page.setDefaultTimeout(20000)
    page.on('pageerror', err => console.error(err.message))
    const rows = Object.fromEntries(Array.from({length:11},(_,i)=>['R'+(i+1),0]))
    const data = {
      fiscalYear:{id:'2025',name:'2025',start:'2025-01-01',end:'2025-12-31',isClosed:true},companyInfo:{companyName:'Provfirma'},warnings:[],
      balance:{B9:0},completion:{input:{}},review:{companyId:'demo',basis:'synthetic',canWrite:true,blockers:['Testspärr']},
      taxAnalysis:{blockerCount:1,status:'blocked'},
      rutor:{...rows,R1:-30,R6:-20,R11:-10},
      breakdown:{
        R1:{ accounts:[{accountNumber:'3001',accountName:'Retur',amount:-30.25}] },
        R6:{ accounts:[{accountNumber:'5010',accountName:'Återbetalning',amount:-20.25}] },
      },
    }
    await page.route('**/*',route=>route.request().resourceType()==='document'
      ? route.fulfill({ contentType:'text/html',body:'<html lang="sv"><main></main></html>' })
      : route.fulfill({json:{data}}))
    await page.goto('http://localhost/preview')
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await page.getByRole('button',{name:'Hämta NE-bilaga'}).click()
    await page.getByText('Provfirma').waitFor()
    for (const row of ['R1','R6']) await page.getByRole('button',{name:'Konton för '+row}).click()
    const value = async label => (await page.getByText(label,{exact:true}).locator('xpath=ancestor::tr[1]/td[last()]')
      .innerText()).replace(/\s|kr/g,'').replaceAll('−','-')
    const result = {
      R1:await value('R1'), R6:await value('R6'), income:await value('Retur'), expense:await value('Återbetalning'),
      expenses:await value('Summa kostnader'), blocked:await page.getByRole('button',{name:'Ladda ner SRU-filer'}).isDisabled(),
    }
    const share = page.getByLabel(/Vems resultat redovisar du/)
    await share.selectOption('jointOnly')
    await page.getByText(/R11 från den gemensamma/).waitFor()
    assert.equal(await page.getByRole('button',{name:'Ladda ner SRU-utkast'}).count(),0)
    assert.equal(await page.getByRole('button',{name:'Konton för R1',exact:true}).count(),0)
    await share.selectOption('ownNEA')
    await page.getByRole('button',{name:'Konton för R1',exact:true}).waitFor()
    await page.evaluate(()=>window.show('2026'))
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    result.stale = await page.getByText('Provfirma').isVisible()
    assert.deepEqual(result,{R1:'-30',R6:'20',income:'-30,25',expense:'20,25',expenses:'20',blocked:true,stale:false})
    await page.getByRole('button',{name:'Hämta NE-bilaga'}).click()
    await page.getByText(/NE-underlaget för valt företag/).waitFor()
    assert.equal(await page.getByText('Provfirma').isVisible(),false)
    console.log('NE view OK',width)
    await page.close()
  }
} finally { await browser.close() }
