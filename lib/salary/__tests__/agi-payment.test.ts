import { describe, expect, it, vi } from 'vitest'
import { agiDates } from '@/lib/tax/agi-dates'
import { generateAgiDeclaration } from '../agi/generate-declaration'
import { agiPayment, paymentMatches, validAgiAmounts } from '../agi/payment'

vi.mock('@/lib/events', () => ({ eventBus: { emit: vi.fn() } }))

describe('AGI tax payments', () => {
  it.each([
    [2026, 11, false, '2026-12-14', '2026-12-11', '2026-12-14'],
    [2026, 11, true, '2026-12-14', '2026-12-11', '2026-12-28'],
    [2026, 12, false, '2027-01-18', '2027-01-15', '2027-01-18'],
    [2026, 12, true, '2027-01-18', '2027-01-15', '2027-01-26'],
    [2026, 7, false, '2026-08-17', '2026-08-14', '2026-08-17'],
    [2026, 7, true, '2026-08-12', '2026-08-11', '2026-08-26'],
  ] as const)('payment and filing for %i-%i large=%s', (year, month, large, paymentDeadline, paymentDate, filingDeadline) => {
    expect(agiDates(year, month, large)).toEqual({ paymentDeadline, paymentDate, filingDeadline })
  })

  it.each([
    [null, null, 6300, 6598, false, null],
    [null, null, 6300, 6598, true, 'generated'],
    [null, null, 6300, 6598, true, 'short_items'],
    [null, null, 6300, 6598, true, 'submitted'],
    [null, null, 6300, 6598, true, 'renumbered'],
    [null, null, 6300, 6598, true, 'reused'],
    [null, null, 6300, 6598, true, 'vanished'],
    [null, null, 6300, 6598, true, 'removed'],
    [null, null, 6300, 6598, true, 'no_match'],
    [null, null, 6300, 6598, true, 'pending_signature'],
    [null, null, 6300, 6598, true, 'competing'],
    [6100, null, 6100, 6598, true, null],
    [null, 6500, 6300, 6500, true, null],
    [6100, 6500, 6100, 6500, true, null],
  ] as const)('December work paid in January with tax=%s fees=%s', async (tax, fee, totalTax, totalAvgifterAmount, absent, status) => {
    const row = {
      removed_from_agi: status === 'removed' || status === 'no_match',
      line_items: [], line_count: [{ count: status === 'short_items' ? 1 : 0 }],
      employee_id: '10000000-0000-4000-8000-000000000001', gross_salary: 21000,
      tax_withheld: 6300, tax_withheld_override: tax, avgifter_basis: 21000, avgifter_amount: 6598.2,
      avgifter_rate: 0.3142, avgifter_amount_override: fee,
      employee: { personnummer: '199001019802', specification_number: status === 'renumbered' ? 2 : 1, f_skatt_status: 'a_skatt' },
    }
    const corrected = ['renumbered', 'reused', 'vanished', 'removed', 'no_match'].includes(status ?? '')
    const prior = [{ personnummer: row.employee.personnummer, specificationNumber: 1 }]
    if (status === 'reused') prior[0].personnummer = '199001019810'
    if (status === 'vanished') prior.push({ personnummer: '199001019810', specificationNumber: 2 })
    if (status === 'no_match') prior[0] = {personnummer: '199001019810', specificationNumber: 2}
    const dates = vi.fn()
    const insert = vi.fn()
    const absences = absent ? ['vab','parental'].map((absence_type,i) => ({
      employee_id: row.employee_id, absence_date: '2025-12-0' + (i+1), hours: 4, absence_type, franvaro_specifikationsnummer: i+1,
    })) : []
    const db = {
      from(table:string) {
        expect(table).not.toBe('deadlines')
        let writing = false
        return {
          select(){return this},limit(){return this},eq(){return this},in(){return this},
          gte(...args:unknown[]){dates(...args);return this},lte(...args:unknown[]){dates(...args);return this},
          insert(payload: unknown){insert(payload);writing=true;return this}, update(payload:unknown){if(table==='agi_declarations')insert(payload);writing=true;return this},
          maybeSingle:async()=>({data:table==='agi_declarations' && status ? {id:'saved',status:corrected?'submitted':status,salary_run_id:'old',employee_count:prior.length,individuppgifter:prior} : null}),
          single:async()=>({data:writing?{id:'saved'}:table==='salary_runs'?{
            id:'run',corrects_run_id:'old',status:'booked',payment_date:'2026-01-23',period_year:2025,period_month:12,total_tax:6300,
          }:{name:'AB',org_number:'556123-4567',phone:'0701234567',email:'test@example.com'}}),
          then(resolve:(value:unknown)=>void){resolve(table==='salary_absence_days'?{data:absences,count:absences.length}:table==='salary_runs'?{count:status==='competing'?2:1,data:status==='competing'?[{id:'run'},{id:'other'}]:[{id:'run'}]}:{data:[row],count:1})},
        }
      },
    }
    const result = await generateAgiDeclaration({supabase:db as never,companyId:'c',userId:'u',salaryRunId:'run',requestId:'r',userEmail:null,log:{child:()=>console} as never})
    if (status === 'short_items') {
      expect(result).toMatchObject({ok:false,code:'DATABASE_ERROR',details:{reason:'incomplete_salary_roster'}})
      expect(insert).not.toHaveBeenCalled()
      return
    }
    if (status === 'removed') {
      expect(result).toMatchObject({ok:true,isCorrection:true,totals:{totalTax:0,totalAvgifterAmount:0}})
      const report = insert.mock.calls[0][0]
      expect(report.xml_content).toContain('faltkod="570">1<')
      expect(report.xml_content).toContain('faltkod="205">1<')
      expect(report.xml_content).not.toMatch(/faltkod="(?:001|011)"/)
      expect(report.total_gross).toBe(0)
      return
    }
    if (corrected || status === 'pending_signature' || status === 'competing') {
      expect(result).toMatchObject({ok:false,status:409})
      expect(insert).not.toHaveBeenCalled()
      return
    }
    if (status === 'submitted') {
      expect(result).toMatchObject({ok:true,isCorrection:true})
      expect(insert.mock.calls[0][0].xml_content).not.toContain('Franvarouppgift')
      expect(dates).not.toHaveBeenCalledWith('absence_date','2025-12-01')
      return
    }
    expect(result).toMatchObject({ok:true,isCorrection:false,periodYear:2026,periodMonth:1,totals:{totalTax,totalAvgifterAmount}})
    expect(dates).toHaveBeenCalledWith('absence_date','2025-12-01')
    expect(dates).toHaveBeenCalledWith('absence_date','2025-12-31')
    const report = insert.mock.calls[0][0]
    if (!status) expect(report).toMatchObject({period_year:2026,period_month:1})
    expect(report).toMatchObject({total_tax:totalTax,total_avgifter:totalAvgifterAmount})
    expect(paymentMatches('2026-01', report, [row])).toBe(true)
    expect(paymentMatches('2026-01', {...report,total_tax:totalTax+200}, [row])).toBe(false)
    expect(paymentMatches('2025-12', report, [row])).toBe(false)
    expect(paymentMatches('2026-01', {
      ...report, xml_content: report.xml_content.replace('faltkod="011">21000<','faltkod="011">21001<'),
    }, [row])).toBe(false)
    if (absent) {
      expect(report.xml_content).toContain('FranvaroTimmarTFP')
      expect(report.xml_content).toContain('FranvaroTimmarFP')
    }
    expect(agiPayment([row,{...row,removed_from_agi:true}])).toEqual({totalTax,totalAvgifterAmount})
  })
})

