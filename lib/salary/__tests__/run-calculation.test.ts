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
    for (const m of ['select', 'eq', 'in', 'gte', 'lte', 'lt', 'or', 'order', 'not', 'is']) q[m] = () => q
    q.select = (fields: string) => {
      history = fields.includes('salary_runs!inner')
      return q
    }
    q.range = (a: number) => { rangeFrom = a; return q }
    q.single = async () => ({ data: tables[table], error: null })
    q.then = (resolve: (v: unknown) => void) => {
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
