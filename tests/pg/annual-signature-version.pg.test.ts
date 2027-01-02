import { annualPaper } from './annual-review-fixture'
import { expect, it } from 'vitest'
import { getClient } from './setup'
import { insertAuthUser, insertCompany, insertCompanyMember, insertFiscalPeriod } from './fixtures'

it('F140 checks real Swedish dates and rotates requests without editing the signed version or audit history', async () => {
  const user = await insertAuthUser()
  const company = await insertCompany({ createdBy: user })
  await insertCompanyMember({ userId: user, companyId: company, role: 'owner' })
  const period = await insertFiscalPeriod({
    userId: user,
    companyId: company,
    periodStart: '2023-01-01',
    periodEnd: '2023-12-31',
    name: '2023',
  })
  const db = await getClient()
  try {
    await db.query('begin')
    await db.query("set local time zone 'Europe/Stockholm'")
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [user])
    const ids = [company, period]
    await db.query('insert into annual_report_projects(company_id,fiscal_period_id) values ($1,$2)', ids)
    await db.query(
      `insert into arsredovisning_signature_requests(company_id,fiscal_period_id,role,signer_name)
      values ($1,$2,'styrelseledamot','Anna')`,
      ids,
    )
    const sign = (sqlDate: string) =>
      db.query(
        `update arsredovisning_signature_requests set
      status='signed',signed_at=${sqlDate},bankid_signature_data='{"test":true}' where company_id=$1`,
        [company],
      )
    const reject = async (operation: () => Promise<unknown>) => {
      await db.query('savepoint invalid_date')
      await expect(operation()).rejects.toMatchObject({ code: '23514', message: 'ANNUAL_REPORT_DATE_ORDER' })
      await db.query('rollback to invalid_date')
    }
    await reject(() => sign("'2023-12-31'"))
    await reject(() => sign('current_date + 1'))
    await db.query('savepoint valid_date')
    await sign('current_date')
    await db.query('rollback to valid_date')
    await sign("'2023-12-31 23:30:00+00'")
    await db.query(
      `insert into arsredovisning_narratives(company_id,fiscal_period_id,report_date,agm_date,agm_accounts_adopted,certificate_signed_at,in_liquidation,annual_review,long_term_debt_over_five_years)
      values ($1,$2,'2024-01-01','2024-09-10',true,'2024-09-11',false,$3,0)`,
      [...ids, annualPaper.annual_review],
    )
    for (const set of [
      "report_date='2024-01-02'",
      "agm_date='2024-09-12'",
      'certificate_signed_at=current_date+1',
    ]) {
      await reject(() =>
        db.query('update arsredovisning_narratives set ' + set + ' where company_id=$1', [company]),
      )
    }
    await db.query(
      `insert into document_attachments(company_id,user_id,storage_path,file_name,sha256_hash)
      values ($1,$2,'test.pdf','test.pdf',repeat('a',64))`,
      [company, user],
    )
    await db.query(
      `insert into annual_report_versions(project_id,company_id,fiscal_period_id,version_number,status,
      canonical_snapshot,core_amounts,validation_report,pdf_document_id,pdf_sha256,combined_sha256,signed_at)
      select p.id,p.company_id,p.fiscal_period_id,1,'signed',$2,'{}','{}',d.id,d.sha256_hash,repeat('b',64),now()
      from annual_report_projects p join document_attachments d using(company_id) where p.company_id=$1`,
      [company, { ...annualPaper, original: true, accounting_framework: 'k2', company: { in_liquidation: false } }],
    )
    await db.query(
      `update annual_report_projects set current_version_id=(select id from annual_report_versions where company_id=$1),
      status='signed',annual_report_locked=true where company_id=$1`,
      [company],
    )
    const rows = async (table: string) =>
      (
        await db.query('select to_jsonb(t) as j from ' + table + ' t where company_id=$1 order by id', [
          company,
        ])
      ).rows.map((r) => r.j)
    const old = await rows('arsredovisning_signature_requests')
    const events = await rows('annual_report_audit_events')
    const versions = await rows('annual_report_versions')
    const files = await rows('document_attachments')
    await db.query("select create_new_annual_report_draft($1,$2,$3,'Fel underskriftsdag')", [...ids, user])
    expect(await rows('annual_report_versions')).toEqual(versions)
    expect(await rows('document_attachments')).toEqual(files)
    expect(await rows('annual_report_audit_events')).toEqual(expect.arrayContaining(events))
    expect(await rows('annual_report_projects')).toMatchObject([
      { status: 'draft', current_version_id: null, annual_report_locked: false },
    ])
    const [fresh] = await rows('arsredovisning_signature_requests')
    expect(fresh).toMatchObject({
      status: 'pending',
      signed_at: null,
      bankid_signature_data: null,
      signer_name: 'Anna',
    })
    expect(fresh.id).not.toEqual(old[0].id)
    expect(await rows('annual_report_signature_history')).toMatchObject([
      { prior_version_id: versions[0].id, old_signature: old[0], replacement_request_id: fresh.id },
    ])
    expect(await rows('arsredovisning_narratives')).toMatchObject([
      { agm_date: null, report_date: null, agm_accounts_adopted: false, certificate_signed_at: null },
    ])
    expect(
      (
        await db.query(
          "update arsredovisning_signature_requests set status='signed',signed_at=now() where id=$1",
          [old[0].id],
        )
      ).rowCount,
    ).toBe(0)
    await sign('current_date')
    expect(await rows('annual_report_versions')).toEqual(versions)
    expect(await rows('annual_report_signature_history')).toMatchObject([{ old_signature: old[0] }])
  } finally {
    await db.query('rollback')
    db.release()
  }
})
