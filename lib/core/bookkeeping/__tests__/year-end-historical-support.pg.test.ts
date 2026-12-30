import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { getPool, withUserContext } from '@/tests/pg/setup'
import {
  insertAuthUser,
  insertCompany,
  insertCompanyMember,
  insertCompanySettings,
  insertFiscalPeriod,
} from '@/tests/pg/fixtures'

async function seed() {
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId })
  await insertCompanyMember({ companyId, userId, role: 'owner' })
  // Readiness needs an explicit accounting method, otherwise every blocker list
  // leads with company_details_incomplete.
  await insertCompanySettings({ companyId })
  await getPool().query(
    `UPDATE public.companies SET org_number = '5568554884' WHERE id = $1`,
    [companyId],
  )
  const fiscalPeriodId = await insertFiscalPeriod({
    userId,
    companyId,
    periodStart: '2025-01-01',
    periodEnd: '2025-12-31',
    name: '2025',
  })
  return { userId, companyId, fiscalPeriodId }
}

async function postReceivable(
  userId: string,
  companyId: string,
  fiscalPeriodId: string,
): Promise<void> {
  const entryId = randomUUID()
  await getPool().query(
    `INSERT INTO public.journal_entries
       (id, user_id, company_id, fiscal_period_id, voucher_number,
        voucher_series, entry_date, description, source_type, status)
     VALUES ($1, $2, $3, $4, 0, 'A', '2025-06-01',
             'Historisk kundfordran', 'import', 'draft')`,
    [entryId, userId, companyId, fiscalPeriodId],
  )
  await getPool().query(
    `INSERT INTO public.journal_entry_lines
       (journal_entry_id, account_number, debit_amount, credit_amount)
     VALUES ($1, '1510', 11250, 0), ($1, '3001', 0, 11250)`,
    [entryId],
  )
  await getPool().query(
    `SELECT public.commit_journal_entry($1::uuid, $2::uuid)`,
    [companyId, entryId],
  )
}

