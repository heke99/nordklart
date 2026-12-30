import { randomUUID } from 'crypto'
import { describe, expect, it } from 'vitest'
import { seedCompany } from '@/tests/pg/fixtures'
import { getPool } from '@/tests/pg/setup'

/**
 * Smoke for transactions.document_id (added 20260505140000, hardened in
 * 20260506090000 and 20260506100000).
 *
 * Locks in:
 *   - FK exists and points at document_attachments(id).
 *   - ON DELETE RESTRICT: deleting a doc that is pinned to any tx is blocked.
 *   - enforce_transactions_document_immutability trigger blocks UPDATE on
 *     transactions.document_id when the previously-pinned document has
 *     propagated to a journal entry (BFL 5 kap 6 §).
 */

async function insertDocument(params: {
  userId: string
  companyId: string
}): Promise<string> {
  const id = randomUUID()
  const storagePath = `documents/${params.companyId}/test.pdf`
  const sha256 = randomUUID().replace(/-/g, '').padEnd(64, '0')
  await getPool().query(
    `INSERT INTO public.document_attachments
       (id, user_id, company_id, file_name, mime_type, file_size_bytes,
        storage_path, sha256_hash, upload_source)
     VALUES ($1, $2, $3, 'test.pdf', 'application/pdf', 1024,
             $4, $5, 'file_upload')`,
    [id, params.userId, params.companyId, storagePath, sha256],
  )
  return id
}

async function insertTransaction(params: {
  userId: string
  companyId: string
  documentId?: string | null
}): Promise<string> {
  const id = randomUUID()
  await getPool().query(
    `INSERT INTO public.transactions
       (id, user_id, company_id, date, description, amount, currency, document_id)
     VALUES ($1, $2, $3, '2026-05-01', 'Test tx', -1000, 'SEK', $4)`,
    [id, params.userId, params.companyId, params.documentId ?? null],
  )
  return id
}

async function insertJournalEntry(params: {
  userId: string
  companyId: string
  fiscalPeriodId: string
}): Promise<string> {
  const id = randomUUID()
  await getPool().query(
    `INSERT INTO public.journal_entries
       (id, user_id, company_id, fiscal_period_id, voucher_number, voucher_series,
        entry_date, description, source_type, status)
     VALUES ($1, $2, $3, $4, 1, 'A', '2026-05-01', 'Test', 'manual', 'draft')`,
    [id, params.userId, params.companyId, params.fiscalPeriodId],
  )
  return id
}

describe('transactions.document_id.pg', () => {
  it('attaches a document to a transaction and reads it back', async () => {
    const { userId, companyId } = await seedCompany()
    const docId = await insertDocument({ userId, companyId })
    const txId = await insertTransaction({ userId, companyId, documentId: docId })

    const res = await getPool().query<{ document_id: string | null }>(
      `SELECT document_id FROM public.transactions WHERE id = $1`,
      [txId],
    )
    expect(res.rows[0]!.document_id).toBe(docId)
  })

  it('ON DELETE RESTRICT: blocks deletion of a doc still pinned to a tx', async () => {
    const { userId, companyId } = await seedCompany()
    const docId = await insertDocument({ userId, companyId })
    await insertTransaction({ userId, companyId, documentId: docId })

    await expect(
      getPool().query(`DELETE FROM public.document_attachments WHERE id = $1`, [docId]),
    ).rejects.toThrow(/violates foreign key constraint|still referenced/)
  })

  it('detaching first then deleting the doc succeeds', async () => {
    const { userId, companyId } = await seedCompany()
    const docId = await insertDocument({ userId, companyId })
    const txId = await insertTransaction({ userId, companyId, documentId: docId })

    await getPool().query(
      `UPDATE public.transactions SET document_id = NULL WHERE id = $1`,
      [txId],
    )
    await getPool().query(`DELETE FROM public.document_attachments WHERE id = $1`, [docId])

    const res = await getPool().query<{ count: string }>(
      `SELECT COUNT(*)::text as count FROM public.document_attachments WHERE id = $1`,
      [docId],
    )
    expect(res.rows[0]!.count).toBe('0')
  })

  it('blocks UPDATE that detaches a document already linked to a journal entry', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    const docId = await insertDocument({ userId, companyId })
    const txId = await insertTransaction({ userId, companyId, documentId: docId })
    const jeId = await insertJournalEntry({ userId, companyId, fiscalPeriodId })

    // Simulate the categorize propagation: doc is now räkenskapsinformation.
    await getPool().query(
      `UPDATE public.document_attachments SET journal_entry_id = $1 WHERE id = $2`,
      [jeId, docId],
    )

    await expect(
      getPool().query(
        `UPDATE public.transactions SET document_id = NULL WHERE id = $1`,
        [txId],
      ),
    ).rejects.toThrow(/BFL_DOCUMENT_IMMUTABILITY/)

    // And blocks swapping to a different document.
    const otherDocId = await insertDocument({ userId, companyId })
    await expect(
      getPool().query(
        `UPDATE public.transactions SET document_id = $1 WHERE id = $2`,
        [otherDocId, txId],
      ),
    ).rejects.toThrow(/BFL_DOCUMENT_IMMUTABILITY/)
  })

  it('allows detach when the document is not yet on a journal entry', async () => {
    const { userId, companyId } = await seedCompany()
    const docId = await insertDocument({ userId, companyId })
    const txId = await insertTransaction({ userId, companyId, documentId: docId })

    await getPool().query(
      `UPDATE public.transactions SET document_id = NULL WHERE id = $1`,
      [txId],
    )

    const res = await getPool().query<{ document_id: string | null }>(
      `SELECT document_id FROM public.transactions WHERE id = $1`,
      [txId],
    )
    expect(res.rows[0]!.document_id).toBeNull()
  })
})

