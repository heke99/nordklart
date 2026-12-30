import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { seedCompany } from './fixtures'
import { backendPid, getPool, openUserTx, waitUntilBlocked } from './setup'

it('D2 reserves one active document per company, period and environment before transmission', async () => {
  const { companyId, userId, fiscalPeriodId } = await seedCompany()
  const db = getPool()
  const insert = async (environment: 'test' | 'prod') => {
    const id = randomUUID()
    await db.query(
      `insert into public.arsredovisning_submissions
         (id, company_id, user_id, fiscal_period_id, taxonomy_version, entry_point,
          environment, status, payload_hash, idempotency_key)
       values ($1,$2,$3,$4,'2024-09-12','ep',$5,'kontrollerad',$6,$7)`,
      [id, companyId, userId, fiscalPeriodId, environment, randomUUID(), randomUUID()],
    )
    return id
  }
  const firstId = await insert('test')
  const secondId = await insert('test')
  const prodId = await insert('prod')
  const documentId = randomUUID()
  await db.query(
    `insert into public.document_attachments
       (id,company_id,user_id,storage_path,file_name,sha256_hash)
     values ($1,$2,$3,$4,'annual.xhtml',repeat('c',64))`,
    [documentId, companyId, userId, `${companyId}/${documentId}.xhtml`],
  )
  const claim = `update public.arsredovisning_submissions
    set archived_document_id=$3, dokument_id=$3
    where company_id=$1 and id=$2 and status='kontrollerad' and archived_document_id is null`
  const first = await openUserTx(userId)
  const second = await openUserTx(userId)
  try {
    await second.client.query("set local lock_timeout='15s'")
    expect((await first.client.query(claim, [companyId, firstId, documentId])).rowCount).toBe(1)
    // The test transaction still holds its slot. Production must remain independent.
    expect((await second.client.query(claim, [companyId, prodId, documentId])).rowCount).toBe(1)
    await second.client.query('savepoint before_duplicate')
    const pid = await backendPid(second.client)
    const attempt = second.client.query(claim, [companyId, secondId, documentId]).catch(error => error)
    expect(await waitUntilBlocked(pid)).toBe(true)
    await first.commit()
    expect(await attempt).toMatchObject({ code: '23505', constraint: 'annual_submission_reservation' })
    await second.client.query('rollback to before_duplicate')
    await second.commit()
  } finally {
    await first.rollback()
    await second.rollback()
  }
  const update = (status: string) => db.query(
    'update public.arsredovisning_submissions set status=$3 where company_id=$1 and id=$2',
    [companyId, firstId, status],
  )
  for (const status of ['uploaded', 'inkommen', 'forelagd', 'komplettering']) {
    await update(status)
    await expect(db.query(claim, [companyId, secondId, documentId])).rejects.toMatchObject({
      code: '23505', constraint: 'annual_submission_reservation',
    })
  }
  await update('avslutad')
  expect((await db.query(claim, [companyId, secondId, documentId])).rowCount).toBe(1)
  const rows = await db.query(
    'select id,status,archived_document_id from public.arsredovisning_submissions where company_id=$1',
    [companyId],
  )
  expect(rows.rows).toHaveLength(3)
  expect(rows.rows).toContainEqual({ id: firstId, status: 'avslutad', archived_document_id: documentId })
})
