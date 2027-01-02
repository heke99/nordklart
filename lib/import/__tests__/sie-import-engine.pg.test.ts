import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { getPool } from '@/tests/pg/setup'
import {
  insertAuthUser,
  insertCompany,
  insertCompanyMember,
  insertFiscalPeriod,
} from '@/tests/pg/fixtures'

// SIE import through the central posting engine (revision items I01–I12).
//
// Covers:
//   - finalize_sie_import posts staged vouchers ATOMICALLY with provenance
//     (sie_import_id + external_reference) and sequential voucher numbers.
//   - Idempotent retry: already-posted external references are skipped.
//   - An unbalanced staged voucher aborts the WHOLE finalize (nothing posts).
//   - Atomic replace: the old import is reversed without hard deletion and the
//     corrected import is posted in the same transaction.
//   - Undo creates exact storno entries for only the selected import.
//   - The deferred balance guard makes a direct posted INSERT without
//     balanced lines impossible (I03).
//   - complete_sie_import refuses 'completed' without archive (I18).

async function seed(): Promise<{
  userId: string
  companyId: string
  fiscalPeriodId: string
}> {
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId })
  await insertCompanyMember({ companyId, userId, role: 'owner' })
  const fiscalPeriodId = await insertFiscalPeriod({
    userId,
    companyId,
    periodStart: '2025-01-01',
    periodEnd: '2025-12-31',
    name: '2025',
  })
  return { userId, companyId, fiscalPeriodId }
}

async function insertImportRow(params: {
  companyId: string
  userId: string
  fiscalPeriodId: string | null
  status?: string
  fileHash?: string
  replaces?: string | null
}): Promise<string> {
  const id = randomUUID()
  await getPool().query(
    // org_number must match the company: finalize_sie_import compares the
    // #ORGNR carried on the import against companies.org_number and refuses a
    // file that belongs to another company (SIE_COMPANY_IDENTITY_*).
    `INSERT INTO public.sie_imports
       (id, user_id, company_id, filename, file_hash, sie_type,
        fiscal_year_start, fiscal_year_end, status, fiscal_period_id, replaces_import_id,
        org_number)
     VALUES ($1, $2, $3, 'test.se', $4, 4, '2025-01-01', '2025-12-31', $5, $6, $7,
             (SELECT org_number FROM public.companies WHERE id = $3))`,
    [
      id,
      params.userId,
      params.companyId,
      params.fileHash ?? randomUUID(),
      params.status ?? 'pending',
      params.fiscalPeriodId,
      params.replaces ?? null,
    ],
  )
  return id
}

function voucher(
  series: string,
  number: number,
  date: string,
  lines: Array<{ account: string; debit: number; credit: number }>,
): Record<string, unknown> {
  return {
    external_reference: `${series}:${number}:${date}`,
    voucher_series: series,
    entry_date: date,
    description: `Voucher ${series}${number}`,
    source_voucher_series: series,
    source_voucher_number: String(number),
    lines: lines.map((l) => ({
      account_number: l.account,
      debit_amount: l.debit,
      credit_amount: l.credit,
      line_description: null,
    })),
  }
}

async function stage(
  importId: string,
  companyId: string,
  vouchers: Array<Record<string, unknown>>,
): Promise<void> {
  for (let i = 0; i < vouchers.length; i++) {
    await getPool().query(
      `INSERT INTO public.sie_import_staging (import_id, company_id, row_index, voucher)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (import_id, row_index) DO NOTHING`,
      [importId, companyId, i, JSON.stringify(vouchers[i])],
    )
  }
}

async function finalize(
  companyId: string,
  importId: string,
  userId: string,
  options: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const { rows } = await getPool().query(
    `SELECT public.finalize_sie_import($1::uuid, $2::uuid, $3::uuid, $4::jsonb) AS result`,
    [companyId, importId, userId, JSON.stringify(options)],
  )
  return rows[0].result as Record<string, unknown>
}

