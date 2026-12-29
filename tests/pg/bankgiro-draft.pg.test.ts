import { it, expect } from 'vitest'
import { getClient, getPool, withUserContext } from './setup'
import { insertAuthUser, insertCompanyMember, seedCompany } from './fixtures'

it('resumes only a current draft with the same provider and submits once locally', async () => {
  const { companyId, userId } = await seedCompany()
  const db = await getClient()
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [userId])
    await db.query(`insert into public.company_entitlements(company_id,feature_code,source,enabled)
      values ($1,'bankgiro.application','manual_override',true)`, [companyId])
    const { rows: providers } = await db.query("select id from public.payment_providers where status='active' order by id limit 2")
    const { rows: [app] } = await db.query(
      `select id,updated_at::text from public.request_bankgiro_application($1,$2,'draft',12345.67)`, [companyId, providers[0].id])
    const submit = (provider: string, version: string) => db.query(
      `select public.resume_bankgiro_draft($1,$2,$3,$4,'submitted',250000.75,'A','[]','{}','{}') as id`,
      [companyId, app.id, version, provider])
    await expect(submit(providers[1].id, app.updated_at)).rejects.toMatchObject({ code: 'P0002' })
    await expect(submit(providers[0].id, '2020-01-01')).rejects.toMatchObject({ code: 'P0002' })
    expect((await submit(providers[0].id, app.updated_at)).rows[0].id).toBe(app.id)
    await expect(submit(providers[0].id, app.updated_at)).rejects.toMatchObject({ code: '23505' })
    expect((await db.query('select status,expected_monthly_volume::text from public.bankgiro_applications where company_id=$1', [companyId])).rows)
      .toEqual([{ status: 'submitted', expected_monthly_volume: '250000.75' }])
  } finally {
    await db.query('reset request.jwt.claim.sub')
    db.release()
  }
}, 60000)

it('requires membership claims, a direct active manager and Bankgiro access when resuming', async () => {
  const { companyId, userId } = await seedCompany()
  const db = getPool()
  const viewer = await insertAuthUser()
  const limited = await insertAuthUser()
  const outsider = await insertAuthUser()
  await insertCompanyMember({ companyId, userId: viewer, role: 'viewer' })
  await insertCompanyMember({ companyId, userId: limited, role: 'admin' })
  await db.query("update company_members set status='active_limited' where company_id=$1 and user_id=$2", [companyId, limited])
  const { rows: [provider] } = await db.query("select id from public.payment_providers where status='active' order by id limit 1")
  await db.query(`insert into public.company_entitlements(company_id,feature_code,source,enabled)
    values ($1,'bankgiro.application','manual_override',true)`, [companyId])
  await withUserContext(userId, async client => {
    const { rows: [app] } = await client.query(
      "select id,updated_at::text from public.request_bankgiro_application($1,$2,'draft',12345.67)", [companyId, provider.id])
    const { rows } = await client.query(
      "select public.resume_bankgiro_draft($1,$2,$3,$4,'draft',200,'A','[]','{}','{}') as id",
      [companyId, app.id, app.updated_at, provider.id])
    expect(rows[0].id).toBe(app.id)
  })
  // Authorization runs before the operation can modify any draft.
  const resume = (actor: string) => withUserContext(actor, client => client.query(
    "select public.resume_bankgiro_draft($1,gen_random_uuid(),now(),$2,'draft',200,'A','[]','{}','{}')",
    [companyId, provider.id]))
  await expect(resume(outsider)).rejects.toMatchObject({ code: '42501', message: expect.stringContaining('not a member') })
  await expect(resume(viewer)).rejects.toMatchObject({ code: '42501' })
  await expect(resume(limited)).rejects.toMatchObject({ code: '42501' })
  await db.query("update company_entitlements set enabled=false where company_id=$1 and feature_code='bankgiro.application'", [companyId])
  await expect(resume(userId)).rejects.toMatchObject({ code: '42501' })
}, 60000)
