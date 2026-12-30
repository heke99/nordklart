import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../payroll-config', async (orig) => ({
  ...(await orig<typeof import('../payroll-config')>()),
  loadPayrollConfig: vi.fn().mockResolvedValue({
    configYear: 2026, avgifterTotal: 0.3142, avgifterReduced65plus: 0.1021, avgifterYouthRate: 0.2081,
    avgifterYouthSalaryCap: 25000, avgifterVaxaStodRate: 0.1021, avgifterVaxaStodCap: 35000,
    sjuklonRate: 0.8, karensavdragFactor: 0.2, prisbasbelopp: 59200,
  }),
}))
vi.mock('../calculation-engine', async (orig) => ({
  ...(await orig<typeof import('../calculation-engine')>()),
  calculateAvgifterRate: vi.fn(() => ({ rate: 0.3142, amount: 0, basis: 0, category: 'standard', steps: [] })),
}))

import { runSalaryCalculation } from '../run-calculation'
import { loadPayrollConfig } from '../payroll-config'

const COMPANY = 'c1'
const RUN = { id: 'run-1', company_id: COMPANY, status: 'draft', payment_date: '2026-03-25', period_year: 2026, period_month: 3 }

function employee(id: string, extra: Record<string, unknown> = {}) {
  return {
    id: `sre-${id}`, employee_id: id, hours_worked: null,
    employee: {
      id, first_name: 'Anna', last_name: id, salary_type: 'monthly', monthly_salary: 40000, employment_degree: 100,
      employment_type: 'employee', f_skatt_status: 'a_skatt', is_sidoinkomst: true, tax_table_number: null, tax_column: 1,
      jamkning_percentage: null, personnummer: 'x', vacation_rule: 'none', vacation_days_per_year: 25,
      semestertillagg_rate: 0, vaxa_stod_eligible: false, employment_start: '2025-01-01', employment_end: null, ...extra,
    },
    line_items: [{ item_type: 'monthly_salary', amount: 40000, is_taxable: true, is_avgift_basis: true, is_vacation_basis: true, is_gross_deduction: false, is_net_deduction: false }],
  }
}

function makeSupabase(tables: Record<string, unknown>, rpcResult: { data: unknown; error: unknown }) {
  const fromCalls: string[] = []
  const rpc = vi.fn().mockResolvedValue(rpcResult)
  const from = (table: string) => {
    fromCalls.push(table)
    const q: Record<string, unknown> = {}
    let rangeFrom = 0
    let history = false
    let month = false
    for (const m of ['select', 'eq', 'in', 'gte', 'lte', 'lt', 'or', 'order', 'not', 'is']) q[m] = () => q
    q.select = (fields: string) => {
      history = fields.includes('salary_runs!inner')
      month = history && fields.includes('avgifter_basis')
      return q
    }
    q.range = (a: number) => { rangeFrom = a; return q }
    q.single = async () => ({ data: tables[table], error: null })
    q.then = (resolve: (v: unknown) => void) => {
      if (month) return resolve({ data: tables.month ?? [], error: tables.monthError ?? null })
      if (history) return resolve({ data: tables.history ?? [], error: tables.historyError ?? null })
      resolve({ data: rangeFrom === 0 ? (Array.isArray(tables[table]) ? tables[table] : []) : [], error: null })
    }
    return q
  }
  return { client: { from, rpc } as never, rpc, fromCalls }
}