describe('historical support ledgers', () => {
  it('rejects direct authenticated writes through the service-only RPC boundary', async () => {
    const seeded = await seed()
    await expect(
      withUserContext(seeded.userId, (client) =>
        client.query(
          `SELECT public.record_migrated_open_item(
             'ar', $1::uuid, $2::uuid, $3::uuid, '{}'::jsonb, $4
           )`,
          [
            seeded.companyId,
            seeded.fiscalPeriodId,
            seeded.userId,
            `denied-${randomUUID()}`,
          ],
        ),
      ),
    // The property under test is that an authenticated caller cannot write
    // through this RPC. That now holds one layer earlier: EXECUTE is revoked
    // from `authenticated`, so PostgreSQL denies the call before the function's
    // own service-only guard runs. Either barrier proves the boundary; a bare
    // grant-level denial is the stronger of the two.
    ).rejects.toThrow(/HISTORICAL_OPEN_ITEM_SERVICE_ONLY|permission denied for function/i)

    await expect(
      withUserContext(seeded.userId, (client) =>
        client.query(
          `SELECT public.accept_year_end_historical_workpapers(
             $1::uuid, $2::uuid, $3::uuid, $4::uuid[], $5, NULL
           )`,
          [
            seeded.companyId,
            seeded.fiscalPeriodId,
            seeded.userId,
            [randomUUID()],
            'Otillåtet direktanrop.',
          ],
        ),
      ),
    ).rejects.toThrow(/YEAR_END_WORKPAPER_ACCEPT_SERVICE_ONLY|permission denied for function/i)
  })

  it('treats staged SIE as unfinished in the same blocker function used by close', async () => {
    const seeded = await seed()
    await getPool().query(
      `INSERT INTO public.sie_imports
         (id, user_id, company_id, filename, file_hash, sie_type,
          fiscal_year_start, fiscal_year_end, status, fiscal_period_id, org_number)
       VALUES ($1, $2, $3, 'staged.se', $4, 4, '2025-01-01',
               '2025-12-31', 'staged', $5, '5568554884')`,
      [
        randomUUID(),
        seeded.userId,
        seeded.companyId,
        randomUUID(),
        seeded.fiscalPeriodId,
      ],
    )

    const { rows } = await getPool().query<{ code: string }>(
      `SELECT code FROM public.year_end_db_blockers($1::uuid, $2::uuid)`,
      [seeded.companyId, seeded.fiscalPeriodId],
    )
    expect(rows.map((row) => row.code)).toContain('unfinished_sie_imports')
  })

  it('reconstructs AR support without creating a journal entry and requires evidence', async () => {
    const seeded = await seed()
    await postReceivable(seeded.userId, seeded.companyId, seeded.fiscalPeriodId)
    const before = await getPool().query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.journal_entries WHERE company_id = $1`,
      [seeded.companyId],
    )

    const key = `item-${randomUUID()}`
    const { rows: created } = await getPool().query<{ result: { id: string } }>(
      `SELECT public.record_migrated_open_item(
         'ar', $1::uuid, $2::uuid, $3::uuid,
         $4::jsonb, $5
       ) AS result`,
      [
        seeded.companyId,
        seeded.fiscalPeriodId,
        seeded.userId,
        JSON.stringify({
          counterparty_name: 'Historisk kund',
          invoice_number: 'H-100',
          invoice_date: '2025-11-30',
          due_date: '2025-12-30',
          currency: 'SEK',
          original_amount_currency: 11250,
          paid_amount_currency: 0,
          remaining_amount_currency: 11250,
          control_account: '1510',
        }),
        key,
      ],
    )
    const after = await getPool().query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.journal_entries WHERE company_id = $1`,
      [seeded.companyId],
    )
    expect(after.rows[0]?.count).toBe(before.rows[0]?.count)

    const withoutEvidence = await getPool().query<{
      is_reconciled: boolean
      missing_evidence_count: number
    }>(
      `SELECT is_reconciled, missing_evidence_count
         FROM public.customer_receivables_reconciliation_at(
           $1::uuid, $2::uuid, DATE '2025-12-31'
         )`,
      [seeded.companyId, seeded.fiscalPeriodId],
    )
    expect(withoutEvidence.rows[0]).toMatchObject({
      is_reconciled: false,
      missing_evidence_count: 1,
    })

    const documentId = randomUUID()
    await getPool().query(
      `INSERT INTO public.document_attachments
         (id, user_id, company_id, storage_path, file_name, file_size_bytes,
          mime_type, sha256_hash, uploaded_by, upload_source)
       VALUES ($1, $2, $3, $4, 'historisk-faktura.pdf', 100,
               'application/pdf', $5, $2, 'file_upload')`,
      [
        documentId,
        seeded.userId,
        seeded.companyId,
        `documents/${seeded.userId}/${documentId}.pdf`,
        'a'.repeat(64),
      ],
    )
    await getPool().query(
      `SELECT public.attach_migrated_open_item_document(
         'ar', $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid
       )`,
      [
        seeded.companyId,
        seeded.fiscalPeriodId,
        created[0]?.result.id,
        documentId,
        seeded.userId,
      ],
    )

    const withEvidence = await getPool().query<{
      is_reconciled: boolean
      difference: string
    }>(
      `SELECT is_reconciled, difference::text
         FROM public.customer_receivables_reconciliation_at(
           $1::uuid, $2::uuid, DATE '2025-12-31'
         )`,
      [seeded.companyId, seeded.fiscalPeriodId],
    )
    expect(withEvidence.rows[0]).toMatchObject({
      is_reconciled: true,
      difference: '0.00',
    })
  })

  it('stores an approved structured disposition without booking a dividend debt', async () => {
    const seeded = await seed()
    const before = await getPool().query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.journal_entries WHERE company_id = $1`,
      [seeded.companyId],
    )
    const { rows } = await getPool().query<{
      result: { journal_entry_created: boolean; proposed_dividend: number }
    }>(
      `SELECT public.record_year_end_profit_disposition(
         $1::uuid, $2::uuid, $3::uuid, $4::jsonb
       ) AS result`,
      [
        seeded.companyId,
        seeded.fiscalPeriodId,
        seeded.userId,
        JSON.stringify({
          current_year_result: 13_595.31,
          free_equity: 13_595.31,
          proposed_dividend: 0,
          carried_forward: 13_595.31,
        }),
      ],
    )
    const after = await getPool().query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.journal_entries WHERE company_id = $1`,
      [seeded.companyId],
    )
    expect(rows[0]?.result).toMatchObject({
      journal_entry_created: false,
      proposed_dividend: 0,
    })
    expect(after.rows[0]?.count).toBe(before.rows[0]?.count)
  })

  it('creates an SIE workpaper instead of a false zero subledger difference', async () => {
    const seeded = await seed()
    await postReceivable(seeded.userId, seeded.companyId, seeded.fiscalPeriodId)
    const importId = randomUUID()
    await getPool().query(
      `INSERT INTO public.sie_imports
         (id, user_id, company_id, filename, file_hash, sie_type,
          fiscal_year_start, fiscal_year_end, status, fiscal_period_id,
          org_number, imported_at)
       VALUES ($1, $2, $3, 'historik.se', $4, 4, '2025-01-01',
               '2025-12-31', 'completed', $5, '5568554884', now())`,
      [
        importId,
        seeded.userId,
        seeded.companyId,
        randomUUID(),
        seeded.fiscalPeriodId,
      ],
    )
    await getPool().query(
      `SELECT public.refresh_year_end_historical_workpapers(
         $1::uuid, $2::uuid, $3::uuid
       )`,
      [seeded.companyId, seeded.fiscalPeriodId, importId],
    )

    const { rows: workpapers } = await getPool().query<{
      id: string
      status: string
      imported_amount: string
    }>(
      `SELECT id, status, imported_amount::text
       FROM public.year_end_historical_workpapers
       WHERE company_id = $1
         AND fiscal_period_id = $2
         AND category = 'customer_receivables'`,
      [seeded.companyId, seeded.fiscalPeriodId],
    )
    expect(workpapers[0]).toMatchObject({
      status: 'imported_from_sie',
      imported_amount: '11250.00',
    })

    const { rows: controls } = await getPool().query<{
      status: string
      supporting_register_amount: string | null
      difference: string | null
    }>(
      `SELECT
         status,
         supporting_register_amount::text,
         difference::text
       FROM public.year_end_control_status($1::uuid, $2::uuid)
       WHERE control_code = 'customer_receivables_reconciliation'`,
      [seeded.companyId, seeded.fiscalPeriodId],
    )
    expect(controls[0]).toMatchObject({
      status: 'imported_from_sie',
      supporting_register_amount: null,
      difference: null,
    })

    const { rows: blockers } = await getPool().query<{ code: string }>(
      `SELECT code FROM public.year_end_db_blockers($1::uuid, $2::uuid)`,
      [seeded.companyId, seeded.fiscalPeriodId],
    )
    const blockerCodes = blockers.map((row) => row.code)
    expect(blockerCodes).not.toContain('accounts_receivable_mismatch')
    expect(blockerCodes).toContain('customer_receivables_reconciliation')
  })

  it('Å2 exposes a temporary tax difference only inside the closing transaction', async () => {
    const { companyId, userId, fiscalPeriodId } = await seed()
    const pool = getPool()
    const ids = [companyId, userId, fiscalPeriodId]
    const posting = `SELECT public.__ye_post_entry($1,$2,$3,'2025-12-31',
      'Skattejustering', 'year_end_tax_adjustment', 'A', $4::jsonb) AS entry`
    const lines = (amount: number) => JSON.stringify([
      { account_number: '8910', debit_amount: amount, credit_amount: 0 },
      { account_number: '2510', debit_amount: 0, credit_amount: amount },
    ])
    await pool.query(posting, [...ids, lines(1000)])
    const importId = randomUUID()
    await pool.query(
      `INSERT INTO public.sie_imports
         (company_id,user_id,fiscal_period_id,id,filename,file_hash,sie_type,
          fiscal_year_start,fiscal_year_end,status,org_number,imported_at)
       VALUES ($1,$2,$3,$4,'tax.se',$5,4,'2025-01-01','2025-12-31','completed','5568554884',now())`,
      [...ids, importId, randomUUID()],
    )
    await pool.query('SELECT public.refresh_year_end_historical_workpapers($1,$2,$3)',
      [companyId, fiscalPeriodId, importId])
    const accepted = await pool.query(
      `SELECT public.accept_year_end_historical_workpapers($1,$3,$2,ARRAY[w.id],'Avstämd skatt',NULL)
       FROM public.year_end_historical_workpapers w
       WHERE company_id=$1 AND fiscal_period_id=$3 AND category='tax'`, ids,
    )
    expect(accepted.rowCount).toBe(1)
    const control = `SELECT status, is_blocking, difference::text AS difference
        FROM public.year_end_control_status($1,$2) WHERE control_code='tax_reconciliation'`
    const key = [companyId, fiscalPeriodId]
    const baseline = (await pool.query(control, key)).rows
    expect(baseline).toEqual([{ status: 'sie_balance_accepted', is_blocking: false, difference: '0.00' }])
    const client = await pool.connect()
    let entry: string
    try {
      await client.query('BEGIN')
      entry = (await client.query(posting, [...ids, lines(50)])).rows[0].entry
      expect((await client.query(control, key)).rows).toEqual([
        { status: 'actual_difference', is_blocking: true, difference: '-50.00' },
      ])
      const blockers = await client.query(
        `SELECT message FROM public.year_end_db_blockers($1,$2) WHERE code='tax_reconciliation'`, key)
      expect(blockers.rows[0].message).toContain('avviker från huvudboken')
    } finally {
      try { await client.query('ROLLBACK') } finally { client.release() }
    }
    expect((await pool.query(control, key)).rows).toEqual(baseline)
    expect((await pool.query('SELECT id FROM public.journal_entries WHERE company_id=$1 AND id=$2',
      [companyId, entry])).rowCount).toBe(0)
  })

  it('accepts an imported SIE balance without creating a journal entry', async () => {
    const seeded = await seed()
    await postReceivable(seeded.userId, seeded.companyId, seeded.fiscalPeriodId)
    const importId = randomUUID()
    await getPool().query(
      `INSERT INTO public.sie_imports
         (id, user_id, company_id, filename, file_hash, sie_type,
          fiscal_year_start, fiscal_year_end, status, fiscal_period_id,
          org_number, imported_at)
       VALUES ($1, $2, $3, 'historik-accept.se', $4, 4, '2025-01-01',
               '2025-12-31', 'completed', $5, '5568554884', now())`,
      [
        importId,
        seeded.userId,
        seeded.companyId,
        randomUUID(),
        seeded.fiscalPeriodId,
      ],
    )
    await getPool().query(
      `SELECT public.refresh_year_end_historical_workpapers(
         $1::uuid, $2::uuid, $3::uuid
       )`,
      [seeded.companyId, seeded.fiscalPeriodId, importId],
    )
    const workpaper = await getPool().query<{ id: string }>(
      `SELECT id
       FROM public.year_end_historical_workpapers
       WHERE company_id = $1
         AND fiscal_period_id = $2
         AND category = 'customer_receivables'`,
      [seeded.companyId, seeded.fiscalPeriodId],
    )
    const before = await getPool().query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM public.journal_entries
       WHERE company_id = $1`,
      [seeded.companyId],
    )

    const { rows } = await getPool().query<{
      result: { journal_entry_created: boolean }
    }>(
      `SELECT public.accept_year_end_historical_workpapers(
         $1::uuid, $2::uuid, $3::uuid, $4::uuid[], $5, NULL
       ) AS result`,
      [
        seeded.companyId,
        seeded.fiscalPeriodId,
        seeded.userId,
        [workpaper.rows[0]!.id],
        'SIE-saldot har granskats.',
      ],
    )
    const after = await getPool().query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM public.journal_entries
       WHERE company_id = $1`,
      [seeded.companyId],
    )
    expect(rows[0]?.result.journal_entry_created).toBe(false)
    expect(after.rows[0]?.count).toBe(before.rows[0]?.count)

    const control = await getPool().query<{ status: string; is_blocking: boolean }>(
      `SELECT status, is_blocking
       FROM public.year_end_control_status($1::uuid, $2::uuid)
       WHERE control_code = 'customer_receivables_reconciliation'`,
      [seeded.companyId, seeded.fiscalPeriodId],
    )
    expect(control.rows[0]).toMatchObject({
      status: 'sie_balance_accepted',
      is_blocking: false,
    })

    const { rows: blockers } = await getPool().query<{ code: string }>(
      `SELECT code FROM public.year_end_db_blockers($1::uuid, $2::uuid)`,
      [seeded.companyId, seeded.fiscalPeriodId],
    )
    const blockerCodes = blockers.map((row) => row.code)
    expect(blockerCodes).not.toContain('accounts_receivable_mismatch')
    expect(blockerCodes).not.toContain('customer_receivables_reconciliation')

    // Å2: a second posting after acceptance changes the ledger but does
    // not undo the historical sign-off. The current difference must win.
    await postReceivable(seeded.userId, seeded.companyId, seeded.fiscalPeriodId)
    const changed = await getPool().query(
      `SELECT status, is_blocking, message, difference::text AS difference
       FROM public.year_end_control_status($1::uuid, $2::uuid)
       WHERE control_code = 'customer_receivables_reconciliation'`,
      [seeded.companyId, seeded.fiscalPeriodId],
    )
    expect(changed.rows[0]).toMatchObject({
      status: 'actual_difference', is_blocking: true, difference: '-11250.00',
    })
    expect(changed.rows[0].message).toContain('avviker från huvudboken')
    expect(changed.rows[0].message).not.toContain('är bekräftat')
    const blocked = await getPool().query(
      `SELECT message FROM public.year_end_db_blockers($1::uuid, $2::uuid)
       WHERE code = 'customer_receivables_reconciliation'`,
      [seeded.companyId, seeded.fiscalPeriodId],
    )
    expect(blocked.rows[0]?.message).toBe(changed.rows[0].message)

  })
})