describe('finalize_sie_import (atomic staged posting)', () => {
  it('posts staged vouchers with provenance, voucher numbers and correct counters', async () => {
    const { userId, companyId, fiscalPeriodId } = await seed()
    const importId = await insertImportRow({ companyId, userId, fiscalPeriodId })
    await stage(importId, companyId, [
      voucher('A', 1, '2025-02-01', [
        { account: '1930', debit: 100, credit: 0 },
        { account: '3001', debit: 0, credit: 100 },
      ]),
      voucher('A', 2, '2025-03-01', [
        { account: '5010', debit: 50, credit: 0 },
        { account: '1930', debit: 0, credit: 50 },
      ]),
    ])

    const result = await finalize(companyId, importId, userId, {
      skip_duplicates: true,
      expected_voucher_count: 2,
    })
    expect(result.posted).toBe(2)
    expect(result.skipped_duplicates).toBe(0)

    const { rows } = await getPool().query(
      `SELECT voucher_number, external_reference, status, sie_import_id
       FROM public.journal_entries
       WHERE company_id = $1 AND sie_import_id = $2
       ORDER BY voucher_number`,
      [companyId, importId],
    )
    expect(rows).toHaveLength(2)
    expect(rows[0].status).toBe('posted')
    expect(rows[0].voucher_number).toBe(1)
    expect(rows[1].voucher_number).toBe(2)
    expect(rows[0].external_reference).toBe('A:1:2025-02-01')

    // Staging cleared.
    const { rows: staged } = await getPool().query(
      `SELECT count(*)::int AS n FROM public.sie_import_staging WHERE import_id = $1`,
      [importId],
    )
    expect(staged[0].n).toBe(0)
  })

  it('idempotent retry skips already-posted external references (I05)', async () => {
    const { userId, companyId, fiscalPeriodId } = await seed()
    const importId = await insertImportRow({ companyId, userId, fiscalPeriodId })
    const v = voucher('A', 1, '2025-02-01', [
      { account: '1930', debit: 100, credit: 0 },
      { account: '3001', debit: 0, credit: 100 },
    ])
    await stage(importId, companyId, [v])
    const first = await finalize(companyId, importId, userId)
    expect(first.posted).toBe(1)

    // Simulate a retry: import back to 'staged', voucher staged again.
    await getPool().query(`UPDATE public.sie_imports SET status = 'staged' WHERE id = $1`, [
      importId,
    ])
    await stage(importId, companyId, [v])
    const retry = await finalize(companyId, importId, userId)
    expect(retry.posted).toBe(0)
    expect(retry.skipped_duplicates).toBe(1)

    const { rows } = await getPool().query(
      `SELECT count(*)::int AS n FROM public.journal_entries WHERE sie_import_id = $1`,
      [importId],
    )
    expect(rows[0].n).toBe(1)
  })

  it('an unbalanced staged voucher aborts the WHOLE finalize — nothing posts (I01/I11)', async () => {
    const { userId, companyId, fiscalPeriodId } = await seed()
    const importId = await insertImportRow({ companyId, userId, fiscalPeriodId })
    await stage(importId, companyId, [
      voucher('A', 1, '2025-02-01', [
        { account: '1930', debit: 100, credit: 0 },
        { account: '3001', debit: 0, credit: 100 },
      ]),
      voucher('A', 2, '2025-03-01', [
        { account: '5010', debit: 50, credit: 0 },
        { account: '1930', debit: 0, credit: 49 }, // 1 SEK unbalanced
      ]),
    ])

    await expect(finalize(companyId, importId, userId)).rejects.toThrow(/SIE_UNBALANCED/)

    const { rows } = await getPool().query(
      `SELECT count(*)::int AS n FROM public.journal_entries WHERE sie_import_id = $1`,
      [importId],
    )
    expect(rows[0].n).toBe(0)
  })

  it('a voucher dated outside the fiscal period aborts the finalize', async () => {
    const { userId, companyId, fiscalPeriodId } = await seed()
    const importId = await insertImportRow({ companyId, userId, fiscalPeriodId })
    await stage(importId, companyId, [
      voucher('A', 1, '2026-02-01', [
        { account: '1930', debit: 100, credit: 0 },
        { account: '3001', debit: 0, credit: 100 },
      ]),
    ])
    await expect(finalize(companyId, importId, userId)).rejects.toThrow(
      /SIE_DATE_OUTSIDE_PERIOD/,
    )
  })

  it('atomic replace reverses exactly the old import and posts the corrected file (I06/I07)', async () => {
    const { userId, companyId, fiscalPeriodId } = await seed()
    const oldImport = await insertImportRow({ companyId, userId, fiscalPeriodId, status: 'staged' })
    await stage(oldImport, companyId, [
      voucher('A', 1, '2025-02-01', [
        { account: '1930', debit: 100, credit: 0 },
        { account: '3001', debit: 0, credit: 100 },
      ]),
      voucher('A', 2, '2025-03-01', [
        { account: '5010', debit: 60, credit: 0 },
        { account: '1930', debit: 0, credit: 60 },
      ]),
    ])
    await finalize(companyId, oldImport, userId)
    await getPool().query(
      `SELECT public.complete_sie_import($1::uuid,$2::uuid,'completed',NULL,'[]'::jsonb,true,NULL,'old.se')`,
      [companyId, oldImport],
    )

    const manualId = randomUUID()
    await getPool().query(
      `WITH entry AS (
         INSERT INTO public.journal_entries
           (id,user_id,company_id,fiscal_period_id,voucher_number,voucher_series,
            entry_date,description,source_type,status,committed_at)
         VALUES ($1,$2,$3,$4,500,'M','2025-05-01','Manual','manual','posted',now())
         RETURNING id
       )
       INSERT INTO public.journal_entry_lines
         (journal_entry_id,account_number,debit_amount,credit_amount)
       SELECT id,'1930',10,0 FROM entry
       UNION ALL SELECT id,'3001',0,10 FROM entry`,
      [manualId, userId, companyId, fiscalPeriodId],
    )

    const replacement = await insertImportRow({
      companyId, userId, fiscalPeriodId, status: 'staged', replaces: oldImport,
    })
    await stage(replacement, companyId, [
      voucher('A', 1, '2025-02-01', [
        { account: '1930', debit: 200, credit: 0 },
        { account: '3001', debit: 0, credit: 200 },
      ]),
    ])
    const result = await finalize(companyId, replacement, userId, { replaces_import_id: oldImport })
    expect(result.deleted_from_replaced).toBe(2) // compatibility field; now means reversed
    expect(result.posted).toBe(1)

    const { rows: oldRows } = await getPool().query(
      `SELECT source_type,status,reverses_id,reversed_by_id
       FROM public.journal_entries WHERE sie_import_id=$1 ORDER BY source_type,status`,
      [oldImport],
    )
    expect(oldRows.filter((row) => row.source_type !== 'storno')).toHaveLength(2)
    expect(oldRows.filter((row) => row.source_type !== 'storno').every((row) => row.status === 'reversed')).toBe(true)
    expect(oldRows.filter((row) => row.source_type === 'storno' && row.status === 'posted')).toHaveLength(2)

    const { rows: links } = await getPool().query(
      `SELECT original_entry_id,reversal_entry_id FROM public.sie_import_entry_reversals
       WHERE company_id=$1 AND sie_import_id=$2`,
      [companyId, oldImport],
    )
    expect(links).toHaveLength(2)

    const { rows: manualRows } = await getPool().query(
      `SELECT status FROM public.journal_entries WHERE id=$1`, [manualId],
    )
    expect(manualRows[0].status).toBe('posted')
  })

  it('a failing replacement leaves the old bookkeeping economically valid (I06)', async () => {
    const { userId, companyId, fiscalPeriodId } = await seed()
    const oldImport = await insertImportRow({ companyId, userId, fiscalPeriodId, status: 'staged' })
    await stage(oldImport, companyId, [voucher('A', 1, '2025-02-01', [
      { account: '1930', debit: 100, credit: 0 },
      { account: '3001', debit: 0, credit: 100 },
    ])])
    await finalize(companyId, oldImport, userId)
    await getPool().query(
      `SELECT public.complete_sie_import($1::uuid,$2::uuid,'completed',NULL,'[]'::jsonb,true,NULL,'old.se')`,
      [companyId, oldImport],
    )

    const replacement = await insertImportRow({
      companyId, userId, fiscalPeriodId, status: 'staged', replaces: oldImport,
    })
    await stage(replacement, companyId, [voucher('A', 1, '2025-02-01', [
      { account: '1930', debit: 100, credit: 0 },
      { account: '3001', debit: 0, credit: 90 },
    ])])
    await expect(finalize(companyId, replacement, userId, { replaces_import_id: oldImport }))
      .rejects.toThrow(/SIE_UNBALANCED/)

    const { rows } = await getPool().query(
      `SELECT source_type,status FROM public.journal_entries WHERE sie_import_id=$1`,
      [oldImport],
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'posted' })
    const { rows: reversals } = await getPool().query(
      `SELECT id FROM public.sie_import_entry_reversals WHERE sie_import_id=$1`,
      [oldImport],
    )
    expect(reversals).toHaveLength(0)
  })

  it('undo creates storno for only the selected import and never hard-deletes posted rows (I09)', async () => {
    const { userId, companyId, fiscalPeriodId } = await seed()
    const importA = await insertImportRow({ companyId, userId, fiscalPeriodId, status: 'staged' })
    await stage(importA, companyId, [voucher('A', 1, '2025-02-01', [
      { account: '1930', debit: 100, credit: 0 },
      { account: '3001', debit: 0, credit: 100 },
    ])])
    await finalize(companyId, importA, userId)
    await getPool().query(
      `SELECT public.complete_sie_import($1::uuid,$2::uuid,'completed',NULL,'[]'::jsonb,true,NULL,'a.se')`,
      [companyId, importA],
    )

    const period2 = await insertFiscalPeriod({
      userId, companyId, periodStart: '2024-01-01', periodEnd: '2024-12-31', name: '2024',
    })
    const importB = await insertImportRow({ companyId, userId, fiscalPeriodId: period2, status: 'staged' })
    await stage(importB, companyId, [voucher('B', 1, '2024-02-01', [
      { account: '1930', debit: 70, credit: 0 },
      { account: '3001', debit: 0, credit: 70 },
    ])])
    await finalize(companyId, importB, userId)
    await getPool().query(
      `SELECT public.complete_sie_import($1::uuid,$2::uuid,'completed',NULL,'[]'::jsonb,true,NULL,'b.se')`,
      [companyId, importB],
    )

    const { rows: undo } = await getPool().query(
      `SELECT public.undo_sie_import_internal($1::uuid,$2::uuid,$3::uuid) AS reversed`,
      [companyId, importA, userId],
    )
    expect(undo[0].reversed).toBe(1)

    const { rows: aRows } = await getPool().query(
      `SELECT source_type,status FROM public.journal_entries WHERE sie_import_id=$1`, [importA],
    )
    expect(aRows).toHaveLength(2)
    expect(aRows.some((row) => row.source_type !== 'storno' && row.status === 'reversed')).toBe(true)
    expect(aRows.some((row) => row.source_type === 'storno' && row.status === 'posted')).toBe(true)

    const { rows: bRows } = await getPool().query(
      `SELECT source_type,status FROM public.journal_entries WHERE sie_import_id=$1`, [importB],
    )
    expect(bRows).toHaveLength(1)
    expect(bRows[0].status).toBe('posted')
  })
})

