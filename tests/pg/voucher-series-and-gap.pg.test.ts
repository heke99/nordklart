import { expect, it } from 'vitest'
import { insertDraftJournalEntry, seedCompany } from './fixtures'
import { getPool } from './setup'

it('F04 applies series B before counting and paging in a mixed ledger', async () => {
  const s = await seedCompany()
  const db = getPool()
  await db.query(`WITH posted AS (
    INSERT INTO journal_entries (user_id,company_id,fiscal_period_id,entry_date,description,source_type,status,voucher_number,voucher_series)
    SELECT $1,$2,$3,CASE WHEN n<=60 THEN date '2026-02-01' ELSE date '2026-03-01' END,
      'series','manual','posted',(n-1)%60+1,CASE WHEN n<=60 THEN 'B' ELSE 'C' END
      FROM generate_series(1,120) n RETURNING id)
    INSERT INTO journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
    SELECT id,'1930',100,0 FROM posted UNION ALL SELECT id,'3001',0,100 FROM posted`,
  [s.userId, s.companyId, s.fiscalPeriodId])
  for (const [limit, offset, expected] of [[20, 0, 20], [50, 0, 50], [50, 50, 10]]) {
    const { rows } = await db.query(`select * from list_fiscal_period_entries_with_related(
      $1,$2,p_limit=>$3,p_offset=>$4,p_series=>'B')`, [s.companyId, s.fiscalPeriodId, limit, offset])
    expect(rows).toHaveLength(expected)
    expect(Number(rows[0].total_count)).toBe(60)
    expect(rows.map(r => [r.entry.voucher_series, r.entry.voucher_number])).toEqual(
      Array.from({ length: expected }, (_, i) => ['B', offset + i + 1]))
  }
})

it('F98 refuses a posted number, stale gap and partial range, allowing only the current exact gap', async () => {
  const s = await seedCompany()
  const db = getPool()
  const insert = (voucherNumber: number) => insertDraftJournalEntry({ ...s, status: 'posted', voucherSeries: 'B', voucherNumber })
  await insert(1)
  await insert(4)
  const explain = (from: number, to: number) => db.query(`
    insert into voucher_gap_explanations(company_id,user_id,fiscal_period_id,voucher_series,gap_start,gap_end,explanation)
    values ($1,$2,$3,'B',$4,$5,'Documented migration') returning id`,
    [s.companyId, s.userId, s.fiscalPeriodId, from, to])
  await expect(explain(1, 1)).rejects.toThrow('VOUCHER_GAP_NOT_FOUND')
  await expect(explain(2, 2)).rejects.toThrow('VOUCHER_GAP_NOT_FOUND')
  await insert(3)
  await expect(explain(2, 3)).rejects.toThrow('VOUCHER_GAP_NOT_FOUND')
  expect((await explain(2, 2)).rows).toHaveLength(1)
})
