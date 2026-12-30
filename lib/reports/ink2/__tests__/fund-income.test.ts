import { describe, expect, it } from 'vitest'
import { estimatePeriodiseringsfondSchablon } from '../ink2-engine'
import { listExistingPeriodiseringsfonder, proposeAteforing } from '@/lib/bokslut/reserves/periodiseringsfond-service'

function ledger(rate: number | null, year: number) {
  const opening = { account_number:'2124', debit_amount:0, credit_amount:100000 }
  const reversal = { account_number:'2124', debit_amount:100000, credit_amount:0 }
  return {
    from(table: string) {
      let onlyOpening = false
      return {
        select(){ return this },
        eq(key: string, value: unknown) {
          if (key === 'tax_year') expect(value).toBe(year)
          if (key === 'journal_entries.source_type') onlyOpening = value === 'opening_balance'
          return this
        },
        in(){return this}, gte(){return this}, lte(){return this}, order(){return this},
        range() {
          expect(table).toBe('journal_entry_lines')
          return {data:onlyOpening ? [opening] : [opening, reversal], error:null}
        },
        maybeSingle() {
          expect(table).toBe('year_end_rulesets')
          return {data:rate === null ? null : {schablonintakt_rate:rate}, error:null}
        },
      }
    },
  } as never
}

describe('B5 opening funds after full reversal, IL 30:6a', () => {
  it.each([
    ['2025-07-01','2025-12-31',0.0196,980],
    ['2024-07-01','2025-06-30',0.0196,1960],
    ['2024-07-01','2025-12-31',0.0196,2940],
    ['2025-07-01','2026-06-30',0.0255,2550],
    ['2025-01-01','2025-06-30',0.001,250],
    ['2025-01-01','2025-12-31',0,500],
  ] as const)('compares INK2S with closing for %s to %s at %f', async (period_start,period_end,rate,expected)=>{
    const db = ledger(rate,Number(period_end.slice(0,4)))
    const funds = await listExistingPeriodiseringsfonder(db,'company',period_end,'current')
    const closing = proposeAteforing(funds,{schablonintaktRate:rate,period:{period_start,period_end}})
    const result = await estimatePeriodiseringsfondSchablon(db,'company','current',period_start,period_end)
    expect(closing.schablonintaktAmount).toBe(expected)
    expect(result).toEqual({openingFunds:100000,rate:Math.max(rate,0.005),amount:expected})
  })
  it('does not replace a missing ruleset with the floor',async()=>{
    expect(await estimatePeriodiseringsfondSchablon(ledger(null,2025),'c','p','2025-01-01','2025-12-31'))
      .toEqual({openingFunds:100000,rate:null,amount:0})
  })
  it('does not silently round a partial month to a full period', async()=>{
    const db = ledger(0.0196,2025)
    const period = {period_start:'2025-06-15',period_end:'2025-12-31'}
    const funds = await listExistingPeriodiseringsfonder(db,'c',period.period_end,'p')
    expect(()=>proposeAteforing(funds,{schablonintaktRate:0.0196,period})).toThrow('del av månad')
    await expect(estimatePeriodiseringsfondSchablon(db,'c','p',period.period_start,period.period_end)).rejects.toThrow('del av månad')
  })
})