describe('inbox transaction document consistency', () => {
  it('swaps and detaches both ways and preserves the extraction correlation', async () => {
    const s = await seedCompany()
    const first = await insertDocument(s)
    const second = await insertDocument(s)
    const tx = await insertTransaction(s)
    const other = await insertTransaction(s)
    const db = getPool()
    const correlation = randomUUID()
    await db.query(`insert into public.invoice_inbox_items(company_id,user_id,document_id,correlation_id)
      values ($1,$2,$3,$5),($1,$2,$4,gen_random_uuid())`, [s.companyId,s.userId,first,second,correlation])
    const attach = (id: string, doc: string | null) => db.query('update public.transactions set document_id=$2 where id=$1', [id,doc])
    const matches = async (id: string) => (await db.query('select document_id from public.invoice_inbox_items where matched_transaction_id=$1',[id])).rows
    await attach(tx,first)
    await expect(attach(other,first)).rejects.toMatchObject({code:'23505'})
    await attach(tx,second)
    expect(await matches(tx)).toEqual([{document_id:second}])
    await attach(tx,null)
    expect(await matches(tx)).toEqual([])
    await db.query(`update public.invoice_inbox_items set extracted_data='{"confidence":0.95}', matched_transaction_id=$2
      where document_id=$1`, [first,other])
    expect((await db.query('select document_id from public.transactions where id=$1',[other])).rows).toEqual([{document_id:first}])
    await db.query('update public.invoice_inbox_items set matched_transaction_id=null where document_id=$1',[first])
    expect((await db.query('select document_id from public.transactions where id=$1',[other])).rows).toEqual([{document_id:null}])
    expect((await db.query('select aggregate_id,event_type from public.processing_history where correlation_id=$1',[correlation])).rows)
      .toEqual([{aggregate_id:first,event_type:'DocumentExtractionOverridden'}])
    expect((await db.query('select event_type from public.processing_history where correlation_id=$1 order by seq',[tx])).rows)
      .toEqual(['TransactionDocumentAttached','TransactionDocumentReplaced','TransactionDocumentDetached'].map(event_type=>({event_type})))
  })

  it('logs recovery of identical extraction once under the original correlation', async () => {
    const s = await seedCompany()
    const document = await insertDocument(s)
    const correlation = randomUUID()
    const db = getPool()
    await db.query(
      `insert into public.invoice_inbox_items(company_id,user_id,document_id,correlation_id,status,extracted_data)
       values ($1,$2,$3,$4,'error','{"confidence":0.95}')`,
      [s.companyId, s.userId, document, correlation],
    )
    for (let attempt = 0; attempt < 2; attempt++) {
      await db.query(
        `update public.invoice_inbox_items set status='received', extracted_data='{"confidence":0.95}'
         where document_id=$1`,
        [document],
      )
    }
    const history = await db.query(
      'select aggregate_id,event_type from public.processing_history where correlation_id=$1',
      [correlation],
    )
    expect(history.rows).toEqual([{ aggregate_id: document, event_type: 'DocumentExtractionOverridden' }])
  })
})
