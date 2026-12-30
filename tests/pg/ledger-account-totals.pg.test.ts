import { it, expect } from 'vitest'
import { getPool, withServiceRole, withUserContext } from './setup'
import { insertDraftJournalEntry } from './fixtures'
import { seedSettlementCompany } from './settlement-fixtures'

it('aggregates more than 1000 entries and includes both sides of a storno across month boundaries', async () => {
  const s = await seedSettlementCompany()
  const original = await insertDraftJournalEntry({ ...s, entryDate: '2026-03-31', status: 'posted', voucherNumber: 1100 })
  await withServiceRole((c) => c.query(`SELECT public.reverse_journal_entry_v2($1,$2,$3,$4,'2026-04-01')`, [
    s.companyId, s.userId, original, {
      fiscal_period_id: s.fiscalPeriodId, entry_date: '2026-04-01', source_type: 'storno',
      source_id: original, description: 'Storno mars',
      lines: [
        { account_number: '1930', debit_amount: 0, credit_amount: 1000 },
        { account_number: '3001', debit_amount: 1000, credit_amount: 0 },
      ],
    },
  ]))
  await getPool().query(`WITH e AS (
    INSERT INTO public.journal_entries
      (user_id,company_id,fiscal_period_id,voucher_number,voucher_series,entry_date,description,source_type,status)
    SELECT $1,$2,$3,n,'B','2026-04-05','Test','manual','posted' FROM generate_series(1,1001) AS n RETURNING id
  )
  INSERT INTO public.journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
    SELECT id,'1930',125,0 FROM e UNION ALL SELECT id,'3001',0,125 FROM e`, [s.userId,s.companyId,s.fiscalPeriodId])
  await withUserContext(s.userId, async (c) => {
    const { rows } = await c.query(`SELECT public.ledger_account_totals($1,'1930','1930',NULL,NULL,true) AS r,
      public.ledger_account_totals($1,'1930','3001','2026-04-04','2026-04-06') AS short`, [s.companyId])
    expect(rows[0].r).toEqual({
      totals: [{ account_number: '1930', debit: 126125, credit: 1000, net: 125125 }],
      monthly: [
        { month: '2026-03', account_number: '1930', debit: 1000, credit: 0, net: 1000 },
        { month: '2026-04', account_number: '1930', debit: 125125, credit: 1000, net: 124125 },
      ],
    })
    expect(rows[0].short).toEqual({ totals: [
      { account_number: '1930', debit: 125125, credit: 0, net: 125125 },
      { account_number: '3001', debit: 0, credit: 125125, net: -125125 },
    ] })
  })
}, 30000)
