import { expect, it } from 'vitest'
import { insertDraftJournalEntry, insertFiscalPeriod, seedCompany } from './fixtures'
import { getPool } from './setup'

it('F71 guards both adjacent years even without vouchers', async () => {
  const s = await seedCompany()
  const next = await insertFiscalPeriod({ ...s, name: '2027', periodStart: '2027-01-01', periodEnd: '2027-12-31' })
  const db = getPool()
  await expect(db.query("update fiscal_periods set period_start='2027-02-01' where id=$1",[next])).rejects.toThrow('PERIOD_GAP')
  await expect(db.query("update fiscal_periods set period_end='2026-11-30' where id=$1",[s.fiscalPeriodId])).rejects.toThrow('PERIOD_GAP')
  await db.query("update fiscal_periods set period_end='2027-11-30' where id=$1",[next])
})

it('F71 keeps drafts inside a changed period and rechecks dates at posting', async () => {
  const s = await seedCompany()
  await insertDraftJournalEntry({...s,entryDate:'2026-01-10'})
  await expect(getPool().query("update fiscal_periods set period_start='2026-02-01' where id=$1",[s.fiscalPeriodId])).rejects.toThrow('PERIOD_HAS_ENTRIES')
  await expect(insertDraftJournalEntry({...s,entryDate:'2027-01-10',status:'posted',voucherNumber:1})).rejects.toThrow('ENTRY_OUTSIDE_PERIOD')
})
