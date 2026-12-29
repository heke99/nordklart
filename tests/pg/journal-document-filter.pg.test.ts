import { it, expect } from 'vitest'
import { getPool } from './setup'
import { insertDraftJournalEntry, seedCompany } from './fixtures'

it('counts and filters missing documents before slicing a page, excluding exemptions and drafts', async () => {
  const s = await seedCompany()
  const db = getPool()
  const ids = []
  for (let voucherNumber = 1; voucherNumber <= 22; voucherNumber++) {
    ids.push(await insertDraftJournalEntry({ ...s, voucherNumber, status: 'posted' }))
  }
  await insertDraftJournalEntry(s)
  await db.query(`insert into public.document_attachments(company_id,user_id,journal_entry_id,storage_path,file_name,sha256_hash,file_size_bytes)
    select $1,$2,id,gen_random_uuid()::text,'a.pdf',repeat('a',64),1 from unnest($3::uuid[]) as t(id)`,
    [s.companyId, s.userId, ids.slice(0,20)])
  await db.query('insert into public.journal_entry_no_doc_required(company_id,user_id,journal_entry_id) values ($1,$2,$3)',
    [s.companyId, s.userId, ids[21]])
  const page = async (sort: string, missing: boolean, period: string | null) => (
    await db.query(`select entry->>'id' as id,total_count::int from public.list_journal_entries_with_documents(
      $1,$2,p_sort_date=>$3,p_limit=>20,p_series=>'A',p_missing_only=>$4)`, [s.companyId, period, sort, missing])).rows
  expect(await page('voucher_asc', false, null)).toHaveLength(20)
  for (const sort of ['voucher_asc','voucher_desc','asc','desc']) {
    expect(await page(sort, true, s.fiscalPeriodId)).toEqual([{ id: ids[20], total_count: 1 }])
  }
})
