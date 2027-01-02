import { annualPaper } from './annual-review-fixture'
import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { getPool, withUserContext } from './setup'
import { insertAuthUser, insertCompany, insertCompanyMember, insertCompanySettings, insertDraftJournalEntry, insertFiscalPeriod } from './fixtures'

async function setup() {
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId })
  await insertCompanyMember({ userId, companyId, role: 'owner' })
  await insertCompanySettings({ companyId })
  const fiscalPeriodId = await insertFiscalPeriod({
    companyId, userId, periodStart: '2025-01-01', periodEnd: '2025-12-31', name: '2025',
  })
  const entry = await insertDraftJournalEntry({
    userId, companyId, fiscalPeriodId, entryDate: '2025-12-31', status: 'posted', voucherNumber: 1,
  })
  const ids = [companyId, fiscalPeriodId]
  const db = getPool()
  const close = () => db.query('update fiscal_periods set is_closed=true,closing_entry_id=$3 where company_id=$1 and id=$2', [...ids, entry])
  return { db, close, ids, entry, userId, companyId }
}

it('NE saves as the company owner, serializes revisions and checks the actual closed period', async () => {
  const { close, ids, entry, userId } = await setup()
  const draft = { source: 'a'.repeat(64), revision: randomUUID(), approved: false, input: { reviewed: false } }
  const answer = { ...draft, revision: randomUUID(), approved: true, closingEntryId: entry, input: { reviewed: true } }
  const save = 'select public.save_ne_review($1,$2,$3,$4)'
  const approve = (voucher: string) => withUserContext(userId, db => db.query(save, [...ids, null, { ...answer, closingEntryId: voucher }]))
  await expect(approve(entry)).rejects.toMatchObject({ message: 'NE_CLOSING_CHANGED' })
  await expect(withUserContext(userId, async db => {
    await db.query(save, [...ids, null, draft])
    await db.query(save, [...ids, null, draft])
  })).rejects.toMatchObject({ message: 'NE_REVIEW_CHANGED' })
  await close()
  await expect(approve(randomUUID())).rejects.toMatchObject({ message: 'NE_CLOSING_CHANGED' })
  await withUserContext(userId, async db => {
    await db.query(save, [...ids, null, draft])
    await db.query(save, [...ids, draft.revision, answer])
    const result = await db.query(`select answer, requires_review, answered_by from tax_declaration_questionnaire_answers
      where company_id=$1 and fiscal_period_id=$2 and declaration_type='NE' and question_key='ne_complete_v1'`, ids)
    expect(result.rows).toEqual([{ answer, requires_review: false, answered_by: userId }])
  })
})

it('K3 locks the signed PDF and the exact review while blocking digital submission, with K2 still requiring iXBRL', async () => {
  const { db, close, ids, userId, companyId } = await setup()
  await close()
  await db.query('insert into annual_report_projects(company_id,fiscal_period_id) values ($1,$2)', ids)
  const review = { supported_scope_confirmed: true, accounting_policies: 'K3' }
  await db.query(`insert into arsredovisning_narratives(company_id,fiscal_period_id,in_liquidation,report_framework,k3_review,annual_review,long_term_debt_over_five_years)
    values ($1,$2,false,'k3',$3,$4,0)`, [...ids,review,annualPaper.annual_review])
  await db.query(`insert into arsredovisning_signature_requests(company_id,fiscal_period_id,role,signer_name,status,signed_at)
    values ($1,$2,'styrelseledamot','Test','signed','2026-02-01')`, ids)
  const pdf = (await db.query(
    `insert into document_attachments(company_id,user_id,storage_path,file_name,mime_type,sha256_hash)
      values ($1,$2,$3,'test.pdf','application/pdf',repeat('a',64)) returning id`, [companyId,userId,companyId+'/test.pdf'])).rows[0].id
  const state = async () => (await db.query(
    `select document_revision::int as revision,status,annual_report_locked,submission_blocked
     from annual_report_projects where company_id=$1 and fiscal_period_id=$2`,ids)).rows[0]
  const formal = { framework: 'k3' }
  const snapshot = { ...annualPaper, accounting_framework: 'k3', company: { in_liquidation: false }, formal_report: formal, k3_review: review, k3_issues: [] }
  const finalize = async (delta: object = {}, revision?: number) => db.query(
    `select finalize_annual_report_version($1,$2,$3,$4,$5,$6,'{}',
      '{"preflight_status":"passed","blocking_issue_count":0,"archive_format":"k3_pdf"}',
      $7,null,repeat('a',64),null,repeat('a',64))`,
    [...ids,userId,revision ?? (await state()).revision,{ ...snapshot, ...delta },formal,pdf])
  await expect(finalize({ accounting_framework: 'k2' })).rejects.toMatchObject({ message: 'ANNUAL_REPORT_PREFLIGHT_REQUIRED' })
  await expect(finalize({ k3_review: { ...review, accounting_policies: 'other' } })).rejects.toMatchObject({ message: 'ANNUAL_REPORT_K3_ARCHIVE_MISMATCH' })
  await expect(finalize({ annual_review: { registered_capital_sek: 24999 } })).rejects.toMatchObject({ message: 'ANNUAL_REPORT_REVIEW_REQUIRED' })
  for (const delta of [{ booked_capital: 24999 }, { equity: 12499 }, { long_term_debt: 1 }, { wages_without_staff: true }]) {
    await expect(finalize({ review_basis: { ...annualPaper.review_basis, ...delta } }))
      .rejects.toMatchObject({ message: 'ANNUAL_REPORT_REVIEW_MISMATCH' })
  }
  const revision = (await state()).revision
  const write = () => db.query('update arsredovisning_narratives set k3_review=$3 where company_id=$1 and fiscal_period_id=$2', [...ids,review])
  review.accounting_policies = 'Ändrade principer'
  await write()
  expect((await state()).revision).toBeGreaterThan(revision)
  await expect(finalize({}, revision)).rejects.toMatchObject({ code: '40001' })
  await finalize()
  expect(await state()).toMatchObject({ status: 'signed', annual_report_locked: true, submission_blocked: true })
  await expect(write()).rejects.toMatchObject({ code: '55000' })
  const { rows } = await db.query(`select pdf_document_id,ixbrl_document_id,ixbrl_sha256,canonical_snapshot from annual_report_versions
    where company_id=$1 and fiscal_period_id=$2`,ids)
  expect(rows).toEqual([{ pdf_document_id: pdf, ixbrl_document_id: null, ixbrl_sha256: null, canonical_snapshot: snapshot }])
})
