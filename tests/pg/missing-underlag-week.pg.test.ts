import { expect, it } from 'vitest'
import { getPool } from './setup'
import { seedCompany, insertAuthUser, insertDraftJournalEntry } from './fixtures'

it('reserves one attempt per Swedish calendar week under concurrent cron calls', async () => {
  const user = await insertAuthUser()
  const reserve = (time: string) => getPool().query(
    `insert into public.notification_log(user_id,notification_type,reference_id,days_before,delivery_status,sent_at)
     values ($1,'missing_underlag',$1,0,'pending',$2)
     on conflict do nothing returning id`, [user, time],
  )
  const attempts = await Promise.all([reserve('2026-03-29T21:59:58Z'), reserve('2026-03-29T21:59:59Z')])
  expect(attempts.map(r => r.rowCount).sort()).toEqual([0,1])
  await getPool().query("update public.notification_log set delivery_status='failed' where user_id=$1", [user])
  expect((await reserve('2026-03-29T21:59:59Z')).rowCount).toBe(0)
  expect((await reserve('2026-03-29T22:00:00Z')).rowCount).toBe(1)
  expect((await reserve('2026-04-04T22:00:00Z')).rowCount).toBe(0)
})

it('only counts posted vouchers without current attachments or exemptions for active members', async () => {
  const s = await seedCompany()
  const db = getPool()
  const first = await insertDraftJournalEntry({ ...s, status:'posted', voucherNumber:1 })
  const second = await insertDraftJournalEntry({ ...s, status:'posted', voucherNumber:2 })
  await insertDraftJournalEntry(s)
  const count = async () => (await db.query(
    'select missing_count::int as n from public.missing_underlag_reminders where user_id=$1', [s.userId],
  )).rows[0]?.n ?? 0
  expect(await count()).toBe(2)
  await db.query('insert into public.journal_entry_no_doc_required(journal_entry_id,company_id,user_id) values($1,$2,$3)',
    [first, s.companyId, s.userId])
  expect(await count()).toBe(1)
  await db.query(
    `insert into public.document_attachments
      (journal_entry_id,user_id,company_id,storage_path,file_name,file_size_bytes,mime_type,sha256_hash,uploaded_by,upload_source)
     values ($1,$2,$3,$4,'doc.pdf',100,'application/pdf',repeat('a',64),$2,'file_upload')`,
    [second,s.userId,s.companyId,second+'.pdf'],
  )
  expect(await count()).toBe(0)
})
