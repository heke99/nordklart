import { expect, it } from 'vitest'
import { insertDraftJournalEntry, seedCompany } from './fixtures'
import { getPool } from './setup'

it('F69 sums 1,001 linked documents in one result, excluding other years and drafts', async () => {
  const s = await seedCompany()
  const posted = await insertDraftJournalEntry({...s, status:'posted',voucherNumber:1})
  const draft = await insertDraftJournalEntry(s)
  const db = getPool()
  await db.query(`insert into document_attachments(company_id,user_id,journal_entry_id,storage_path,file_name,sha256_hash,file_size_bytes)
    select $1,$2,case when i=1002 then $4::uuid else $3::uuid end,
      gen_random_uuid()::text, 'test.pdf', lpad(to_hex(i),64,'0'), i
    from generate_series(1,1002) i`,[s.companyId,s.userId,posted,draft])
  const totals = async (period: string | null) => (await db.query(
    'select document_count::int, document_bytes::int from archive_document_totals($1,$2)', [s.companyId,period])).rows[0]
  expect(await totals(s.fiscalPeriodId)).toEqual({document_count:1001,document_bytes:501501})
  expect(await totals(null)).toEqual({document_count:1002,document_bytes:502503})
  expect(await totals(crypto.randomUUID())).toEqual({document_count:0,document_bytes:0})
})
