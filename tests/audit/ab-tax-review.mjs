// Isolated Swedish year-end UI. Exercise user decisions and the changed
// amounts returned by the proposal endpoint, with synthetic responses only.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
const { chromium } = createRequire(import.meta.url)('playwright')

const result = await build({
  bundle: true, minify: true, jsx: 'automatic', write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'isolated-ab',
    setup(builder) {
      builder.onResolve({ filter: /\/(DepreciationPanel|EfDeclarationSection|use-toast)$/ },
        ({ path }) => ({ path, namespace: 'stub' }))
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: 'export const EfDeclarationSection=()=>null,DepreciationPanel=()=>null,useToast=()=>({toast:()=>{}})',
      }))
    },
  }],
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import {DispositionsStep} from '@/components/bookkeeping/year-end/DispositionsStep'
    const review = {
      fields:{'7654':0}, enteredLoss:{}, fixed:{}, manual:[], taxAccountInterest:10000, impairment:40000,
      interestIncome:10000, interestExpense:3000000, interest:null, transition:0, warnings:[],
      problems:['Granska underlaget.'],
    }
    window.posts=[]
    window.fetch=async (url,options={})=>{
      const base='/api/bookkeeping/fiscal-periods/year/'
      if(!url.startsWith(base)||!url.endsWith('?company_id=buyer'))throw Error('Incorrect scope')
      if(options.method==='POST'){
        const body=JSON.parse(options.body)
        window.posts.push(body)
        if(url.includes('tax-declaration')){
          review.problems=[]
          review.manual=body.adjustments.map(a=>a.field_code)
          review.interest=body.answers[0].answer
          for(const row of body.adjustments)review.fields[row.field_code]=row.amount
          return Response.json({data:{project_id:'project'}})
        }
        if(body.expectedAmounts.bolagsskatt!==1648000){
          return Response.json({recalculated:{bolagsskatt:1648000}},{status:409})
        }
        return Response.json({data:{staged:{count:1}}})
      }
      const proposals=[
        {kind:'periodiseringsfond_avsattning',label:'Fond',amount:2000000,warnings:[],lines:[]},
        {kind:'bolagsskatt',label:'Bolagsskatt',amount:1236000,warnings:[],lines:[]},
      ]
      return Response.json({data:{entityType:'aktiebolag',taxReview:review,proposals,netResultBefore:5970000}})
    }
    createRoot(document.querySelector('main')).render(<DispositionsStep companyId="buyer" periodId="year"
        onBack={()=>{}} onContinue={()=>{window.continued=true}} />)
  ` },
})

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 }, locale: 'sv-SE' })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => { errors.push('Unexpected request'); return route.abort() })
  await page.setContent('<html lang="sv"><main></main></html>')
  await page.addScriptTag({ content: result.outputFiles[0].text })
  const commit = page.getByRole('button', { name: 'Spara valda dispositioner' })
  await page.getByText('Granska underlaget.').waitFor()
  assert.equal(await commit.isDisabled(), true)
  assert.equal(await page.getByLabel(/4.5c Övriga/).inputValue(), '')
  assert.equal(await page.getByLabel(/4.3b Ej/).inputValue(), '')
  await page.getByLabel(/4.5c Övriga/).fill('10000')
  await page.getByLabel(/4.3b Ej/).fill('40000')
  await page.getByLabel(/4.14a Tidigare/).fill('10000')
  await page.getByLabel(/4.14b Permanent/).fill('8000')
  await page.getByLabel(/4.14c Spärrat/).fill('2001')
  await page.getByText(/får tillsammans inte överstiga/).waitFor()
  await page.getByLabel(/4.14c Spärrat/).fill('2000')
  await page.getByLabel(/^Regel/).selectOption('simplified')
  await page.getByLabel(/Ingår bolaget/).selectOption('true')
  const allowance = page.getByLabel(/Bolagets avdragsutrymme/)
  assert.equal(await allowance.inputValue(), '')
  await allowance.fill('1000000')
  await page.getByLabel(/Hänvisning till beräkning/).fill('Fördelning enligt N9')
  await page.getByText(/medför 2000000 kr/).waitFor()
  await page.getByLabel(/Jag har stämt av N9/).check()
  await page.getByLabel(/Jag har kontrollerat beloppen/).check()
  await page.getByRole('button', { name:'Spara skatteunderlag' }).click()
  await page.getByText('Granska underlaget.').waitFor({ state: 'hidden' })
  const saved = await page.evaluate(() => window.posts[0])
  assert.deepEqual(Object.fromEntries(saved.adjustments.map(row => [row.field_code, row.amount])), {
    7754:10000,7652:40000,7763:10000,7671:8000,7672:2000,
  })
  assert.equal(saved.answers[0].answer.allowance, 1000000)
  assert.equal(saved.answers[0].answer.appendixReviewed, true)
  assert.equal(await page.locator('#accept-bolagsskatt').isDisabled(), true)
  await page.locator('#accept-periodiseringsfond_avsattning').click()
  await commit.click()
  await page.getByText('Kontrollera omräknade belopp').waitFor()
  assert.equal(await page.evaluate(() => Boolean(window.continued)), false)
  await page.getByRole('button', { name:'Bekräfta omräknade belopp' }).click()
  await page.waitForFunction(() => window.continued)
  const changed = await page.evaluate(() => window.posts[2])
  assert.deepEqual(changed.expectedAmounts, {bolagsskatt:1648000})
  assert.deepEqual(changed.items.map(item => item.kind), ['bolagsskatt'])
  assert.deepEqual(errors, [])
  console.log('AB review, grouped N9, locking and changed tax confirmed')
} finally {
  await browser.close()
}
