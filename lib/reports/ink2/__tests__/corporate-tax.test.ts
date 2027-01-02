import { describe, expect, it } from 'vitest'
import type { TaxDeclarationAdjustment } from '@/lib/tax-declaration/adjustments'
import { proposeAvsattning } from '@/lib/bokslut/reserves/periodiseringsfond-service'
import { corporateTaxBasis, fundIncreaseRate, incomeFieldNets, type TaxContext } from '../tax-basis'
import { currentTax, interestAssessment, interestReviewSchema, type InterestReview } from '../tax-review'

function reviewed(code: string, value: number): TaxDeclarationAdjustment {
  return {
    id:code, declaration_type:'INK2', form:'INK2S', field_code:code, amount:value,
    description:'Granskat', source:'user_input', confidence:null, requires_review:false, approved_at:null,
  }
}

function calculate(accounts: Record<string,number>, fields: Record<string,number> = {}, extra: Partial<TaxContext> = {}) {
  const basis = corporateTaxBasis(new Map(Object.entries(accounts)), {
    periodStart:'2026-01-01', funds:[], interest:null, schablon:0, fundStarts:{},
    adjustments:Object.entries(fields).map(([field, amount]) => reviewed(field, amount)),
    ...extra,
  })
  const proposal = proposeAvsattning({
    fiscalYear:2026, skattemassigtResultatBeforeAvsattning:basis.taxable + basis.alreadyReserved,
    alreadyReserved:basis.alreadyReserved,
  })
  return {...basis, remaining:proposal?.amount ?? 0, tax:currentTax(basis.taxable,0.206)}
}

describe('Shared INK2S, provision and reserve basis', () => {
  it.each([
    [100000,0,0,0,0,0],
    [40000,0,0,60000,15000,12360],
    [10000,8000,2000,100000,25000,20600],
  ])('deducts the usable part of %i before setting the cap', (a,b,c,taxable,remaining,tax) => {
    const result = calculate({3001:-100000},{7763:a,7671:b,7672:c})
    expect(result).toMatchObject({taxable,remaining,tax,review:{problems:[]}})
  })
  it.each([[8000,2001],[11000,0],[0,11000],[0,-1]])('blocks excessive reductions %i/%i', (b,c) => {
    expect(calculate({3001:-100000},{7763:10000,7671:b,7672:c}).review.problems.join()).toContain('4.14')
  })
  it.each([[25000,0],[10000,15000],[0,25000]])('subtracts %i already reserved exactly once', (booked,remaining) => {
    expect(calculate({3001:-100000,8811:booked})).toMatchObject({remaining,taxable:100000-booked})
  })
  it('distinguishes tax on a prior year from an existing current provision', () => {
    expect(calculate({3001:-100000,8920:10000,8910:15000}))
      .toMatchObject({taxable:100000,tax:20600,bookedTax:15000,remaining:25000})
  })
  it('requires a decision about 8314 and uses its approved 4.5c once', () => {
    const accounts = {3001:-100000,8314:-10000}
    expect(calculate(accounts).review.problems.join()).toContain('8314')
    expect(calculate(accounts,{7754:10000})).toMatchObject({taxable:100000,tax:20600,remaining:25000,review:{problems:[]}})
    expect(calculate(accounts,{7754:0})).toMatchObject({taxable:110000,tax:22660,review:{problems:[]}})
  })
  it.each([40000,20000])('requires a decision for an impairment of %i even at zero net carrying value', amount => {
    const accounts = {3001:-100000,1351:40000,1358:-amount,8271:amount}
    expect(calculate(accounts).review.problems.join()).toContain('7521')
    expect(calculate(accounts,{7652:amount})).toMatchObject({taxable:100000,tax:20600,review:{problems:[]}})
    expect(calculate(accounts,{7652:0})).toMatchObject({taxable:100000-amount,review:{problems:[]}})
  })
  it.each([
    ['2020-01-01',4000,106550,21949],
    ['2021-01-01',0,102550,21125],
    ['2020-07-01',4000,106550,21949],
  ])('uses allocation start %s, including a non-calendar year ending in 2021', (start,transition,taxable,tax) => {
    const account = start === '2020-01-01' ? '2120' : '2121'
    const result = calculate({8819:-100000}, {}, {
      funds:[{account_number:account,cohort_year:account==='2120'?2020:2021,opening_balance:100000,balance:0,must_return_this_year:false}],
      fundStarts:{[account]:start}, schablon:2550,
    })
    expect(result).toMatchObject({taxable,tax,review:{transition,fields:{7654:2550,7673:transition}}})
  })
  it('supports both earlier transition rates', () => {
    expect(fundIncreaseRate('2018-07-01','2020-01-01')).toBe(3)
    expect(fundIncreaseRate('2018-07-01','2021-01-01')).toBe(6)
  })
  it('uses the same field truncation for the tax proposal and return', () => {
    expect(incomeFieldNets(new Map([['3001',-99999.98],['3002',-0.02],['5010',0.75]]),'2026-01-01'))
      .toMatchObject({'7410':-100000,'7513':0})
  })
})

describe('N9 assessment', () => {
  const decision: InterestReview = {
    income:0, expense:3000000, bookedExpense:3000000, bookedIncome:0, rule:'simplified', group:true,
    allowance:1000000, previousDeduction:0, otherN9Reason:false, appendixReviewed:true, evidence:'Fördelning enligt N9',
  }
  it('uses only the group allowance and avoids duplicating approved 4.3c', () => {
    const accounts = {3001:-9000000,8410:3000000}
    expect(calculate(accounts).review.problems.join()).toContain('N9')
    for (const fields of [{},{7653:2000000}] as Record<string,number>[]) {
      expect(calculate(accounts,fields,{interest:decision})).toMatchObject({
        taxable:8000000,tax:1648000,review:{fields:{7653:2000000},problems:[]},
      })
    }
    const own = {...decision,allowance:5000000,group:false}
    expect(calculate(accounts,{},{interest:own})).toMatchObject({taxable:6000000,tax:1236000})
    expect(calculate({...accounts,8410:3000001},{},{interest:decision}).review.problems.join()).toContain('N9')
    expect(interestReviewSchema.safeParse({...decision,allowance:5000001}).success).toBe(false)
  })
  it('does not impose N9 on a reviewed positive net solely due to gross costs', () => {
    const positive = {...decision,group:false,allowance:5000000,income:6000000,expense:5000000,
      bookedIncome:6000000,bookedExpense:5000000,appendixReviewed:false}
    expect(interestAssessment(positive).needsAppendix).toBe(false)
    expect(calculate({8310:-6000000,8410:5000000},{},{interest:positive}).review.problems).toEqual([])
    expect(interestAssessment({...positive,otherN9Reason:true}).needsAppendix).toBe(true)
    expect(interestAssessment({...positive,rule:'ebitda',previousDeduction:10000}).needsAppendix).toBe(true)
  })
})