describe('matching individual deductions by FK570', () => {
  const period = '<gem:RedovisningsPeriod faltkod="006">202603</gem:RedovisningsPeriod>'
  const header = `<gem:HU>${period}<gem:SummaSkatteavdr faltkod="497">300</gem:SummaSkatteavdr></gem:HU>`
  function individual(spec: number, tax: number, removed = false) {
    return `<gem:IU>${period}<gem:Specifikationsnummer faltkod="570">${spec}</gem:Specifikationsnummer>` +
      (tax ? `<gem:AvdrPrelSkatt faltkod="001">${tax}</gem:AvdrPrelSkatt>` : '') +
      (removed ? '<gem:Borttag faltkod="205">1</gem:Borttag>' : '') + '</gem:IU>'
  }
  const roster = [100.99, 200, 400].map((tax, i) => ({
    tax_withheld: tax, avgifter_amount: 0, avgifter_rate: 0.3142, removed_from_agi: i === 2,
    employee: { specification_number: i+1 },
  }))
  const removed = individual(3, 0, true)
  const correct = individual(2, 200) + individual(1, 100) + removed
  const matches = (xml: string, rows = roster) => paymentMatches('2026-03', {
    total_tax: 300, total_avgifter: 0, xml_content: header + xml,
  }, rows)
  it('accepts a reordered roster, truncated kronor and a matching tombstone', () => {
    expect(matches(correct)).toBe(true)
  })
  it.each([
    ['swapped deductions', individual(1, 200) + individual(2, 100) + removed],
    ['duplicate specification', individual(1, 100) + individual(1, 200) + removed],
    ['missing tombstone', individual(1, 100) + individual(2, 200)],
    ['active instead of removed', correct.replace(removed, individual(3, 0))],
    ['extra zero', correct + individual(4, 0)],
    ['wrong month', correct.replace('202603', '202604')],
    ['duplicate HU', header + correct],
    ['unattached tax', correct + '<gem:AvdrPrelSkatt faltkod="001">100</gem:AvdrPrelSkatt>'],
    ['malformed zero', correct.replace('</gem:IU>', '<gem:AvdrPrelSkatt faltkod="001">x</gem:AvdrPrelSkatt></gem:IU>')],
  ])('does not release payment on %s', (_, xml) => {
    expect(matches(xml)).toBe(false)
  })
  it('refuses duplicate specifications in payroll even if amounts still match', () => {
    expect(matches(correct, [roster[0], {...roster[1], employee: roster[0].employee}, roster[2]])).toBe(false)
  })
})