describe('DB-level posted-entry guards (I03)', () => {
  it('a direct INSERT of a posted entry without lines fails at commit', async () => {
    const { userId, companyId, fiscalPeriodId } = await seed()
    const client = await getPool().connect()
    try {
      await client.query('BEGIN')
      await client.query(
        `INSERT INTO public.journal_entries
           (id, user_id, company_id, fiscal_period_id, voucher_number, voucher_series,
            entry_date, description, source_type, status, committed_at)
         VALUES ($1, $2, $3, $4, 700, 'A', '2025-06-01', 'Empty posted', 'import', 'posted', now())`,
        [randomUUID(), userId, companyId, fiscalPeriodId],
      )
      await expect(client.query('COMMIT')).rejects.toThrow(/zero total|not balanced/)
      await client.query('ROLLBACK').catch(() => {})
    } finally {
      client.release()
    }
  })

  it('a direct INSERT of an UNBALANCED posted entry fails at commit', async () => {
    const { userId, companyId, fiscalPeriodId } = await seed()
    const client = await getPool().connect()
    try {
      await client.query('BEGIN')
      const id = randomUUID()
      await client.query(
        `INSERT INTO public.journal_entries
           (id, user_id, company_id, fiscal_period_id, voucher_number, voucher_series,
            entry_date, description, source_type, status, committed_at)
         VALUES ($1, $2, $3, $4, 701, 'A', '2025-06-01', 'Unbalanced posted', 'import', 'posted', now())`,
        [id, userId, companyId, fiscalPeriodId],
      )
      await client.query(
        `INSERT INTO public.journal_entry_lines
           (journal_entry_id, account_number, debit_amount, credit_amount)
         VALUES ($1, '1930', 100, 0), ($1, '3001', 0, 90)`,
        [id],
      )
      await expect(client.query('COMMIT')).rejects.toThrow(/not balanced/)
      await client.query('ROLLBACK').catch(() => {})
    } finally {
      client.release()
    }
  })
})