const log = { child: () => log, info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never

beforeEach(() => vi.clearAllMocks())

describe('runSalaryCalculation', () => {
  it('reads each input once for the whole run and writes everything in one RPC', async () => {
    const { client, rpc, fromCalls } = makeSupabase({
      salary_runs: RUN,
      salary_run_employees: [employee('e1'), employee('e2'), employee('e3')],
      shift_premium_rules: [],
      salary_absence_days: [{ employee_id: 'e2', absence_date: '2026-03-10', absence_type: 'sick', hours: 8 }],
      employee_benefits: [{ id: 'b1', employee_id: 'e3', benefit_type: 'car', description: 'Bilförmån', monthly_value: 4000 }],
    }, { data: { ...RUN, total_gross: 1 }, error: null })

    const result = await runSalaryCalculation({ supabase: client, companyId: COMPANY, salaryRunId: 'run-1', log, requestId: 'r' })

    expect(result.ok).toBe(true)
    // One absence query and one benefits query for three employees.
    expect(fromCalls.filter((t) => t === 'salary_absence_days')).toHaveLength(1)
    expect(fromCalls.filter((t) => t === 'employee_benefits')).toHaveLength(1)
    // No direct writes to line items or employee rows — only the RPC.
    expect(fromCalls).not.toContain('salary_line_items')
    expect(rpc).toHaveBeenCalledTimes(1)
    const [name, args] = rpc.mock.calls[0]
    expect(name).toBe('persist_salary_run_calculation')
    expect(args.p_employees).toHaveLength(3)
    const e2 = args.p_employees.find((e: { salary_run_employee_id: string }) => e.salary_run_employee_id === 'sre-e2')
    expect(e2.insert_lines.map((l: { item_type: string }) => l.item_type)).toContain('sick_karens')
    const e3 = args.p_employees.find((e: { salary_run_employee_id: string }) => e.salary_run_employee_id === 'sre-e3')
    expect(e3.insert_lines).toEqual(expect.arrayContaining([expect.objectContaining({ source_benefit_id: 'b1' })]))
    expect(args.p_totals.total_gross).toBeGreaterThan(0)
  })

  it('reports not_draft when the run changed status before the write', async () => {
    const { client } = makeSupabase({
      salary_runs: RUN,
      salary_run_employees: [employee('e1')],
      shift_premium_rules: [],
    }, { data: null, error: { code: '55000', message: 'not draft' } })

    const result = await runSalaryCalculation({ supabase: client, companyId: COMPANY, salaryRunId: 'run-1', log, requestId: 'r' })
    expect(result).toMatchObject({ ok: false, code: 'SALARY_RUN_CALCULATE_FAILED' })
  })
})

describe('L6–7 persistence of year totals', () => {
  it('refuses to write after a history error', async () => {
    const {client, rpc} = makeSupabase({
      salary_runs: RUN, salary_run_employees: [employee('e1')], historyError: {message:'failed'},
    }, {data: RUN, error:null})
    const result = await runSalaryCalculation({supabase:client,companyId:COMPANY,salaryRunId:RUN.id,log,requestId:'r'})
    expect(result).toMatchObject({ok:false,code:'DATABASE_ERROR'})
    expect(rpc).not.toHaveBeenCalled()
  })

  it('persists previous adjusted pay plus current pay', async () => {
    const {client,rpc} = makeSupabase({
      salary_runs:RUN, salary_run_employees:[employee('e1',{monthly_salary:21000})],
      history:[{employee_id:'e1',gross_salary:21000,tax_withheld:6300,tax_withheld_override:6100,net_salary:14700}],
    }, {data:RUN,error:null})
    const result = await runSalaryCalculation({supabase:client,companyId:COMPANY,salaryRunId:RUN.id,log,requestId:'r'})
    expect(result.ok).toBe(true)
    expect(rpc.mock.calls[0][1].p_employees[0].update).toMatchObject({ytd_gross:42000,ytd_net:29600,ytd_tax:12400})
  })

  it('rejects negative net after an excessive advance before writing', async () => {
    const row = employee('e1')
    row.line_items.push({...row.line_items[0],item_type:'net_deduction_advance',amount:50000,is_net_deduction:true})
    const {client,rpc} = makeSupabase({salary_runs:RUN,salary_run_employees:[row]},{data:RUN,error:null})
    const result = await runSalaryCalculation({supabase:client,companyId:COMPANY,salaryRunId:RUN.id,log,requestId:'r'})
    expect(result).toMatchObject({ok:false,code:'VALIDATION_ERROR'})
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('F27, F33, L5, L9 calendar to persisted pay', () => {
  it.each([
    ['sick',8,1,20224.62,2520],
    ['sick',8,2,20024.62,2520],
    ['unpaid_leave',8,1,20000,2400],
    ['unpaid_leave',4,1,20500,2460],
    ['unpaid_leave',8,2,19000,2280],
    ['vab',8,1,20000,2520],
    ['parental',4,1,20500,2520],
  ] as const)('%s %i hours for %i days', async (absence_type,hours,count,gross,accrual) => {
    const {client,rpc} = makeSupabase({
      salary_runs:RUN, salary_run_employees:[employee('e1',{monthly_salary:21000,vacation_rule:'procentregeln'})],
      salary_absence_days:Array.from({length:count},(_,i)=>({employee_id:'e1',absence_date:`2026-03-${10+i}`,absence_type,hours})),
    }, {data:RUN,error:null})
    const result = await runSalaryCalculation({supabase:client,companyId:COMPANY,salaryRunId:RUN.id,log,requestId:'r'})
    expect(result.ok).toBe(true)
    const row=rpc.mock.calls[0][1].p_employees[0]
    expect(row.update.gross_salary).toBe(gross)
    expect(row.update.vacation_accrual).toBe(accrual)
    if (absence_type==='sick') expect(row.insert_lines.filter((line:{item_type:string})=>line.item_type==='sick_karens')).toHaveLength(1)
  })
})

describe('F28–30 calendar inputs', () => {
  it.each([['calendar',0],['manual',1400]] as const)('uses the %s origin after clearing the calendar',async (hoursSource,gross)=>{
    const row={...employee('e1',{salary_type:'hourly',hourly_rate:200,monthly_salary:0}),
      hours_worked:7,calculation_breakdown:{hoursSource}}
    const {client,rpc}=makeSupabase({salary_runs:{...RUN,input_revision:73},salary_run_employees:[row]},{data:RUN,error:null})
    await runSalaryCalculation({supabase:client,companyId:COMPANY,salaryRunId:RUN.id,log,requestId:'r'})
    const payload=rpc.mock.calls[0][1]
    expect(payload.p_totals.input_revision).toBe(73)
    expect(payload.p_employees[0].replace_item_types).toContain('hourly_salary')
    expect(payload.p_employees[0].update).toMatchObject({gross_salary:gross,hours_worked:gross / 200})
  })

  it('blocks a negative AGI benefit box before persisting a calculation', async () => {
    const row = employee('e1', { monthly_salary: 21000 })
    const benefit = { ...row.line_items[0], item_type: 'benefit_meals', amount: -.01, is_vacation_basis: false }
    const { client, rpc } = makeSupabase({ salary_runs: RUN, salary_run_employees: [
      { ...row, line_items: [benefit] },
    ] }, { data: RUN, error: null })
    const result = await runSalaryCalculation({ supabase: client, companyId: COMPANY, salaryRunId: RUN.id, log, requestId: 'r' })
    expect(result).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('removes a deleted derived bike benefit without touching a manual one',async()=>{
    const row=employee('e1',{monthly_salary:21000})
    const benefit={...row.line_items[0],item_type:'benefit_bike',amount:200,is_vacation_basis:false}
    const {client,rpc}=makeSupabase({salary_runs:RUN,salary_run_employees:[{
      ...row,line_items:[{...benefit,generated_benefit:true,source_benefit_id:null},{...benefit,amount:100}],
    }]},{data:RUN,error:null})
    await runSalaryCalculation({supabase:client,companyId:COMPANY,salaryRunId:RUN.id,log,requestId:'r'})
    expect(rpc.mock.calls[0][1].p_employees[0].update).toMatchObject({benefit_values:100,tax_withheld:6330})
  })
})

describe('L5 – semesterunderlag från frånvarokalender till skrivning', () => {
  type Day = [date: string, type: string, hours: number]

  async function calculate(
    days: Day[], vacation_rule: 'procentregeln' | 'semesterersattning',
    contract: Record<string, unknown> = {}, month = 3,
  ) {
    const run = { ...RUN, period_month: month, payment_date: `2026-${String(month).padStart(2, '0')}-25` }
    const { client, rpc } = makeSupabase({
      salary_runs: run,
      salary_run_employees: [employee('e1', { monthly_salary: 21000, vacation_rule, ...contract })],
      salary_worked_days: [{ employee_id: 'e1', work_date: '2026-03-10', hours: 5 }],
      salary_absence_days: days.map(([absence_date, absence_type, hours]) => ({
        employee_id: 'e1', absence_date, absence_type, hours,
      })),
    }, { data: run, error: null })
    const result = await runSalaryCalculation({ supabase: client, companyId: COMPANY, salaryRunId: RUN.id, log, requestId: 'r' })
    expect(result.ok).toBe(true)
    return rpc.mock.calls[0][1].p_employees[0]
  }

  for (const rule of ['procentregeln', 'semesterersattning'] as const) {
    const direct = rule === 'semesterersattning'
    function check(row: Awaited<ReturnType<typeof calculate>>, pay: number, vacation: number) {
      expect(row.update.gross_salary).toBe(pay + (direct ? vacation : 0))
      expect(row.update.vacation_accrual).toBe(direct ? 0 : vacation)
      const paid = row.insert_lines.filter((line: { item_type: string }) => line.item_type === 'semesterersattning')
      expect(paid.map((line: { amount: number }) => line.amount)).toEqual(direct && vacation > 0 ? [vacation] : [])
    }

    it.each([
      [[8], 20000, 2400], [[8, 8], 19000, 2280], [[2, 6], 20000, 2400], [[10, 2], 19500, 2340],
    ] as const)(`${rule} vid obetald ledighet %j timmar`, async (hours, pay, vacation) => {
      const row = await calculate(hours.map((h, i): Day => [`2026-03-${10 + i}`, 'unpaid_leave', h]), rule)
      check(row, pay, vacation)
    })

    it.each([[8], [4, 4], [6, 2]])(`${rule} ger samma avdrag för åtta förlorade timmar vid 50 procent, första pass %i h`, async (first, second = 0) => {
      const days: Day[] = [['2026-03-10', 'unpaid_leave', first]]
      if (second) days.push(['2026-03-11', 'unpaid_leave', second])
      const row = await calculate(days, rule, { employment_degree: 50 })
      check(row, 9500, 1140)
    })

    it(`${rule} skyddar VAB men sänker underlaget för två timmar obetald ledighet samma dag`, async () => {
      const row = await calculate([['2026-03-10', 'vab', 6], ['2026-03-10', 'unpaid_leave', 2]], rule)
      check(row, 20000, 2490)
    })

    it.each([0, 21000])(`${rule} för timlön räknar skyddade timmar en gång oavsett äldre månadslön %i`, async (monthly_salary) => {
      const row = await calculate([
        ['2026-03-10', 'vab', 3], ['2026-03-11', 'unpaid_leave', 6], ['2026-03-12', 'parental', 2],
      ], rule, { salary_type: 'hourly', hourly_rate: 200, monthly_salary })
      // Five worked and five protected hours. Unpaid leave earns no salary to subtract.
      check(row, 1000, 240)
    })

    it(`${rule} skiljer sjukdag 180 och 181 åt utifrån förlorade timmar`, async () => {
      const days: Day[] = Array.from({ length: 179 }, (_, i) => [
        new Date(Date.UTC(2026, 1, 28 - i)).toISOString().slice(0, 10), 'sick', 1,
      ])
      days.push(['2026-03-01', 'sick', 2], ['2026-03-02', 'sick', 6])
      check(await calculate(days, rule), 20000, 2430)
      check(await calculate(days, rule, { salary_type: 'hourly', hourly_rate: 200 }), 1000, 168)
    })

    it(`${rule} drar sammanlagt exakt en månadslön för 21 genomsnittliga dagar`, async () => {
      const days: Day[] = Array.from({ length: 21 }, (_, i) => [
        new Date(Date.UTC(2026, 2, 2 + i + 2 * Math.floor(i / 5))).toISOString().slice(0, 10), 'unpaid_leave', 8,
      ])
      check(await calculate(days, rule, { monthly_salary: 21001 }), 0, 0)
    })

    it(`${rule} har kvar 119 tidigare VAB-dagar efter nyår, räknar deldagar och börjar om i april`, async () => {
      const prior: Day[] = Array.from({ length: 119 }, (_, i) => [
        new Date(Date.UTC(2025, 6, 1 + i)).toISOString().slice(0, 10), 'vab', 1,
      ])
      const march = await calculate([...prior, ['2026-03-11', 'vab', 6], ['2026-03-10', 'vab', 2]], rule)
      check(march, 20000, 2430)
      const april = await calculate([...prior, ['2026-03-31', 'vab', 1], ['2026-04-01', 'vab', 8]], rule, {}, 4)
      check(april, 20000, 2520)
    })
  }
})

describe('F33 and F197 – time and saved settings through to journal drafts',()=>{
  it('uses single and batch evening shifts and includes their premium in percentage accrual',async()=>{
    const shift = {employee_id:'e1',hours:4,start_time:'18:00:00',end_time:'22:00:00'}
    const {client,rpc}=makeSupabase({
      salary_runs:RUN,
      salary_run_employees:[employee('e1',{salary_type:'hourly',hourly_rate:200,monthly_salary:0,vacation_rule:'procentregeln'})],
      salary_worked_days:[9,10,11].map(day=>({...shift,work_date:'2026-03-'+String(day).padStart(2,'0')})),
      shift_premium_rules:[{id:'rule',is_active:true,applies_to_all_employees:true,day_of_week:[1,2,3,4,5],
        start_time:'18:00',end_time:'22:00',premium_percent:25,item_type:'ob_weekday_evening',priority:0}],
    },{data:RUN,error:null})
    expect(await runSalaryCalculation({supabase:client,companyId:COMPANY,salaryRunId:RUN.id,log,requestId:'r'})).toMatchObject({ok:true})
    const write=rpc.mock.calls[0][1].p_employees[0]
    expect(write.update).toMatchObject({hours_worked:12,gross_salary:3000,vacation_accrual:360})
    const premium=write.insert_lines.filter((line:{item_type:string})=>line.item_type==='ob_weekday_evening')
    expect(premium.map((line:{amount:number})=>line.amount)).toEqual([200,200,200])
  })

  it('F197 uses L and a 0.8 percent supplement in the next run for a new contract',async()=>{
    const {salaryDefaults}=await import('../defaults')
    const {toBookingEmployee}=await import('../booking-employee')
    const {buildPayrollInputs}=await import('../salary-entries')
    const prefs=salaryDefaults({salary_vacation_rule:'sammaloneregeln',salary_semestertillagg_rate:0.008,
      default_voucher_series_per_source_type:{salary_payment:'L'}})!
    const run={...RUN,voucher_series:prefs.voucher_series}
    const person=employee('e1',{monthly_salary:21000,vacation_rule:prefs.vacation_rule,semestertillagg_rate:prefs.semestertillagg_rate})
    const {client,rpc}=makeSupabase({salary_runs:run,salary_run_employees:[person]},{data:run,error:null})
    expect(await runSalaryCalculation({supabase:client,companyId:COMPANY,salaryRunId:RUN.id,log,requestId:'r'})).toMatchObject({ok:true})
    const {p_employees:[write],p_totals}=rpc.mock.calls[0][1]
    expect(write.update.vacation_accrual).toBe(350)
    const result=buildPayrollInputs({...run,...p_totals,employees:[toBookingEmployee({...person,...write.update,line_items:write.insert_lines})]},'period')
    expect(result.salaryInput.voucher_series).toBe('L')
    expect(result.vacationInput?.voucher_series).toBe('L')
    expect(result.vacationInput?.lines.find(l=>l.account_number==='2920')?.credit_amount).toBe(350)
  })
})

describe('L1 payment-month cap in persisted pay', () => {
  const run = {...RUN, payment_date:'2026-04-10'} // salary for March
  const youth = employee('e1',{monthly_salary:10000,personnummer:'200401019807',identity_reference:'ref'})
  const calculate = async (rows:Record<string,unknown>) => {
    const {client,rpc} = makeSupabase({salary_runs:run,salary_run_employees:[youth],...rows},{data:run,error:null})
    const result = await runSalaryCalculation({supabase:client,companyId:COMPANY,salaryRunId:RUN.id,log,requestId:'r'})
    return {result, rpc}
  }

  it('consumes an overridden basis including later booked payments without inflating YTD', async () => {
    const {result,rpc} = await calculate({month:[
      {employee_id:'e1',avgifter_basis:15000,avgifter_basis_override:20000,employee:{identity_reference:'ref'}},
      {employee_id:'e2',avgifter_basis:25000},
    ]})
    expect(result.ok).toBe(true)
    const args = rpc.mock.calls[0][1]
    expect(args.p_employees[0].update).toMatchObject({
      ytd_gross:10000,avgifter_category:'youth',avgifter_basis:10000,avgifter_amount:2611.5,
    })
    expect(args.p_totals.total_avgifter).toBe(2611) // 5 000 × 20.81% + 5 000 × 31.42%, truncated per rate
  })

  it('never applies an uncapped discount when the configured rate lacks a cap', async () => {
    const config = await loadPayrollConfig({} as never, 2026)
    vi.mocked(loadPayrollConfig).mockResolvedValueOnce({...config,avgifterYouthSalaryCap:null})
    const {result,rpc} = await calculate({})
    expect(result).toMatchObject({ok:false,code:'VALIDATION_ERROR'})
    expect(rpc).not.toHaveBeenCalled()
  })

  it('stops when the payment-month query fails', async () => {
    const {result,rpc} = await calculate({monthError:{message:'failure'}})
    expect(result).toMatchObject({ok:false,code:'DATABASE_ERROR'})
    expect(rpc).not.toHaveBeenCalled()
  })

  it('prevents a second discount across contracts for one recipient', async () => {
    const other = employee('old',{identity_reference:'ref'})
    for (const rows of [{month:[{...other,avgifter_basis:20000}]},{salary_run_employees:[youth,other]}]) {
      const {result,rpc} = await calculate(rows)
      expect(result).toMatchObject({ok:false,code:'VALIDATION_ERROR'})
      expect(rpc).not.toHaveBeenCalled()
    }
  })
})
