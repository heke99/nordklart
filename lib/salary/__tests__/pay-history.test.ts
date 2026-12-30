import { UpdateSalaryLineItemSchema } from '@/lib/api/schemas'
import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { bookedMonthBases, payHistory } from '../pay-history'
import { effectivePay, effectiveYearTotals, isNetDeduction } from '../effective-pay'

const pay = {employee_id:'emp',gross_salary:21000,net_salary:14700,tax_withheld:6300}
function historyQuery() {
  const query = {
    from(){return this}, select(){return this}, eq:vi.fn().mockReturnThis(), order(){return this}, lt:vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(), lte: vi.fn().mockReturnThis(), range: vi.fn(),
  }
  return {query, read: () => payHistory(query as unknown as SupabaseClient,'company','2027-01-15')}
}

describe('L6–7 payroll history', () => {
  it.each([6100,6500,0])('uses actual withholding of %i for both payslips', async tax => {
    const {query,read} = historyQuery()
    const prior = {...pay, tax_withheld_override:tax}
    query.range.mockResolvedValue({data:[prior],error:null})
    const row = (await read()).get('emp')!
    expect(query.gte).toHaveBeenCalledWith('salary_run.payment_date','2027-01-01')
    expect(query.lte).toHaveBeenCalledWith('salary_run.payment_date','2027-01-15')
    expect(effectiveYearTotals({...prior,ytd_tax:6300,ytd_net:14700})).toEqual({ytdTax:tax,ytdNet:21000-tax})
    expect(effectiveYearTotals({...pay,ytd_tax:row.tax+6300,ytd_net:row.net+14700}))
      .toEqual({ytdTax:tax+6300,ytdNet:35700-tax})
  })
  it('loads the final partial page and accepts a genuinely empty year', async () => {
    const {query,read} = historyQuery()
    query.range.mockResolvedValueOnce({data:[],error:null})
      .mockResolvedValueOnce({data:Array(1000).fill(pay),error:null})
      .mockResolvedValueOnce({data:[pay],error:null})
    expect((await read()).size).toBe(0)
    expect((await read()).get('emp')?.gross).toBe(21000 * 1001)
    expect(query.range).toHaveBeenLastCalledWith(1000,1999)
  })
  it('uses only complete pre-withdrawal accruals as the fee rounding base', async () => {
    const {query,read} = historyQuery()
    const earned = {...pay, vacation_earned: 188.13}
    query.range.mockResolvedValueOnce({data:[earned,{...pay, vacation_earned: 188.12}], error:null})
      .mockResolvedValueOnce({data:[earned,pay,earned],error:null})
    expect((await read()).get('emp')?.vacationEarned).toBe(376.25)
    expect((await read()).get('emp')?.vacationEarned).toBeUndefined()
  })
  it('rejects a failed second page, never using partial totals', async () => {
    const {query,read} = historyQuery()
    query.range.mockResolvedValueOnce({data:Array(1000).fill(pay),error:null})
      .mockResolvedValueOnce({data:null,error:{message:'unavailable'}})
    await expect(read()).rejects.toThrow('Lönehistorik')
  })
  it('rejects excessive withholding and negative net pay per employee', () => {
    expect(effectivePay({...pay, tax_withheld_override:21001}).valid).toBe(false)
    expect(effectivePay({...pay, net_salary:-800}).valid).toBe(false)
  })
})

it('L3 recognizes old deduction rows and preserves flags on amount-only edits', () => {
  expect(isNetDeduction({item_type:'net_deduction_advance',is_net_deduction:false})).toBe(true)
  expect(isNetDeduction({item_type:'correction',is_net_deduction:false})).toBe(false)
  expect(UpdateSalaryLineItemSchema.parse({amount:-300})).toEqual({amount:-300})
})

describe('L1 booked monthly contribution bases', () => {
  it.each([
    ['2026-04-04','2026-04-01','2026-05-01'],
    ['2026-12-29','2026-12-01','2027-01-01'],
  ])('reads the entire payment month of %s including booked later dates', async (date, start, end) => {
    const {query} = historyQuery()
    const previous = {employee_id:'emp',avgifter_basis:19000,avgifter_basis_override:20000}
    query.range.mockResolvedValue({data:[previous, {...previous,avgifter_basis_override:0}, {...previous,removed_from_agi:true},
      {employee_id:'emp',avgifter_basis:2000}, {employee_id:'other',avgifter_basis:3000}], error:null})
    const {byEmployee} = await bookedMonthBases(query as unknown as SupabaseClient,'company',date)
    expect(query.eq).toHaveBeenCalledWith('company_id','company')
    expect(query.eq).toHaveBeenCalledWith('salary_run.status','booked')
    expect(query.gte).toHaveBeenCalledWith('salary_run.payment_date',start)
    expect(query.lt).toHaveBeenCalledWith('salary_run.payment_date',end)
    expect(byEmployee.get('emp')).toBe(22000)
    expect(byEmployee.get('other')).toBe(3000)
  })

  it('fails on incomplete or negative booked contribution bases', async () => {
    const {query} = historyQuery()
    for (const basis of [null, -1, NaN]) {
      query.range.mockResolvedValue({data:[{employee_id:'emp',avgifter_basis:basis}],error:null})
      await expect(bookedMonthBases(query as unknown as SupabaseClient,'company','2026-06-02')).rejects.toThrow('ofullständigt')
    }
  })

  it('discards all pages if a later page fails', async () => {
    const {query} = historyQuery()
    query.range.mockResolvedValueOnce({data:Array(1000).fill({employee_id:'emp',avgifter_basis:10}),error:null})
      .mockResolvedValueOnce({data:null,error:{message:'failure'}})
    await expect(bookedMonthBases(query as unknown as SupabaseClient,'company','2026-06-02')).rejects.toThrow('avgiftsunderlag')
  })
})
