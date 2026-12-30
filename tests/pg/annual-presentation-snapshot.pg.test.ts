import { randomUUID } from 'node:crypto'
import { it, expect } from 'vitest'
import { withServiceRole } from './setup'
import { insertAuthUser, insertCompany, insertCompanyMember, insertCompanySettings, insertFiscalPeriod } from './fixtures'

it('F77 serializes competing changes, respects account capacity and retains revoked history', async () => {
  const userId = await insertAuthUser()
  const companyId = await insertCompany({createdBy:userId})
  await insertCompanyMember({companyId,userId,role:'owner'})
  await insertCompanySettings({companyId})
  const periodId = await insertFiscalPeriod({
    userId,companyId,periodStart:'2025-01-01',periodEnd:'2025-12-31',name:'2025',
  })
  const projectId = randomUUID()
  await withServiceRole(client => client.query(
    'INSERT INTO annual_report_projects(id, company_id, fiscal_period_id) VALUES ($1,$2,$3)',
    [projectId,companyId,periodId]))
  const add = (ids: string[], amount: number) => withServiceRole(async client => {
    const {rows} = await client.query(
      `SELECT public.add_annual_presentation_change($1,$2,$3,$4,$5,20,'2611',
        'OvrigaSkulder','OvrigaFordringarKortfristiga','Övriga fordringar',$6,'Avstämt mot huvudboken') AS saved`,
      [companyId,periodId,projectId,userId,ids,amount])
    return rows[0].saved
  })
  const results = await Promise.all([add([],17.55),add([],17.55)])
  expect(results.filter(Boolean)).toHaveLength(1)
  const first = results.find(Boolean)
  expect(await add([first.id],2.46)).toBeNull()
  const second = await add([first.id],2.45)
  expect(second.amount).toBe(2.45)
  await withServiceRole(client => client.query(
    `UPDATE annual_report_presentation_reclassifications SET revoked_at=now(),revoked_by=$1,
      revocation_reason='Rättat underlag vid omprov' WHERE company_id=$2 AND id=$3`,
    [userId,companyId,first.id]))
  expect(await add([first.id,second.id].sort(),17.55)).toBeNull()
  expect(await add([second.id],17.55)).toMatchObject({amount:17.55})
  const {rows} = await withServiceRole(client => client.query(
    `SELECT count(*)::int AS total, sum(amount) FILTER (WHERE revoked_at IS NULL)::float AS active,
       bool_or(creates_journal_entry) AS booked FROM annual_report_presentation_reclassifications
       WHERE company_id=$1 AND fiscal_period_id=$2`,[companyId,periodId]))
  expect(rows[0]).toEqual({total:3, active:20, booked:false})
})