describe('complete_sie_import (controlled finalization, I17/I18)', () => {
  it("refuses 'completed' without a successful archive", async () => {
    const { userId, companyId, fiscalPeriodId } = await seed()
    const importId = await insertImportRow({ companyId, userId, fiscalPeriodId, status: 'importing' })

    await expect(
      getPool().query(
        `SELECT public.complete_sie_import($1::uuid, $2::uuid, 'completed', NULL, '[]'::jsonb, false, 'archive down', NULL)`,
        [companyId, importId],
      ),
    ).rejects.toThrow(/SIE_ARCHIVE_REQUIRED/)

    // 'partial' with the archive error is the correct fallback.
    await getPool().query(
      `SELECT public.complete_sie_import($1::uuid, $2::uuid, 'partial', NULL, '[]'::jsonb, false, 'archive down', NULL)`,
      [companyId, importId],
    )
    const { rows } = await getPool().query(
      `SELECT status, archive_error FROM public.sie_imports WHERE id = $1`,
      [importId],
    )
    expect(rows[0].status).toBe('partial')
    expect(rows[0].archive_error).toBe('archive down')
  })
})

it('aborts on locked next period and revokes continuity verification on undo', async () => {
  const { userId, companyId, fiscalPeriodId } = await seed()
  const importId = await insertImportRow({ companyId, userId, fiscalPeriodId })
  const next = await insertFiscalPeriod({ userId, companyId, periodStart: '2026-01-01', periodEnd: '2026-12-31', name: '2026' })
  const source = voucher('A', 1, '2025-02-01', [
    { account: '1930', debit: 175.35, credit: 0 },
    { account: '2091', debit: 0, credit: 175.35 },
  ])
  await stage(importId, companyId, [source])
  const opts = { next_period_ob: { lines: source.lines } }
  const db = getPool()
  const read = async () => (await db.query('SELECT continuity_verified,opening_balance_entry_id FROM fiscal_periods WHERE id=$1', [next])).rows[0]
  await db.query('UPDATE fiscal_periods SET locked_at=now() WHERE id=$1', [next])
  await expect(finalize(companyId, importId, userId, opts)).rejects.toThrow(/SIE_NEXT_PERIOD_LOCKED/)
  expect((await db.query('SELECT id FROM journal_entries WHERE sie_import_id=$1', [importId])).rows).toHaveLength(0)
  await db.query('UPDATE fiscal_periods SET locked_at=null WHERE id=$1', [next])
  await finalize(companyId, importId, userId, opts)
  expect(await read()).toEqual({ continuity_verified: true, opening_balance_entry_id: expect.any(String) })
  await db.query("SELECT public.complete_sie_import($1::uuid,$2::uuid,'completed',NULL,'[]'::jsonb,true,NULL,'a.se')", [companyId, importId])
  await db.query('SELECT public.undo_sie_import_internal($1::uuid,$2::uuid,$3::uuid)', [companyId, importId, userId])
  expect(await read()).toEqual({ continuity_verified: null, opening_balance_entry_id: null })
})

