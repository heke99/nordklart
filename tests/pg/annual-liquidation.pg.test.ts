import { annualPaper } from './annual-review-fixture'
import { expect, it } from 'vitest'
import { getClient, getPool } from './setup'
import { insertAuthUser, insertCompany, insertCompanyMember, insertCompanySettings, insertDraftJournalEntry, insertFiscalPeriod } from './fixtures'

it('Å4 requires explicit matching liquidation answers at finalization and preserves the signed report', async () => {
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId })
  await insertCompanyMember({ userId, companyId, role: 'owner' })
  await insertCompanySettings({ companyId })
  const fiscalPeriodId = await insertFiscalPeriod({
    companyId, userId, periodStart: '2023-01-01', periodEnd: '2023-12-31', name: '2023',
  })
  const entry = await insertDraftJournalEntry({
    userId, companyId, fiscalPeriodId, entryDate: '2023-12-31', status: 'posted', voucherNumber: 1,
  })
  const ids = [companyId, fiscalPeriodId]
  const db = getPool()
  await db.query('update fiscal_periods set is_closed=true,closing_entry_id=$3 where company_id=$1 and id=$2', [...ids, entry])
  await db.query('insert into annual_report_projects(company_id,fiscal_period_id) values ($1,$2)', ids)
  await db.query(`insert into arsredovisning_signature_requests(company_id,fiscal_period_id,role,signer_name,status,signed_at)
    values ($1,$2,'styrelseledamot','Test','signed','2024-02-01')`, ids)
  const file = async (name: string, mime: string, letter: string) => (await db.query(
    `insert into document_attachments(company_id,user_id,storage_path,file_name,mime_type,sha256_hash)
      values ($1,$2,$3,$4,$5,repeat($6,64)) returning id`, [companyId,userId,companyId+'/'+name,name,mime,letter])).rows[0].id
  const pdf = await file('test.pdf','application/pdf','a')
  const ix = await file('test.xhtml','application/xhtml+xml','b')
  const state = async () => (await db.query(
    `select document_revision::int as revision,status,preflight_status,annual_report_locked,submission_blocked
     from annual_report_projects where company_id=$1 and fiscal_period_id=$2`,ids)).rows[0]
  const finalize = async (answer: unknown, revision?: number, paper = annualPaper) => db.query(
    `select finalize_annual_report_version($1,$2,$3,$4,$5,'{}','{}',
      '{"preflight_status":"passed","blocking_issue_count":0,"pdf_ixbrl_match":true}',
      $6,$7,repeat('a',64),repeat('b',64),repeat('c',64))`,
    [...ids,userId,revision ?? (await state()).revision,{ ...paper, accounting_framework: 'k2', company: { in_liquidation: answer } },pdf,ix])
  const write = (value: boolean | null) => db.query(
    'update arsredovisning_narratives set in_liquidation=$3 where company_id=$1 and fiscal_period_id=$2', [...ids, value])
  const invalid = { code: '23514', message: 'ANNUAL_REPORT_LIQUIDATION_CHECK_REQUIRED' }
  await expect(finalize(false)).rejects.toMatchObject(invalid)
  const legacy = await db.query('insert into arsredovisning_narratives(company_id,fiscal_period_id) values ($1,$2) returning in_liquidation', ids)
  expect(legacy.rows[0].in_liquidation).toBeNull()
  await expect(finalize(false)).rejects.toMatchObject(invalid)
  await write(true)
  await expect(finalize(false)).rejects.toMatchObject(invalid)
  await write(false)
  await expect(finalize(false)).rejects.toMatchObject({ message: 'ANNUAL_REPORT_REVIEW_REQUIRED' })
  await db.query('update arsredovisning_narratives set annual_review=$3,long_term_debt_over_five_years=0 where company_id=$1 and fiscal_period_id=$2', [...ids, annualPaper.annual_review])
  for (const changes of [{ deferred_tax: true }, { equity: 12499.99 }, { booked_capital: 24999.99 },
    { long_term_debt: 1 }, { wages_without_staff: true }]) {
    const paper = { ...annualPaper, review_basis: { ...annualPaper.review_basis, ...changes } }
    await expect(finalize(false, undefined, paper)).rejects.toMatchObject({
      code: '23514', message: 'ANNUAL_REPORT_REVIEW_MISMATCH',
    })
  }
  await db.query(`update annual_report_projects set status='ready_for_finalization', preflight_status='passed'
    where company_id=$1 and fiscal_period_id=$2`, ids)
  const priorReview = await state()
  await db.query(`update arsredovisning_narratives set long_term_debt_over_five_years=500000
    where company_id=$1 and fiscal_period_id=$2`, ids)
  expect(await state()).toMatchObject({
    status: 'draft', preflight_status: 'not_run', submission_blocked: true, revision: priorReview.revision + 1,
  })
  await expect(finalize(false)).rejects.toMatchObject({ message: 'ANNUAL_REPORT_REVIEW_MISMATCH' })
  await db.query(`update arsredovisning_narratives set long_term_debt_over_five_years=0
    where company_id=$1 and fiscal_period_id=$2`, ids)
  for (const answer of [undefined, null, true, 'false', 0]) await expect(finalize(answer)).rejects.toMatchObject(invalid)
  const before = await state()
  await db.query(`update annual_report_projects set status='ready_for_finalization', preflight_status='passed'
    where company_id=$1 and fiscal_period_id=$2`, ids)
  await write(null)
  expect(await state()).toMatchObject({ status: 'draft', preflight_status: 'not_run', submission_blocked: true, revision: before.revision + 1 })
  await write(false)
  await expect(finalize(false, before.revision)).rejects.toMatchObject({ code: '40001' })
  const editor = await getClient()
  try {
    await editor.query('begin')
    await editor.query('select id from arsredovisning_narratives where company_id=$1 and fiscal_period_id=$2 for update', ids)
    await expect(finalize(false)).rejects.toMatchObject({ code: '40001', message: 'ANNUAL_REPORT_DOCUMENT_CHANGED_DURING_FINALIZATION' })
  } finally {
    await editor.query('rollback')
    editor.release()
  }
  await finalize(false)
  expect(await state()).toMatchObject({ status: 'signed', annual_report_locked: true, submission_blocked: false })
  await expect(write(true)).rejects.toMatchObject({ code: '55000', message: 'ANNUAL_REPORT_LOCKED_CREATE_NEW_VERSION_REQUIRED' })
  const { rows } = await db.query(`select canonical_snapshot from annual_report_versions
    where company_id=$1 and fiscal_period_id=$2`, ids)
  expect(rows).toEqual([{ canonical_snapshot: { ...annualPaper, accounting_framework: 'k2', company: { in_liquidation: false } } }])
})
