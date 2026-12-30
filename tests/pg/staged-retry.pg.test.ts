import { expect, it } from 'vitest'
import { insertAuthUser, insertCompany, insertCompanyMember, insertFiscalPeriod } from '@/tests/pg/fixtures'
import { getPool, withServiceRole } from '@/tests/pg/setup'

it('retries the same accrual once and retains history on edit, revert and clear', async () => {
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId })
  await insertCompanyMember({ companyId, userId, role: 'owner' })
  const period = await insertFiscalPeriod({ userId, companyId, name: '2025', periodStart: '2025-01-01', periodEnd: '2025-12-31' })
  const stage = (amount: number) => withServiceRole(async c => {
    const items = amount ? [{
      stable_key: 'fee', adjustment_kind: 'audit_fee', description: 'Arvode', idempotency_key: 'fee',
      journal_lines: [{ account_number: '6420', debit_amount: amount }, { account_number: '2992', credit_amount: amount }],
    }] : []
    const { rows } = await c.query("select public.stage_year_end_adjustments($1,$2,$3,'accrual',$4) as result",
      [companyId, period, userId, JSON.stringify(items)])
    return rows[0].result
  })
  const [first, retry] = await Promise.all([stage(125.49), stage(125.49)])
  expect(retry).toEqual(first)
  expect(await stage(126)).not.toEqual(first)
  expect(await stage(125.49)).not.toEqual(first)
  expect(await stage(0)).toEqual(await stage(0))
  const { rows } = await getPool().query('select status from public.year_end_staged_adjustments where company_id=$1', [companyId])
  expect(rows.map(r => r.status)).toEqual(['cancelled', 'cancelled', 'cancelled'])
})
