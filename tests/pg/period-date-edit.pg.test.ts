import { expect, it } from 'vitest'
import { insertDraftJournalEntry, insertFiscalPeriod, seedCompany } from './fixtures'
import { getPool } from './setup'

it('F71 guards both adjacent years even without vouchers', async () => {
  const s = await seedCompany()
  const next = await insertFiscalPeriod({
    ...s,
    name: '2027',
    periodStart: '2027-01-01',
    periodEnd: '2027-12-31',
  })
  const db = getPool()
  await expect(
    db.query("update fiscal_periods set period_start='2027-02-01' where id=$1", [next]),
  ).rejects.toThrow('PERIOD_GAP')
  await expect(
    db.query("update fiscal_periods set period_end='2026-11-30' where id=$1", [s.fiscalPeriodId]),
  ).rejects.toThrow('PERIOD_GAP')
  await db.query("update fiscal_periods set period_end='2027-11-30' where id=$1", [next])
})

it('F71 keeps drafts inside a changed period and rechecks dates at posting', async () => {
  const s = await seedCompany()
  await insertDraftJournalEntry({ ...s, entryDate: '2026-01-10' })
  await expect(
    getPool().query("update fiscal_periods set period_start='2026-02-01' where id=$1", [s.fiscalPeriodId]),
  ).rejects.toThrow('PERIOD_HAS_ENTRIES')
  await expect(
    insertDraftJournalEntry({ ...s, entryDate: '2027-01-10', status: 'posted', voucherNumber: 1 }),
  ).rejects.toThrow('ENTRY_OUTSIDE_PERIOD')
})

it('F75 refuses to lock an unfinished draft', async () => {
  const s = await seedCompany()
  await insertDraftJournalEntry(s)
  await expect(
    getPool().query('update fiscal_periods set locked_at=now() where id=$1', [s.fiscalPeriodId]),
  ).rejects.toThrow('PERIOD_LOCK_HAS_DRAFTS')
})

it.each([100, -100])('F73 sums actual P&L for locked periods only (%i)', async (amount) => {
  const s = await seedCompany()
  const db = getPool()
  const lines = [
    { account_number: '1930', debit_amount: Math.max(amount, 0), credit_amount: Math.max(-amount, 0) },
    { account_number: '3001', debit_amount: Math.max(-amount, 0), credit_amount: Math.max(amount, 0) },
  ]
  await db.query("select public.__ye_post_entry($1,$2,$3,'2026-12-31','Resultat','manual','A',$4,null)", [
    s.companyId,
    s.userId,
    s.fiscalPeriodId,
    JSON.stringify(lines),
  ])
  const result = async () =>
    (await db.query("select unclosed_prior_result($1,'2027-01-01')::int as amount", [s.companyId])).rows[0]
      .amount
  expect(await result()).toBe(0)
  await db.query('update fiscal_periods set locked_at=now() where id=$1', [s.fiscalPeriodId])
  expect(await result()).toBe(amount)
  await db.query('update fiscal_periods set is_closed=true,closed_at=now() where id=$1', [s.fiscalPeriodId])
  expect(await result()).toBe(0)
})
