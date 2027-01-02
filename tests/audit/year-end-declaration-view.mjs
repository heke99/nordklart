// Isolated UI test with synthetic report responses. No service login or submission.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
const { chromium } = createRequire(import.meta.url)('playwright')
const bundle = await build({
  bundle: true, minify: true, jsx: 'automatic', write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'local-year-end-reports',
    setup(builder) {
      builder.onResolve({ filter: /^(next\/(navigation|link|dynamic)|@\/components\/reports\/views)$/ },
        ({ path }) => ({ path, namespace: 'stub' }))
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({
        resolveDir: process.cwd(), loader: 'tsx',
        contents: path === 'next/dynamic'
          ? "import {lazy} from 'react';export default load => lazy(async()=>({default:await load()}))"
          : `
            export const useSearchParams = () => new URLSearchParams('company_id=buyer&period=year')
            export default ({href,children})=><a href={href}>{children}</a>
            export const IncomeStatementView = () => null
            export {IncomeStatementView as BalanceSheetView, IncomeStatementView as GeneralLedgerView}
          `,
      }))
    },
  }],
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import Page from '@/app/(dashboard)/bookkeeping/year-end/reports/page'
    import {NEDeclarationView} from '@/components/reports/NEDeclarationView'
    import {completeNE} from '@/lib/reports/ne-bilaga/completion'
    const rows = Array.from({length:11}, (_,i) => 'R'+(i+1))
    const balance = Object.fromEntries(Array.from({length:16}, (_,i) => ['B'+(i+1),0]))
    let saved = {}
    let approved = false
    window.requests = []
    window.posts = []
    window.fetch = async (url, options={}) => {
      window.requests.push(url)
      if (url.startsWith('/api/bookkeeping/')) return Response.json({
        entityType:window.entityType, periods:[{company_id:'buyer',id:'year',name:'2026',is_closed:true}]
      })
      if (window.conflict) return Response.json({message:'Bokföringen har ändrats.'},{status:409})
      if (url.includes('format=sru')) {
        if (window.delayDownload) await new Promise(resolve=>window.releaseDownload=resolve)
        if (window.returnZip) return new Response('synthetic',{headers:{'Content-Type':'application/zip'}})
        return Response.json({validation:{errors:['Kontrollera postort.']}}, {status:422})
      }
      if (options.method==='POST') {
        const post = JSON.parse(options.body)
        window.posts.push(post)
        if(window.failSave) return Response.json({message:'Sparandet misslyckades.'},{status:503})
        saved = post.input
        approved = post.approve
      }
      const year = window.year || '2026'
      const data = {
        fiscalYear:{id:window.wrongPeriod?'other':'year',name:year,start:year+'-01-01',end:year+'-12-31',isClosed:true},
        companyInfo:{companyName:'Prov'}, warnings:[],
        taxAnalysis:{blockerCount:window.blocked ? 1 : 0}, totals:{}, ink2r:{},
        ink2s:{'7670':500,'7672':250},ink2:{'7104':500,'7114':250},
        rutor:{...Object.fromEntries(rows.map(row=>[row,0])),R1:10000,R11:10000},balance:{...balance,B9:10000,B10:10000},
        breakdown:Object.fromEntries(rows.map(row=>[row,{accounts:[],total:0}]))
      }
      if (url.startsWith('/api/reports/ne-bilaga')) {
        data.completion=completeNE(data,saved)
        data.review={companyId:window.wrongCompany?'other':'buyer',canWrite:!window.readOnly,
          basis:window.basis||'basis-1',reviewId:approved?'review-1':null,
          stale:!!window.stale,approved,blockers:window.ledgerBlock?['Kontrollera saldon.']:[]}
        data.taxAnalysis.blockerCount=approved&&!window.blocked?0:1
      }
      return Response.json({data})
    }
    const root=createRoot(document.getElementById('root'))
    window.showNE = company => root.render(<NEDeclarationView companyId={company} periodId="year"/>)
    root.render(<Page/>)
  ` },
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  for (const [entityType, blocked] of [['aktiebolag', false], ['aktiebolag', true], ['enskild_firma', true], ['enskild_firma', false]]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 840 } })
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', err => errors.push(err.message))
    const ab = entityType === 'aktiebolag'
    await page.setContent('<div id="root"></div>')
    await page.evaluate(props => Object.assign(window,props) && true, {entityType, blocked})
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    const button = name => page.getByRole('button', {name,exact:true})
    await button(ab ? 'INK2' : 'NE-underlag').click()
    assert.equal(await button(ab ? 'NE-underlag' : 'INK2').count(), 0)
    await button(ab ? 'Hämta INK2' : 'Hämta NE-bilaga').click()
    const download = button(ab ? 'Ladda ner SRU-filer' : 'Ladda ner SRU-utkast')
    await download.waitFor()
    if (ab) {
      assert.match(await page.getByRole('row').filter({hasText:'INK2 1.2'}).innerText(), /250/)
      assert.match(await page.getByRole('row').filter({hasText:'INK2 1.1'}).innerText(), /500/)
      assert.equal(await page.locator('a[href="https://www.skatteverket.se/filoverforing"]').count(),1)
    } else {
      await page.getByText('Lämna inte in utkastet.').waitFor()
      await page.getByText('Balansräkning B1–B16').waitFor()
    }
    assert.equal(await download.isDisabled(), ab && blocked)
    const endpoint = '/api/reports/' + (ab ? 'ink2' : 'ne-bilaga') + '?period_id=year&company_id=buyer'
    const requests = ['/api/bookkeeping/fiscal-periods?company_id=buyer', endpoint]
    if (!(ab && blocked)) {
      await download.click()
      await page.getByText('Kontrollera postort.').waitFor()
      requests.push(endpoint + '&format=sru' + (ab ? '' : '&allow_draft=1'))
    }
    assert.deepEqual(await page.evaluate(() => window.requests), requests)
    if (!ab && !blocked) await checkNE(page, button, endpoint)
    assert.deepEqual(errors, [])
    await page.close()
    console.log('OK',entityType,blocked ? 'blocked' : 'ready')
  }
} finally {
  await browser.close()
}

async function checkNE(page, button, endpoint) {
  const approval = page.getByRole('checkbox', {name:/Jag har granskat/})
  const save = button('Spara utkast')
  const approve = button('Spara granskad NE-bilaga')
  const download = button('Ladda ner SRU-filer')
  const reload = button('Läs in på nytt')
  const field = name => page.locator('#ne-' + name)
  const set = values => page.evaluate(values => { Object.assign(window, values) }, values)
  assert.ok(await download.isDisabled())
  assert.equal(await field('replacementFunds').count(),0)
  await page.getByLabel('Verksamhetens art').fill('Måleri')
  await field('R13').fill('1,5')
  assert.ok(await save.isDisabled())
  assert.equal(await field('R13').getAttribute('aria-invalid'),'true')
  await field('R13').fill('200')
  await field('R20').fill('-100')
  await set({failSave:true})
  await save.click()
  await page.getByText('Sparandet misslyckades.').waitFor()
  assert.equal(await field('R13').inputValue(),'200')
  await set({failSave:false})
  await save.click()
  await page.getByText('Utkastet är sparat.').waitFor()
  assert.deepEqual(await page.evaluate(()=>window.posts.at(-1)), {
    input:{businessDescription:'Måleri',R13:200,R20:-100,reviewed:false},basis:'basis-1',approve:false,
  })
  await reload.click()
  await page.getByText('Utkastet är sparat.').waitFor({state:'hidden'})
  assert.equal(await field('R20').inputValue(),'-100')
  await page.getByLabel('Avgiftskategori').selectOption('full')
  for (const question of [/Bedriver du/,/Har du tillämpat/,/Har en uppdragstagare/,/Har verksamheten/,/Har du dragit av/]) {
    await page.getByLabel(question).selectOption('no')
  }
  await approval.check()
  assert.ok(await approve.isDisabled(), 'Unanswered capital fields cannot be treated as zero')
  for (const key of ['allocationCapital','savedAllocation','reserveOpening','expansionOpening','employerPaidIncome']) {
    await field(key).fill('0')
  }
  assert.ok(!await approval.isChecked())
  assert.equal((await page.locator('output[aria-label="R47"]').innerText()).replace(/\s/g,''),'7575kr')
  await approval.check()
  await approve.click()
  await page.getByText('Granskningen är sparad.').waitFor()
  assert.deepEqual(await page.evaluate(()=>window.posts.at(-1)), {
    input:{businessDescription:'Måleri', R13:200,R20:-100,category:'full',outsideEEA:false,simplified:false,
      assisted:false,ceased:false,leasedCar:false,allocationCapital:0,savedAllocation:0,reserveOpening:0,employerPaidIncome:0,
      expansionOpening:0,reviewed:true},basis:'basis-1',approve:true,
  })
  assert.equal(await page.locator('a[href="https://www.skatteverket.se/filoverforing"]').count(),1)
  await set({returnZip:true})
  const file = page.waitForEvent('download')
  await download.click()
  assert.equal((await file).suggestedFilename(),'NE_SRU_2026.zip')
  assert.equal(await page.evaluate(()=>window.requests.at(-1)),endpoint+'&format=sru&review_id=review-1')
  await field('R13').fill('600')
  assert.ok(await download.isDisabled())
  assert.ok(!await approval.isChecked())
  await approval.check()
  await set({conflict:true})
  await approve.click()
  await page.getByText('Bokföringen har ändrats.').waitFor()
  assert.ok(await save.isDisabled())
  assert.ok(await download.isDisabled())
  await set({conflict:false,basis:'basis-2'})
  await button('Hämta ändrat underlag').click()
  await button('Hämta ändrat underlag').waitFor({state:'hidden'})
  assert.equal(await field('R13').inputValue(),'600')
  assert.ok(!await approval.isChecked())
  await approval.check()
  await approve.click()
  await page.getByText('Granskningen är sparad.').waitFor()
  assert.equal(await page.evaluate(()=>window.posts.at(-1).basis),'basis-2')
  await set({conflict:true})
  await download.click()
  await page.getByText('Bokföringen har ändrats.').waitFor()
  assert.ok(await download.isDisabled())
  await set({conflict:false,stale:true,year:'2025'})
  await reload.click()
  await field('replacementFunds').waitFor()
  assert.ok(await download.isDisabled())
  assert.ok(!await approval.isChecked())
  await set({stale:false,readOnly:true,year:'2026'})
  await reload.click()
  await page.getByText(/Du har läsbehörighet/).waitFor()
  assert.ok(await approval.isDisabled())
  assert.ok(await download.isDisabled())
  await set({readOnly:false,ledgerBlock:true})
  await reload.click()
  await page.getByText('Kontrollera saldon.').waitFor()
  assert.ok(await download.isDisabled())
  assert.ok(await approve.isDisabled())
  await set({ledgerBlock:false,delayDownload:true})
  await reload.click()
  await page.getByText('Kontrollera saldon.').waitFor({state:'hidden'})
  const files=[]
  page.on('download', file=>files.push(file.suggestedFilename()))
  await download.click()
  await page.waitForFunction(()=>window.releaseDownload)
  await page.evaluate(()=>window.showNE('other'))
  await button('Hämta NE-bilaga').waitFor()
  await page.evaluate(()=>window.releaseDownload())
  await button('Hämta NE-bilaga').click()
  await page.getByText(/kunde inte verifieras/).waitFor()
  assert.equal(await field('R13').count(),0)
  assert.deepEqual(files,[])
  await page.evaluate(()=>window.showNE('buyer'))
  await set({wrongPeriod:true})
  await button('Hämta NE-bilaga').click()
  await page.getByText(/kunde inte verifieras/).waitFor()
  assert.equal(await field('R13').count(),0)
}