describe('F100 and L1 — whole kronor per rate, after aggregating IU boxes', () => {
  const ordinary = { tax_withheld: 6308, gross_salary: 21028, avgifter_basis: 21028,
    avgifter_rate: .3142, avgifter_amount: 6607, avgifter_category: 'standard' }
  const cap = { avgifterYouthSalaryCap: 25000, avgifterTotal: .3142 }
  it.each([0, .01, .49, .50, .99])('drops öre before computing 21028 + %s times 31.42 percent', fraction => {
    const row = { ...ordinary, gross_salary: 21028 + fraction, avgifter_basis: 21028 + fraction }
    // 6606.9976 rounds to 6607.00 in pay information. FK487 must be 6606.
    expect(agiPayment([row])).toEqual({ totalTax: 6308, totalAvgifterAmount: 6606 })
    expect(agiPayment([row, row])).toEqual({ totalTax: 12616, totalAvgifterAmount: 13213 })
  })
  it('keeps rate groups distinct and combines the full-rate excess with ordinary pay', () => {
    const young = { ...ordinary, avgifter_category: 'youth', avgifter_rate: .2081,
      avgifter_basis: 25001, gross_salary: 25001, avgifter_amount: 5202.81 }
    // 25000 * .2081 = 5202.50 and 21029 * .3142 = 6607.3118.
    expect(agiPayment([ordinary, young], cap).totalAvgifterAmount).toBe(11809)
    expect(agiPayment([young, ordinary], cap).totalAvgifterAmount).toBe(11809)
    expect(agiPayment([{ ...young, gross_salary: 25000, avgifter_basis: 25000 }, ordinary], cap)
      .totalAvgifterAmount).toBe(11808)
    expect(agiPayment([{ ...young, calculation_breakdown: { bookedMonthAvgifterBasis: 25000 } }], cap)
      .totalAvgifterAmount).toBe(7855)
  })
  it('honors fee overrides as amounts, segregating different rates even under the same category', () => {
    const fixed = { ...ordinary, avgifter_amount_override: 6500.99 }
    expect(agiPayment([fixed, fixed]).totalAvgifterAmount).toBe(13001)
    expect(agiPayment([fixed, { ...fixed, avgifter_rate: .1021 }]).totalAvgifterAmount).toBe(13000)
  })
  it('aggregates items in FK012 before dropping öre and removes the fuel uplift for the fee', () => {
    const lines = [
      { item_type: 'benefit_housing', amount: .55 }, { item_type: 'benefit_other', amount: .45 },
      { item_type: 'benefit_fuel', amount: 120.99 }, { item_type: 'benefit_car', amount: 2.99 },
    ]
    // 21028 + 1 + 100 + 2 = 21131.
    expect(agiPayment([{ ...ordinary, gross_salary: 21028.99, line_items: lines }]).totalAvgifterAmount).toBe(6639)
  })
})

