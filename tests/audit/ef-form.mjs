// Real NE computation on synthetic account sums. HTTP and database adapters are local fixtures.
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const bundle = await build({
  stdin: {
    resolveDir: fileURLToPath(new URL('../../', import.meta.url)), loader:'tsx',
    contents:`
      import { EfDeclarationSection } from '@/components/bookkeeping/year-end/EfDeclarationSection'
      import {createRoot} from 'react-dom/client'
      createRoot(document.querySelector('main')).render(<EfDeclarationSection companyId="c" fiscalPeriodId="p" periodStart="2025-01-01" periodEnd="2025-12-31" fiscalYear={2025}/>)
    `,
  },
  define:{'process.env.NODE_ENV':'"production"'},
  bundle:true,write:false,jsx:'automatic',
})

const engine = await build({
  stdin: {resolveDir: fileURLToPath(new URL('../../', import.meta.url)), loader:'ts', contents:`
    export { computeEfDeclarationPreview } from '@/lib/bokslut/enskild-firma/ef-declaration-preview'
    export { efQueryInput } from '@/lib/bokslut/enskild-firma/ef-input'
  `},
  bundle:true,platform:'node',conditions:['react-server'],format:'cjs',write:false,
})
const api = {}
new Function('module','require',engine.outputFiles[0].text)(api,createRequire(import.meta.url))
let profit = 100000
const db = {
  from(table) {
    return {
      select(){return this},eq(){return this},order(){return this},range(){return {data:[],count:0,error:null}},
      single(){return {data:table==='fiscal_periods'
        ?{id:'p',name:'2025',period_start:'2025-01-01',period_end:'2025-12-31',is_closed:true}
        :{company_name:'Prov',entity_type:'enskild_firma',vat_registered:true}}},
    }
  },
  rpc(name,args) {
    assert.equal(name,'account_period_sums')
    assert.equal(args.p_fiscal_period_id,'p')
    assert.equal(args.p_company_id,'c')
    return {data:[
      {account_number:'1930',debit:profit,credit:0},
      {account_number:'3001',debit:0,credit:profit},
    ]}
  },
}

