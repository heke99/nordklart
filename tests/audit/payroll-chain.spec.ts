// node node_modules/.bin/vitest run --config tests/audit/payroll-chain.vitest.ts
// All HTTP and database operations are local fixtures. Never submit the generated files.
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { createMockRouteParams, createQueuedMockSupabase } from '@/tests/helpers'
import { generateAgiDeclaration } from '@/lib/salary/agi/generate-declaration'
import { toBookingEmployee } from '@/lib/salary/booking-employee'
import { generateTaxDeadlinesForUser } from '@/lib/tax/deadline-generator'
import { buildPayrollInputs } from '@/lib/salary/salary-entries'
import { GET as status } from '@/app/api/skatteverket/tax-payments/[period]/route'
import { GET as download } from '@/app/api/skatteverket/tax-payments/[period]/payment-file/route'

vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/events', () => ({ eventBus: { emit: vi.fn() } }))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: (...args: unknown[]) => unknown) =>
    (req: Request, params: unknown) => handler(req, { companyId: 'company', supabase: db.supabase }, params),
}))

const db = createQueuedMockSupabase()
let browser: Browser
let script: string
beforeAll(async () => {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client'
      import Page from '@/app/(dashboard)/salary/runs/[id]/page'
      createRoot(document.querySelector('main')).render(<Page params={Promise.resolve({id:'run'})} />)
    ` },
    plugins: [{ name: 'local', setup(builder) {
      builder.onResolve({filter: /^(next\/(navigation|link)|.*\/(use-can-write|use-toast|AGIPanel|PaymentFilePanel|TaxTableStatus))$/},
        ({path}) => ({path, namespace:'fixture'}))
      builder.onLoad({filter: /.*/, namespace:'fixture'}, () => ({contents:`
        export const useRouter=()=>({}), useToast=()=>({toast:()=>{}}), useCanWrite=()=>({canWrite:true})
        export default ({children})=>children
        export const PaymentFilePanel=()=>null, TaxTableStatus=()=>null, AGIPanel=()=>null
      `}))
    }}],
    define: {'process.env.NODE_ENV':'"production"'}, bundle:true, jsx:'automatic', write:false,
  })
  script = bundle.outputFiles[0].text
  browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
})
afterAll(async () => browser?.close())

it.each([
  ['2026-01-23', null, null, 6300, 6598, '2026-02-11', '2026-02-12', true],
  ['2026-01-23', 6100, null, 6100, 6598, '2026-02-11', '2026-02-12', true],
  ['2026-01-23', null, 6500, 6300, 6500, '2026-02-11', '2026-02-12', true],
  ['2026-01-23', 6100, 6500, 6100, 6500, '2026-02-11', '2026-02-12', true],
  ['2026-11-25', 6100, 6500, 6100, 6500, '2026-12-11', '2026-12-14', false],
  ['2026-12-23', 6100, 6500, 6100, 6500, '2027-01-15', '2027-01-18', false],
] as const)('F100/F101/L1 paid %s, tax=%s fees=%s', async (paid, tax, fee, expectedTax, expectedFee, planned, due, allowed) => {
  const period = paid.slice(0,7)
  const month = Number(paid.slice(5,7))
  const row = {
    employee_id:'10000000-0000-4000-8000-000000000001', gross_salary:21000, net_salary:14700,
    tax_withheld:6300, tax_withheld_override:tax, avgifter_basis:21000, avgifter_amount:6598.2,
    avgifter_rate:.3142, avgifter_amount_override:fee, vacation_accrual:0, vacation_accrual_avgifter:0,
    line_items:[], line_count:[{count:0}],
    employee:{personnummer:'199001019802', first_name:'Test', last_name:'Test', employment_type:'employee', specification_number:1, f_skatt_status:'a_skatt'},
  }
  const run = { id:'run',status:'booked',payment_date:paid,period_year:month===1?2025:2026,period_month:month===1?12:month,
    voucher_series:'L',total_gross:21000,total_tax:6300,total_net:14700,total_avgifter:6598.2,total_vacation_accrual:0 }
  const company = { name:'AB',org_number:'556123-4567',phone:'0701234567',email:'test@example.com' }
  const {salaryInput,avgifterInput}=buildPayrollInputs({...run,employees:[toBookingEmployee(row)]},'fy')
  const lines=[...salaryInput.lines,...avgifterInput!.lines]
  expect(Object.fromEntries(lines.map(l=>[l.account_number,l.credit_amount-l.debit_amount])))
    .toMatchObject({'2710':expectedTax,'2731':expectedFee,'1930':21000-expectedTax})
  const insert = vi.fn()
  const modifyDeclaration = vi.fn()
  let otherRun = false
  let previousDeclaration = false
  const payroll = {
    from(table:string) {
      let writing = false
      return {
        select(){return this},limit(){return this},eq(){return this},in(){return this},gte(){return this},lte(){return this},
        insert(payload: unknown){insert(payload);writing=true;return this},update(){if(table==='agi_declarations') modifyDeclaration();writing=true;return this},
        maybeSingle:async()=>({data:table==='agi_declarations' && previousDeclaration
          ? {id:'other-declaration',salary_run_id:'other',status:'generated'} : null}),
        single:async()=>({data:writing?{id:'saved'}:table==='salary_runs'?run:company}),
        then(resolve:(value:unknown)=>void){resolve(table==='salary_absence_days'?{data:[],count:0}:table==='salary_runs'?(otherRun?{count:2,data:[run,{...run,id:'other'}]}:{count:1,data:[run]}):{data:[row],count:1})},
      }
    },
  }
  const generate = () => generateAgiDeclaration({supabase:payroll as never,companyId:'company',userId:'user',salaryRunId:'run',requestId:'local',userEmail:null,log:{child:()=>console} as never})
  if (month === 1 && tax === null && fee === null) {
    // Either an existing AGI or two payment runs must prevent replacement.
    for (const existing of [true, false]) {
      previousDeclaration = existing
      otherRun = !existing
      expect(await generate()).toMatchObject({ok:false, status:409, code:'VALIDATION_ERROR'})
      expect(insert).not.toHaveBeenCalled()
      expect(modifyDeclaration).not.toHaveBeenCalled()
    }
    otherRun = false
  }
  const result = await generate()
  expect(result).toMatchObject({ok:true,periodYear:2026,periodMonth:month})
  const saved = insert.mock.calls[0][0]
  expect(saved).toMatchObject({period_year:2026,period_month:month,total_tax:expectedTax,total_avgifter:expectedFee})
  expect(saved.xml_content.split('faltkod="006">'+period.replace('-','')+'<').slice(1)).toHaveLength(2)
  expect(saved.xml_content).toContain('faltkod="497">'+expectedTax+'<')
  expect(saved.xml_content).toContain('faltkod="487">'+expectedFee+'<')
  const instant = new Date(paid+'T10:00:00Z')
  const rpc = vi.fn().mockResolvedValue({data:{created:1,deleted:0}})
  vi.useFakeTimers({toFake:['Date']})
  try {
    vi.setSystemTime(instant)
    await generateTaxDeadlinesForUser({rpc} as never,'company',{
      entity_type:'aktiebolag',moms_period:null,f_skatt:false,vat_registered:false,pays_salaries:true,fiscal_year_start_month:1,
    }, [2026,2027])
  } finally {vi.useRealTimers()}
  expect(rpc.mock.calls[0][1].p_rows).toContainEqual(expect.objectContaining({
    tax_deadline_type:'arbetsgivardeklaration',tax_period:period,due_date:due,
  }))
  const path = '/api/skatteverket/tax-payments/'+period
  async function invoke(file: boolean) {
    db.reset()
    db.enqueueMany([
      {data:{...saved,id:'saved',salary_runs:run,updated_at:'version'}},{data:[row],count:1},{data:[run],count:1},
      ...(file?[{data:company}]:[]),{data:{bankgiro:'991-2346',vat_base_over_40m:false}},{data:{id:'saved'}},
    ])
    vi.useFakeTimers({toFake:['Date']})
    try {
      vi.setSystemTime(instant)
      const res = await (file?download:status)(new Request('http://localhost'+path+(file?'/payment-file':'')),createMockRouteParams({period}))
      expect(res.status).toBe(file && !allowed ? 409 : 200)
      return res
    } finally {vi.useRealTimers()}
  }
  const view = await (await invoke(false)).json()
  expect(view.data).toMatchObject({paymentDate:planned,paymentDeadline:due,filingDeadline:due})
  const bytes = Buffer.from(await (await invoke(true)).arrayBuffer())
  if (allowed) {
    const [opening,payment,closing]=bytes.toString('latin1').split('\r\n')
    expect(opening.slice(44,50)).toBe('260211')
    expect(payment.slice(49,55)).toBe('260211')
    expect(Number(payment.slice(37,49))).toBe((expectedTax+expectedFee)*100)
    expect(closing.slice(20,32)).toBe(payment.slice(37,49))
  }
  const page=await browser.newPage({viewport:{width:390,height:844}})
  try {
    page.setDefaultTimeout(10000)
    await page.clock.setFixedTime(instant)
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url())
      if(url.origin!=='http://localhost') return route.abort()
      if(url.pathname==='/') return route.fulfill({contentType:'text/html',body:'<main></main>'})
      if(url.pathname===path+'/payment-file') return route.fulfill({body:Buffer.from(await (await invoke(true)).arrayBuffer())})
      if(url.pathname===path) return route.fulfill({json:view})
      const data=url.pathname==='/api/salary/runs/run'?{...run,employees:[row],agi_generated_at:'2026-01-31'}:[]
      return route.fulfill({json:{data}})
    })
    await page.goto('http://localhost/')
    await page.addScriptTag({content:script})
    const button=page.getByRole('button',{name:'Ladda ner betalfil',exact:true})
    await page.getByText('Summa enligt AGI').waitFor()
    const content=(await page.locator('main').innerText()).replace(/\s/g,'')
    expect(content).toContain('Skatt'+expectedTax)
    expect(content).toContain('Avgifter(AGI)'+expectedFee)
    expect(content).toContain('SummaenligtAGI'+(expectedTax+expectedFee))
    expect(content).toContain('Sistadeklarationsdag:'+due)
    expect(content).toContain('senast:'+due)
    if (!allowed) {
      expect(content).toContain('LB-tjänstärstängd')
      expect(await button.count()).toBe(0)
      return
    }
    expect(content).toContain(planned)
    const [file]=await Promise.all([page.waitForEvent('download'),button.click()])
    expect(file.suggestedFilename()).toBe('bg_lb_skatt_2026-01.txt')
    expect((await readFile(await file.path())).equals(bytes)).toBe(true)
  } finally {await page.close()}
})
