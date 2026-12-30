// Exercise the actual run view with controlled HTTP and stand-ins for unrelated panels.
import { build } from 'esbuild'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import {createRoot} from 'react-dom/client'
    import Page from '@/app/(dashboard)/salary/runs/[id]/page'
    createRoot(document.querySelector('main')).render(<Page params={Promise.resolve({id:'run'})} />)
  ` },
  plugins: [{ name: 'local', setup(builder) {
    builder.onResolve({filter: /^(next\/(navigation|link)|.*\/(use-can-write|use-toast|AGIPanel|PaymentFilePanel|TaxPaymentPanel|TaxTableStatus))$/},
      ({path}) => ({path, namespace:'fixture'}))
    builder.onLoad({filter: /.*/, namespace:'fixture'}, () => ({contents:`
      export const useRouter=()=>({}), useToast=()=>({toast:()=>{}}), useCanWrite=()=>({canWrite:true})
      export default ({children})=>children
      export const PaymentFilePanel=()=>null, TaxTableStatus=()=>null, TaxPaymentPanel=()=>'PAYMENT'
      export const AGIPanel=({readOnly})=>readOnly?'READONLY':'EDIT'
    `}))
  }}],
  define: {'process.env.NODE_ENV':'"production"'}, bundle:true, jsx:'automatic', write:false,
})
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  for (const state of ['multiple','incomplete','identity','specification','stale','truncated']) {
    const page = await browser.newPage({viewport:{width:390,height:844}})
    page.setDefaultTimeout(5000)
    page.on('pageerror', e => console.error(e.message))
    let repaired = false, first = true
    await page.route('**/*', async route => {
      const path = new URL(route.request().url()).pathname
      if (path === '/') return route.fulfill({contentType:'text/html',body:'<main></main>'})
      if (path.endsWith('/agi/xml')) {
        repaired = true
        return route.fulfill({contentType:'text/xml',body:'<local/>'})
      }
      if (path.includes('/tax-payments/')) return route.fulfill({status: repaired ? 200 : 409,json:{data:{salary_run_id:'run'}}})
      if (state==='truncated' && first && path.endsWith('/runs/run')) {
        first = false
        return route.fulfill({status:503,json:{error:'SALARY_ROSTER_INCOMPLETE'}})
      }
      const data = path.endsWith('/runs/run') ? {
        id:'run',employees:[{employee_id:'emp',gross_salary:20000,net_salary:16000,tax_withheld:4000,avgifter_rate:0.3142,avgifter_amount:6284}],
        status:'booked', payment_date:'2026-04-04', period_year:2026, period_month:3, total_gross:20000,
        agi_generated_at:state==='stale'?'2026-05-01':null,
        monthReview:state==='stale'?null:{state:state==='truncated'?'incomplete':state,runs:2,people:1,excluded:0,differences:1,gross:40000,net:32500,totalTax:7500,totalAvgifterAmount:8324},
      } : []
      return route.fulfill({json:{data}})
    })
    await page.goto('http://localhost/')
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await page.getByRole('alert').waitFor()
    if (state==='truncated') {
      assert.match(await page.locator('main').innerText(),/Hela löneunderlaget/)
      assert.doesNotMatch(await page.locator('main').innerText(),/PAYMENT|EDIT|READONLY/)
      await page.getByRole('button',{name:'Försök igen'}).click()
      await page.getByText('READONLY',{exact:false}).first().waitFor()
    }
    const content = await page.locator('main').innerText()
    assert.match(content,/READONLY/)
    assert.doesNotMatch(content,/PAYMENT/)
    const button = page.getByRole('button',{name:'Ladda ner AGI-fil (XML)'})
    if (state==='stale') {
      const download = page.waitForEvent('download')
      await button.click()
      assert.equal((await download).suggestedFilename(),'AGI_202604.xml')
      await page.getByText('PAYMENT',{exact:false}).first().waitFor()
      assert.match(await page.locator('main').innerText(),/EDIT/)
    } else {
      assert.equal(await button.count(),0)
      assert.match(content,/2026-04/)
      if (state==='specification') assert.match(content,/ruta 570/)
      if (state==='multiple') {
        assert.match(content,/hela kronor per mottagare/)
        assert.match(content,/Ungdomsavgiften avviker/)
        assert.match(content,/8\s324/)
      }
    }
    await page.close()
    console.log(state, 'ok')
  }
} finally { await browser.close() }
