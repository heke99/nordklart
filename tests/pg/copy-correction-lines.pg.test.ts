import { expect, it } from 'vitest'
import { editableLine, journalLineInput } from '@/lib/bookkeeping/edit-journal-line'
import { planCorrectionJournal, planReversalJournal } from '@/lib/bookkeeping/storno-plan'
import type { JournalEntryLine } from '@/types'
import { getPool, withServiceRole } from './setup'
import { seedCompany, insertChartAccounts } from './fixtures'

it('F58 reads back the copied draft, committed correction and audit linkage', async () => {
  const seed = await seedCompany()
  const { companyId, userId, fiscalPeriodId } = seed
  await insertChartAccounts({ ...seed, accountNumbers: ['6110', '6210', '1930'] })
  const day = '2026-03-15'
  const original = [
    {
      account_number: '6110',
      debit_amount: 123.45,
      credit_amount: 0,
      cost_center: 'CC1',
      project: 'P1',
      tax_code: 'I25',
    },
    {
      account_number: '1930',
      debit_amount: 0,
      credit_amount: 123.45,
      cost_center: 'CC2',
      project: 'P2',
      tax_code: null,
    },
  ].map((line) => ({
    ...line,
    currency: 'EUR',
    amount_in_currency: 10,
    exchange_rate: 12.345,
  })) as JournalEntryLine[]
  const inputs = original.map(editableLine)
  const copy = {
    source_type: 'manual',
    source_id: null,
    fiscal_period_id: fiscalPeriodId,
    entry_date: day,
    voucher_series: 'A',
    description: 'Kopia',
    lines: inputs.map(journalLineInput),
  }
  const draft = await withServiceRole(
    async (db) =>
      (
        await db.query(
          "select * from public.create_planned_draft_entry($1,$2,$3,array['manual'],$4,null,'TEST')",
          [companyId, userId, copy, day],
        )
      ).rows[0],
  )
  const read = async (id: string) =>
    (
      await getPool().query(
        `select account_number, debit_amount::float, credit_amount::float, cost_center, project, tax_code,
      currency, amount_in_currency::float, exchange_rate::float
      from journal_entry_lines where journal_entry_id=$1 order by sort_order`,
        [id],
      )
    ).rows
  expect(draft.status).toBe('draft')
  const persisted = await read(draft.id)
  expect(persisted).toEqual(original)
  await getPool().query("select commit_journal_entry($1,$2,'user_accept')", [companyId, draft.id])
  const edit = persisted.map(editableLine)
  edit[0].account_number = '6210'
  const reversal = planReversalJournal(draft, persisted, day)
  const correction = planCorrectionJournal(draft, edit.map(journalLineInput), fiscalPeriodId, day)
  const id = await withServiceRole(
    async (db) =>
      (
        await db.query("select reverse_journal_entry_v2($1,$2,$3,$4,$5,$6,$5)->>'correction_entry_id' id", [
          companyId,
          userId,
          draft.id,
          reversal,
          day,
          correction,
        ])
      ).rows[0].id,
  )
  expect(await read(id)).toEqual([{ ...original[0], account_number: '6210' }, original[1]])
  const audit = await getPool().query(
    'select distinct record_id from audit_log where company_id=$1 and record_id in ($2,$3)',
    [companyId, draft.id, id],
  )
  expect(audit.rows).toHaveLength(2)
})