it('persists company account mappings across database sessions and accepts manual override', async () => {
  const { companyId, userId } = await seed()
  const db = getPool()
  const other = await db.connect()
  try {
    for (const target of ['1930', '2440']) {
      const result = await db.query(
        `INSERT INTO public.sie_account_mappings
         (user_id,company_id,source_account,source_name,target_account,confidence,match_type)
         VALUES ($1,$2,'1901','Bank',$3,1,'manual')
         ON CONFLICT(company_id,source_account) DO UPDATE SET target_account=excluded.target_account`,
        [userId, companyId, target],
      )
      expect(result.rowCount).toBe(1)
      const read = await other.query(
        "SELECT user_id,target_account FROM public.sie_account_mappings WHERE company_id=$1 AND source_account='1901'",
        [companyId],
      )
      expect(read.rows).toEqual([{ user_id: userId, target_account: target }])
    }
  } finally {
    other.release()
  }
})

describe('SIE reconciliation at the posting boundary', () => {
  const opening = voucher('I', 1, '2025-01-01', [
    { account: '1680', debit: 25000, credit: 0 },
    { account: '2081', debit: 0, credit: 25000 },
  ])
  const revenue = (amount: number) => voucher('A', 1, '2025-01-08', [
    { account: '1930', debit: amount, credit: 0 },
    { account: '3001', debit: 0, credit: amount },
  ])
  const complete = (companyId: string, id: string) => getPool().query(
    "SELECT public.complete_sie_import($1,$2,'completed',NULL,'[]'::jsonb,true,NULL,'test.se')",
    [companyId, id],
  )

  it('S1 rolls back a lost opening, then replaces it once with both original and storno intact', async () => {
    const seedData = await seed()
    const { userId, companyId, fiscalPeriodId } = seedData
    const original = await insertImportRow(seedData)
    await stage(original, companyId, [revenue(10000)])
    const before = await finalize(companyId, original, userId, { opening_balance: opening })
    await complete(companyId, original)
    const replacement = await insertImportRow({ ...seedData, replaces: original })
    const replace = { replaces_import_id: original }
    await expect(finalize(companyId, replacement, userId, { ...replace, opening_balance: opening })).rejects.toThrow(/SIE_CONTINUITY/)
    await stage(replacement, companyId, [revenue(12000)])
    await expect(finalize(companyId, replacement, userId, replace)).rejects.toThrow(/SIE_CONTINUITY/)
    const current = async () => (await getPool().query(
      `SELECT p.opening_balance_entry_id, e.sie_import_id, e.status,
              jsonb_object_agg(l.account_number,l.debit_amount-l.credit_amount) AS balances
       FROM fiscal_periods p JOIN journal_entries e ON e.id = p.opening_balance_entry_id
       JOIN journal_entry_lines l ON l.journal_entry_id = e.id
       WHERE p.company_id = $1 AND p.id = $2
       GROUP BY p.id, e.id`, [companyId, fiscalPeriodId],
    )).rows
    const linked = { balances: { 1680: 25000, 2081: -25000 }, status: 'posted' }
    expect(await current()).toEqual([{ ...linked, opening_balance_entry_id: before.opening_balance_entry_id, sie_import_id: original }])
    const after = await finalize(companyId, replacement, userId, { ...replace, opening_balance: opening })
    expect(await current()).toEqual([{ ...linked, opening_balance_entry_id: after.opening_balance_entry_id, sie_import_id: replacement }])
    const history = await getPool().query(
      `SELECT status, source_type FROM journal_entries WHERE company_id=$1 AND sie_import_id=$2`,
      [companyId, original],
    )
    expect(history.rows).toHaveLength(4)
    expect(history.rows.filter(r => r.status === 'reversed')).toHaveLength(2)
    expect(history.rows.filter(r => r.source_type === 'storno')).toHaveLength(2)
  })

  it('S2 keeps balances-only imports out of the annual closing workflow', async () => {
    const data = await seed()
    const id = await insertImportRow(data)
    await getPool().query('UPDATE sie_imports SET sie_type=1 WHERE id=$1', [id])
    await finalize(data.companyId, id, data.userId, { opening_balance: opening })
    await complete(data.companyId, id)
    const blocks = await getPool().query('SELECT code FROM year_end_db_blockers($1,$2)', [data.companyId, data.fiscalPeriodId])
    expect(blocks.rows).toContainEqual({ code: 'sie_balances_only' })
  })

  it('S5 links a verified #VER opening exactly once and S8 blocks income in #IB', async () => {
    const data = await seed()
    const id = await insertImportRow(data)
    await expect(finalize(data.companyId, id, data.userId, {
      opening_balance: { lines: revenue(25000).lines },
    })).rejects.toThrow(/SIE_CONTINUITY/)
    await stage(id, data.companyId, [{ ...opening, source_type: 'opening_balance' }, revenue(10000)])
    await finalize(data.companyId, id, data.userId)
    const linked = await getPool().query(
      `SELECT e.external_reference FROM journal_entries e
       JOIN fiscal_periods p ON e.fiscal_period_id=p.id AND p.opening_balance_entry_id=e.id
       JOIN sie_imports si ON si.id=e.sie_import_id AND si.opening_balance_entry_id=e.id
       WHERE p.company_id=$1 AND si.id=$2 AND e.status='posted'`, [data.companyId, id],
    )
    expect(linked.rows).toEqual([{ external_reference: opening.external_reference }])
  })

  it('S7 distinguishes same-file collisions and changed retries from idempotency', async () => {
    const data = await seed()
    const id = await insertImportRow(data)
    await stage(id, data.companyId, [revenue(1), revenue(2)])
    const post = () => finalize(data.companyId, id, data.userId)
    await expect(post()).rejects.toThrow(/SIE_DUPLICATE_VOUCHER/)
    await getPool().query('DELETE FROM sie_import_staging WHERE import_id=$1 AND row_index=1', [id])
    await post()
    await getPool().query("UPDATE sie_imports SET status = 'staged' WHERE id = $1", [id])
    await stage(id, data.companyId, [revenue(2)])
    await expect(post()).rejects.toThrow(/SIE_DUPLICATE_VOUCHER/)
  })

  it('S10 rejects an incomplete transfer marker without posting any journal lines', async () => {
    const data = await seed()
    const id = await insertImportRow(data)
    await stage(id, data.companyId, [revenue(10000), {
      ...voucher('B', 1, '2025-12-31', [
        { account: '3001', debit: 9000, credit: 0 },
        { account: '2099', debit: 0, credit: 9000 },
      ]), source_type: 'year_end_closing',
    }])
    await expect(finalize(data.companyId, id, data.userId)).rejects.toThrow(/SIE_RESULT_TRANSFER/)
    expect((await getPool().query('SELECT id FROM journal_entries WHERE sie_import_id=$1', [id])).rows).toEqual([])
  })
})