describe('F100 and L1 — signed benefit adjustments on a replacement IU', () => {
  const prior = { personnummer: '199001019802', specificationNumber: 41 }
  const lines = (meals: number, other: number) => [
    { item_type: 'benefit_meals', amount: meals }, { item_type: 'benefit_other', amount: other },
  ]
  async function correct(items: ReturnType<typeof lines>, changes: Record<string, unknown> = {}) {
    const row = {
      employee_id: '10000000-0000-4000-8000-000000000001',
      employee: { personnummer: prior.personnummer, specification_number: 41, f_skatt_status: 'a_skatt' },
      gross_salary: 21028.99, tax_withheld: 6308, avgifter_rate: .3142, avgifter_amount: 6607,
      avgifter_basis: 21028.99 + items.reduce((sum, item) => sum + item.amount, 0),
      line_items: items, line_count: [{ count: items.length }], ...changes,
    }
    const save = vi.fn()
    const db = { from(table: string) {
      return {
        select(){return this}, eq(){return this}, in(){return this}, limit(){return this},
        gte(){return this}, lte(){return this},
        update(value: unknown){ if(table === 'agi_declarations') save(value); return this },
        maybeSingle: async () => ({ data: { id: 'existing', salary_run_id: 'old', status: 'submitted',
          employee_count: 1, individuppgifter: [prior] } }),
        single: async () => ({ data: table === 'salary_runs'
          ? { id:'run', corrects_run_id:'old', status:'booked', payment_date:'2026-03-25', period_year:2026, period_month:3 }
          : { id:'existing', name:'AB', org_number:'556123-4567', phone:'0701234567', email:'test@example.com' } }),
        then(resolve:(value:unknown)=>void) {
          resolve({ count:1, data:table === 'salary_runs' ? [{ id:'run' }] : [row] })
        },
      }
    } }
    const result = await generateAgiDeclaration({ supabase:db as never, companyId:'c', userId:'u',
      salaryRunId:'run', requestId:'r', userEmail:null, log:{child:()=>console} as never })
    return { result, save, row }
  }

  it.each([[1.005,.99,2,6607],[2.75,-1.75,1,6607],[-1.75,2.75,1,6607],[-.75,1.25,0,6606],[1.75,-1.75,0,6606]])(
    'reports %s + %s only once in FK012, fee basis and tax payment', async (meals,other,whole,fee) => {
      const { result, save, row } = await correct(lines(meals,other))
      expect(result).toMatchObject({ ok:true, isCorrection:true, totals:{ totalAvgifterAmount:fee, totalAvgifterBasis:21028+whole } })
      const report = save.mock.calls[0][0]
      expect(report.xml_content).toContain('faltkod="570">41<')
      if (whole) expect(report.xml_content).toContain(`faltkod="012">${whole}<`)
      else expect(report.xml_content).not.toContain('faltkod="012"')
      expect(paymentMatches('2026-03',report,[row])).toBe(true)
    })

  it.each([
    [lines(-1.01,1), {}],
    [[{ item_type:'benefit_car',amount:-.01 }], {}],
    [[], { tax_withheld_override:-.01 }],
    [[], { gross_salary:-.01, tax_withheld:0, avgifter_basis:0 }],
    [[], { avgifter_basis_override:-.01 }],
  ] as const)('rejects a negative amount before truncation and never replaces the saved IU %#', async (items,changes) => {
    const { result, save } = await correct([...items], changes)
    expect(result).toMatchObject({ ok:false, status:409 })
    expect(save).not.toHaveBeenCalled()
  })

  it.each([null, NaN, Infinity, undefined])('withholds approval when a benefit amount is missing or not finite %#', async amount => {
    const { save, row } = await correct(lines(1,0))
    const invalid = { ...row, line_items: [...row.line_items, { item_type: 'benefit_other', amount }] }
    expect(validAgiAmounts(invalid)).toBe(false)
    expect(paymentMatches('2026-03', save.mock.calls[0][0], [invalid])).toBe(false)
  })

  it('keeps FK205 free of amounts even for negative values on a deleted IU', async () => {
    const { result, save, row } = await correct(lines(-1,0), { removed_from_agi: true })
    expect(result).toMatchObject({ ok: true, totals: { totalTax: 0, totalAvgifterAmount: 0 } })
    const report = save.mock.calls[0][0]
    expect(report.xml_content).toContain('faltkod="205">1<')
    expect(paymentMatches('2026-03', report, [row])).toBe(true)
  })

  it('checks car and other benefits in FK132 and FK133 for F-skatt', async () => {
    const { save, row } = await correct([...lines(1.50, .50), { item_type: 'benefit_car', amount: 3.99 }], {
      employee: { personnummer: prior.personnummer, specification_number: 41, f_skatt_status: 'f_skatt' },
      tax_withheld: 0, avgifter_basis: 0, avgifter_rate: 0, avgifter_amount: 0,
    })
    const report = save.mock.calls[0][0]
    expect(report.xml_content).toContain('faltkod="132">2<')
    expect(report.xml_content).toContain('faltkod="133">3<')
    expect(paymentMatches('2026-03', report, [row])).toBe(true)
    const xml_content = report.xml_content.replace('faltkod="133">3<','faltkod="133">4<')
    expect(paymentMatches('2026-03', { ...report, xml_content }, [row])).toBe(false)
  })

  it('does not release payment on an old XML amount or benefit box with unchanged HU totals', async () => {
    const { save, row } = await correct(lines(1.75,.25))
    const report = save.mock.calls[0][0]
    expect(paymentMatches('2026-03',report,[row])).toBe(true)
    for (const xml_content of [
      report.xml_content.replace('faltkod="012">2<','faltkod="012">3<'),
      report.xml_content.replaceAll('SkatteplOvrigaFormanerUlagAG','SkatteplBilformanUlagAG').replace('faltkod="012"','faltkod="013"'),
    ]) expect(paymentMatches('2026-03',{...report,xml_content},[row])).toBe(false)
  })
})
