import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { getPool, withServiceRole } from './setup'
import {
  insertAuthUser, insertCompany, insertCompanyMember, insertCompanySettings,
  insertFiscalPeriod, insertDraftJournalEntry, satisfyManualCashReconciliation,
} from './fixtures'

// The first SIE upload cannot create a successor. A new period created
// afterwards can therefore have real carried balances but no linked opening.
async function importYear(companyId: string, userId: string, year: number, postings: [string, string, number][]) {
  const pool = getPool()
  const periodStart = `${year}-01-01`
  const periodEnd = `${year}-12-31`
  const fiscalPeriodId = await insertFiscalPeriod({ companyId, userId, periodStart, periodEnd, name: String(year) })
  const importId = randomUUID()
  await pool.query(
    `INSERT INTO public.sie_imports
       (id, user_id, company_id, filename, file_hash, sie_type, fiscal_year_start,
        fiscal_year_end, status, fiscal_period_id, org_number)
     SELECT $1,$2,id,'test.se',$4,4,$5,$6,'pending',$7,org_number FROM public.companies WHERE id=$3`,
    [importId, userId, companyId, randomUUID(), periodStart, periodEnd, fiscalPeriodId],
  )
  for (const [index, [debit, credit, value]] of postings.entries()) {
    const date = `${year}-12-${String(20 + index)}`
    const voucher = {
      voucher_series: 'A', external_reference: `A:${index + 1}:${date}`, entry_date: date,
      source_voucher_series: 'A', source_voucher_number: String(index + 1), description: 'SIE',
      source_type: 'import',
      lines: [
        { account_number: debit, debit_amount: value, credit_amount: 0 },
        { account_number: credit, debit_amount: 0, credit_amount: value },
      ],
    }
    await pool.query(
      'INSERT INTO public.sie_import_staging (import_id,company_id,row_index,voucher) VALUES ($1,$2,$3,$4)',
      [importId, companyId, index, voucher],
    )
  }
  const { rows } = await pool.query('SELECT public.finalize_sie_import($1,$2,$3,$4) AS result',
    [companyId, importId, userId, { skip_duplicates: true, expected_voucher_count: postings.length, create_next_period: false }])
  expect(rows[0].result.posted).toBe(postings.length)
  // The importer records completion after the file archive succeeds.
  // Use synthetic archive metadata only, without contacting Storage.
  await pool.query(
    "UPDATE public.sie_imports SET status='completed', file_storage_path=$2 WHERE id=$1",
    [importId, `${companyId}/${importId}/test.se`],
  )
  return fiscalPeriodId
}

it.each([1000, 0])('blocks losing a derived opening at close with prior 2099 of %s', async previousResult => {
  const pool = getPool()
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId })
  await insertCompanyMember({ companyId, userId, role: 'owner' })
  await insertCompanySettings({ companyId })
  const postings: [string, string, number][] = [['1930', '2081', 25000]]
  if (previousResult) postings.push(['1930', '3001', previousResult], ['8999', '2099', previousResult])
  await importYear(companyId, userId, 2024, postings)
  const fiscalPeriodId = await insertFiscalPeriod({
    companyId, userId, name: '2025', periodStart: '2025-01-01', periodEnd: '2025-12-31',
  })
  const id = await insertDraftJournalEntry({ companyId, userId, fiscalPeriodId, entryDate: '2025-03-01' })
  await pool.query(`INSERT INTO public.journal_entry_lines (journal_entry_id,account_number,debit_amount,credit_amount)
    VALUES ($1,'1930',500,0), ($1,'3001',0,500)`, [id])
  await pool.query('SELECT public.commit_journal_entry($1,$2)', [companyId, id])
  const ids = [companyId, fiscalPeriodId, userId]
  await pool.query(
    `INSERT INTO public.one_time_purchases
      (company_id,product_id,purchase_type,status,fiscal_period_id,permanent_access,access_starts_at,paid_at,created_by)
     SELECT $1,product_id,'year_end','active',$2,true,now(),now(),$3
     FROM public.platform_price_plans WHERE code='year_end_one_time' LIMIT 1`, ids)
  const opening = await pool.query(
    `SELECT p.opening_balance_entry_id, p.continuity_verified,
        jsonb_object_agg(b.account_number, b.debit-b.credit) AS balances
     FROM public.fiscal_periods p
     CROSS JOIN LATERAL public.compute_prior_opening_balances(p.company_id, p.period_start) b
     WHERE p.company_id=$1 AND p.id=$2 GROUP BY p.id`, [companyId, fiscalPeriodId])
  expect(opening.rows[0]).toEqual({
    opening_balance_entry_id: null, continuity_verified: null,
    balances: { '1930': 25000 + previousResult, '2081': -25000, ...(previousResult ? { '2099': -previousResult } : {}) },
  })
  await satisfyManualCashReconciliation({ companyId, fiscalPeriodId, userId })
  const blockers = await pool.query('SELECT code FROM public.year_end_db_blockers($1,$2)', [companyId, fiscalPeriodId])
  expect.soft(blockers.rows).toEqual([{ code: 'derived_opening_balance_unverified' }])
  async function close() {
    const preview = await pool.query("SELECT public.create_year_end_preview($1,$2,$3,'{}') AS result", ids)
    return withServiceRole(async db => (await db.query(
      "SELECT public.execute_year_end_closing($1,$2,$3,'derived',NULL,$4,$5) AS result",
      [...ids, preview.rows[0].result.preview_id, randomUUID()],
    )).rows[0].result)
  }
  await expect.soft(close()).rejects.toThrow(/derived_opening_balance_unverified/)
  // Previously 1930 had only 500 instead of 25,500 / 26,500. 2081 was absent
  // and continuity_verified was true despite the lost opening balances.
  const next = await pool.query(
    `SELECT p.continuity_verified, jsonb_object_agg(l.account_number,l.debit_amount-l.credit_amount) AS balances
     FROM public.fiscal_periods p JOIN public.journal_entry_lines l ON l.journal_entry_id=p.opening_balance_entry_id
     WHERE p.company_id=$1 AND p.previous_period_id=$2 GROUP BY p.id`, [companyId, fiscalPeriodId])
  expect.soft(next.rows).toEqual([])
  const current = await pool.query('SELECT is_closed,closing_entry_id FROM public.fiscal_periods WHERE id=$1', [fiscalPeriodId])
  expect(current.rows).toEqual([{ is_closed: false, closing_entry_id: null }])
})

it.each([0, 0.01])('checks each derived balance after offsetting prior activity, remaining %s', async amount => {
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId })
  await insertCompanyMember({ companyId, userId, role: 'owner' })
  await insertCompanySettings({ companyId })
  await importYear(companyId, userId, 2024, [['1930', '2081', 100], ['2081', '1930', 100 - amount]])
  const fiscalPeriodId = await insertFiscalPeriod({
    companyId, userId, name: '2025', periodStart: '2025-01-01', periodEnd: '2025-12-31',
  })
  const { rows } = await getPool().query(
    `SELECT detail_count FROM public.year_end_db_blockers($1,$2)
     WHERE code='derived_opening_balance_unverified'`, [companyId, fiscalPeriodId])
  expect(rows).toEqual(amount === 0 ? [] : [{ detail_count: 2 }])
})