const browser = await chromium.launch({executablePath:process.env.CHROMIUM})
try {
  for (const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:900}})
    page.setDefaultTimeout(60000)
    let changedDate=false
    const requests=[]
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message))
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url())
      if(url.pathname==='/') return route.fulfill({contentType:'text/html',body:'<main></main><script src="/fixture.js"></script>'})
      if(url.pathname==='/fixture.js') return route.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text})
      if(!url.pathname.endsWith('/p/ef-declaration')) return route.abort()
      const inputs=Object.fromEntries(url.searchParams)
      requests.push(inputs)
      const parsed = api.exports.efQueryInput(url.searchParams)
      if(!parsed) return route.fulfill({status:400,json:{error:'Ogiltigt belopp'}})
      const data = await api.exports.computeEfDeclarationPreview(db,'c','p',parsed)
      assert.equal(data.taxAnalysis.blockerCount > 0,true)
      if(changedDate) data.fiscalPeriod.period_start='2025-02-01'
      return route.fulfill({json:{data}})
    })
    await page.goto('http://ef.invalid/')
    // B7, SKV 306 edition 18, NE p. 2. Compare the downloaded rows, not
    // just the JSON rendered by the preview. Profit comes from the ledger.
    const workingCopy = page.getByRole('button',{name:'Hämta NE-arbetskopia (.txt)'})
    async function checkRows(expected) {
      const [download] = await Promise.all([page.waitForEvent('download'),workingCopy.click()])
      const rows = (await readFile(await download.path(),'utf8')).split(/\r?\n/)
      for (const [row,amount] of Object.entries(expected)) {
        assert.deepEqual(rows.filter(line=>line.startsWith(row+'\t')), [row+'\t'+amount])
      }
    }
    await page.getByText('Bokfört resultat R11').waitFor()
    assert.equal(await workingCopy.count(),0)
    await page.locator('#ef-category').selectOption('full')
    await page.locator('#ef-pfondDesiredAmount').fill('50000')
    await checkRows({R11:100000,R34:30000,R42:70000,R43:17500,R47:52500})
    profit = 10000
    await page.locator('#ef-pfondDesiredAmount').fill('')
    await page.locator('#ef-kapitalunderlag').fill('1000000')
    await page.locator('#ef-expansionsfondDesiredChange').fill('50000')
    await page.locator('#ef-expansionsfondKapitalunderlag').fill('1000000')
    await checkRows({R11:10000,R30:0,R35:10000,R36:10000,R43:0,R47:0})
    await page.locator('#ef-positiveAllocationDesired').fill('85500')
    await checkRows({R11:10000,R30:10000,R35:0,R36:0,R43:0,R47:0})
    await page.locator('#ef-positiveAllocationDesired').fill('')
    await page.locator('#ef-kapitalunderlag').fill('-1000000')
    await page.locator('#ef-expansionsfondExistingBalance').fill('5000')
    await page.locator('#ef-expansionsfondDesiredChange').fill('-5000')
    await checkRows({R11:10000,R30:0,R31:29600,R33:39600,R37:5000,R42:44600,R43:11150,R47:33450})
    profit = 100000
    await page.evaluate(()=>localStorage.removeItem('ef-declaration-overrides:p'))
    await page.reload()
    await page.getByText('Bokfört resultat R11').waitFor()
    await page.locator('#ef-category').selectOption('full')
    await page.locator('#ef-kapitalunderlag').fill('1000000')
    await page.locator('#ef-expansionsfondKapitalunderlag').fill('20000')
    await page.locator('#ef-pfondDesiredAmount').fill('30000')
    await page.getByText('R43 · Egenavgifter').waitFor()
    await page.locator('#ef-pensionIncomeBasis').fill('40000')
    await page.locator('#ef-pensionDeduction').fill('10000')
    await page.locator('#ef-pensionTaxExempt').fill('5000')
    await page.locator('#ef-sicknessBenefit').fill('2000')
    await page.locator('#ef-lossUsedCapital').fill('0')
    await page.locator('#ef-lossUsedGeneral').fill('0')
    await page.reload()
    await page.getByText('R43 · Egenavgifter').waitFor()
    assert.equal(await page.locator('#ef-pfondDesiredAmount').inputValue(),'30000')
    assert.deepEqual(requests.at(-1),{company_id:'c',category:'full',kapitalunderlag:'1000000',expansionsfondKapitalunderlag:'20000',pfondDesiredAmount:'30000',pensionIncomeBasis:'40000',pensionDeduction:'10000',pensionTaxExempt:'5000',sicknessBenefit:'2000',lossUsedCapital:'0',lossUsedGeneral:'0'})
    await page.locator('summary').click()
    await page.getByText('B10',{exact:true}).waitFor()
    assert.equal(await page.locator('a').count(),0)
    const button = page.getByRole('button',{name:'Hämta NE-arbetskopia (.txt)'})
    const [download] = await Promise.all([page.waitForEvent('download'),button.click()])
    assert.equal(download.suggestedFilename(),'NE-arbetskopia-2025-01-01-2025-12-31.txt')
    const copy = await readFile(await download.path(),'utf8')
    for (const text of ['FÅR INTE LÄMNAS IN','R11\t100000','B10\t100000','R34\t30000','R39\t1213','R42\t58787','R43\t14696','R47\t46091','R48\t0','R12–R48 kräver','Kvar att spara till nästa år\t79600']) {
      assert.ok(copy.includes(text),text+' missing in '+copy)
    }
    await page.locator('#ef-savedAllocation').fill('2500')
    await page.locator('#ef-positiveAllocationDesired').fill('5000')
    await page.reload()
    const remaining = page.locator('dl div').filter({has:page.getByText('Kvar att spara till nästa år',{exact:true})})
    await remaining.waitFor()
    assert.match((await remaining.locator('dd').innerText()).replace(/\s/g,''),/^77100/)
    const [saved] = await Promise.all([page.waitForEvent('download'),button.click()])
    const savedCopy = await readFile(await saved.path(),'utf8')
    for (const text of ['FÅR INTE LÄMNAS IN','R30\t5000','Sparat vid årets ingång\t2500','Kvar att spara till nästa år\t77100']) {
      assert.ok(savedCopy.includes(text),text)
    }
    for(const key of ['savedAllocation','positiveAllocationDesired'])await page.locator('#ef-'+key).fill('')
    await page.locator('#ef-depositType').selectOption('author')
    await page.locator('#ef-r28').fill('30000')
    await page.locator('#ef-depositSurplus').fill('59999')
    await page.getByText('R28 överstiger gränsen på 29000 kr').waitFor()
    assert.equal(await button.count(),0)
    await page.locator('#ef-depositSurplus').fill('60000')
    await page.locator('#ef-authorIncome').fill('29999')
    await page.getByText('R28 överstiger angiven upphovsmannaintäkt på 29999 kr').waitFor()
    assert.equal(await button.count(),0)
    await page.locator('#ef-authorIncome').fill('30000')
    await page.locator('#ef-priorAuthorIncome').fill('20001')
    await page.locator('#ef-earlierAuthorIncome').fill('20001')
    await page.getByText('R28 kräver att upphovsmannaintäkten ökat').waitFor()
    assert.equal(await button.count(),0)
    await page.locator('#ef-earlierAuthorIncome').fill('20000')
    await page.locator('#ef-lossCapitalBasis').fill('1000')
    await page.getByText('R46 avviker från utnyttjat underskott').waitFor()
    assert.equal(await button.count(),0)
    await page.locator('#ef-lossCapitalBasis').fill('0')
    await page.reload()
    await button.waitFor()
    const [checked] = await Promise.all([page.waitForEvent('download'),button.click()])
    const withBasis = await readFile(await checked.path(),'utf8')
    for (const text of ['FÅR INTE LÄMNAS IN','R28\t30000','R29\t70000','två beskattningsår tillbaka (R28)\t20000','fotografiska verk (R28)\t30000','(R28)\t60000','före eventuell kvotering)\t0']) {
      assert.ok(withBasis.includes(text),text)
    }
    for (const key of ['r28','depositSurplus','authorIncome','priorAuthorIncome','earlierAuthorIncome','lossCapitalBasis']) await page.locator('#ef-'+key).fill('')
    await page.locator('#ef-depositType').selectOption('')

    await page.locator('#ef-r20').fill('-2000')
    await page.locator('#ef-r24').fill('500')
    await page.reload()
    await page.getByText(/R47 → 10.1/).waitFor()
    const [adjusted] = await Promise.all([page.waitForEvent('download'),button.click()])
    const revised = await readFile(await adjusted.path(),'utf8')
    for (const text of ['R17\t100000','R21\t98000','R24\t500','R29\t97500','R47 → 10.1']) assert.ok(revised.includes(text),text)
    await page.locator('#ef-adjustmentsBeforeAllocation').fill('-2500')
    await page.getByText(/undvika dubbelräkning/).waitFor()
    assert.equal(await button.count(),0)
    for (const key of ['adjustmentsBeforeAllocation','r20','r24']) await page.locator('#ef-'+key).fill('')
    await page.locator('#ef-pfondOpening2019').fill('10000')
    await page.getByText('Fyll i kvarvarande saldo').waitFor()
    assert.equal(await button.count(),0)
    for(const [year,amount] of Object.entries({2020:0,2021:5000,2022:10000,2023:0,2024:2000})){
      await page.locator('#ef-pfondOpening'+year).fill(String(amount))
    }
    await page.locator('#ef-pfondReversal').fill('17000')
    await page.reload()
    await page.getByText('R32 · Periodiseringsfond 2022').waitFor()
    const [updated] = await Promise.all([page.waitForEvent('download'),button.click()])
    const withHistory = await readFile(await updated.path(),'utf8')
    for (const text of ['R32\t17000','R33\t117000','2019\t10000','Kvar 8000 kr.']) assert.ok(withHistory.includes(text),text)
    await page.locator('#ef-pfondReversal').fill('0')
    await page.getByText('Kontrollera R32. Minst').waitFor()
    assert.equal(await button.count(),0)
    await page.locator('#ef-pfondReversal').fill('17000')
    await page.locator('#ef-pensionIncomeBasis').fill('10000')
    await page.getByText('R38 överstiger 35 procent').waitFor()
    assert.equal(await button.count(),0)
    await page.locator('#ef-pfondDesiredAmount').fill('-1')
    await page.getByText('Ogiltigt belopp').waitFor()
    assert.equal(await page.getByText('R43 · Egenavgifter').count(),0)
    assert.equal(await button.count(),0)
    changedDate=true
    await page.locator('#ef-pfondDesiredAmount').fill('0')
    await page.getByText('Räkenskapsåret har ändrats. Läs in bokslutet igen.').waitFor()
    assert.equal(await button.count(),0)
    assert.equal(await page.getByText('Bokfört resultat R11').count(),0)
    assert.deepEqual(errors,[])
    console.log('B6 UI OK',width)
    await page.close()
  }
} finally {
  await browser.close()
}
