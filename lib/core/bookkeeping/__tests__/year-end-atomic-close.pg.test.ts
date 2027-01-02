import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { getPool, withServiceRole } from '@/tests/pg/setup'
import {
  insertAuthUser,
  insertCompany,
  insertCompanyMember,
  insertCompanySettings,
  insertFiscalPeriod,
  satisfyManualCashReconciliation,
} from '@/tests/pg/fixtures'

// Local seed with a PAST fiscal period (2025) — the close requires the
// period to have ended.
async function seedCompany(overrides: { isClosed?: boolean; shortYear?: boolean } = {}): Promise<{
  userId: string
  companyId: string
  fiscalPeriodId: string
}> {
  const userId = await insertAuthUser()
  const companyId = await insertCompany({ createdBy: userId })
  await insertCompanyMember({ companyId, userId, role: 'owner' })
  // Readiness requires an explicit accounting method; without it every close
  // stops at `company_details_incomplete` before the tested condition is hit.
  await insertCompanySettings({ companyId })
  const fiscalPeriodId = await insertFiscalPeriod({
    userId,
    companyId,
    isClosed: overrides.isClosed,
    periodStart: '2025-01-01',
    periodEnd: overrides.shortYear ? '2025-06-30' : '2025-12-31',
    name: '2025',
  })

  // Economic year-end RPCs are deliberately entitlement-gated even for an
  // owner. Seed the exact one-off product/period relation used in production.
  const { rows: products } = await getPool().query(
    `SELECT pr.id
     FROM public.platform_products pr
     JOIN public.platform_price_plans pp ON pp.product_id = pr.id
     WHERE pp.code = 'year_end_one_time'
     LIMIT 1`,
  )
  expect(products).toHaveLength(1)
  await getPool().query(
    `INSERT INTO public.one_time_purchases
       (company_id, product_id, purchase_type, status, fiscal_period_id,
        permanent_access, access_starts_at, paid_at, created_by)
     VALUES ($1, $2, 'year_end', 'active', $3, true, now(), now(), $4)`,
    [companyId, products[0].id, fiscalPeriodId, userId],
  )

  return { userId, companyId, fiscalPeriodId }
}

// Atomic year-end closing (revision items B01, B02, B03, B05, B08, B09).
//
// Covers:
//   - execute_year_end_closing posts closing entry + IB, locks + closes the
//     period, creates/reuses the next period and verifies continuity — all in
//     ONE transaction.
//   - Idempotency: the same idempotency key replays the completed run; a
//     different key errors with YE_ALREADY_CLOSED.
//   - Concurrency: two parallel calls yield exactly ONE closing entry + ONE
//     opening balance (advisory lock).
//   - Fail-closed readiness inside the transaction (draft entry blocks).
//   - Atomicity: a failing close leaves the period completely untouched.
//   - Unique partial indexes block a second posted year_end_closing / opening_balance
//     per period even when the RPC is bypassed.
//   - post_currency_revaluation: snapshot-key idempotency + controlled replace.

// These continuity tests assert the gross result as the closing balance.
// Supply the offset that makes it the net result as well.
async function carryLoss(companyId: string, periodId: string, userId: string) {
  await getPool().query(
    `INSERT INTO public.tax_declaration_adjustments(company_id, fiscal_period_id, declaration_type, form,
      field_code, amount, description, source, requires_review, approved_by, approved_at, created_by)
     VALUES ($1,$2,'INK2','INK2S','7763',10000,'Styrkt tidigare underskott','user_input',false,$3,now(),$3)`,
    [companyId, periodId, userId],
  )
}

async function postSimpleActivity(params: {
  userId: string
  companyId: string
  fiscalPeriodId: string
  amount?: number
  taxable?: boolean
}): Promise<void> {
  if (!params.taxable) await carryLoss(params.companyId, params.fiscalPeriodId, params.userId)
  const pool = getPool()
  const entryId = randomUUID()
  const amount = params.amount ?? 1000
  await pool.query(
    `INSERT INTO public.journal_entries
       (id, user_id, company_id, fiscal_period_id, voucher_number, voucher_series,
        entry_date, description, source_type, status)
     VALUES ($1, $2, $3, $4, 0, 'A', '2025-06-01', 'Sale', 'manual', 'draft')`,
    [entryId, params.userId, params.companyId, params.fiscalPeriodId],
  )
  await pool.query(
    `INSERT INTO public.journal_entry_lines
       (journal_entry_id, account_number, debit_amount, credit_amount)
     VALUES ($1, '1930', $2, 0), ($1, '3001', 0, $2)`,
    [entryId, amount],
  )
  await pool.query(
    `SELECT * FROM public.commit_journal_entry($1::uuid, $2::uuid)`,
    [params.companyId, entryId],
  )
}

async function closePeriodViaRpc(
  companyId: string,
  fiscalPeriodId: string,
  userId: string,
  idempotencyKey: string,
  previewId?: string,
): Promise<Record<string, unknown>> {
  // The seeded company has no bank connection, so every cash account needs a
  // manual statement attestation before the books may close. Done here (rather
  // than in the seed) because it must happen after the test has posted its
  // activity, otherwise the ledger snapshot goes stale.
  await satisfyManualCashReconciliation({ companyId, fiscalPeriodId, userId })
  const canonicalPreviewId = previewId
    ?? await createCanonicalPreview(companyId, fiscalPeriodId, userId)
  const { rows } = await getPool().query(
    `SELECT public.execute_year_end_closing(
       $1::uuid, $2::uuid, $3::uuid, $4, NULL, $5::uuid
     ) AS result`,
    [companyId, fiscalPeriodId, userId, idempotencyKey, canonicalPreviewId],
  )
  return rows[0].result as Record<string, unknown>
}

async function createCanonicalPreview(
  companyId: string,
  fiscalPeriodId: string,
  userId: string,
): Promise<string> {
  const { rows: existing } = await getPool().query<{ id: string }>(
    `SELECT id
     FROM public.year_end_previews
     WHERE company_id = $1 AND fiscal_period_id = $2
     ORDER BY generated_at DESC
     LIMIT 1`,
    [companyId, fiscalPeriodId],
  )
  if (existing[0]?.id) return existing[0].id

  const { rows } = await getPool().query<{ result: { preview_id: string } }>(
    `SELECT public.create_year_end_preview(
       $1::uuid, $2::uuid, $3::uuid, '{}'::jsonb
     ) AS result`,
    [companyId, fiscalPeriodId, userId],
  )
  return rows[0].result.preview_id
}

async function stageAdjustmentGroup(
  companyId: string,
  fiscalPeriodId: string,
  userId: string,
  group: 'accrual' | 'disposition' | 'tax',
  items: unknown[],
): Promise<void> {
  await getPool().query(
    `SELECT public.stage_year_end_adjustments(
       $1::uuid, $2::uuid, $3::uuid, $4::text, $5::jsonb
     )`,
    [companyId, fiscalPeriodId, userId, group, JSON.stringify(items)],
  )
}

describe('execute_year_end_closing (atomic close)', () => {
  it.each([1000, -1000, 0.01, -0.01, 123.45, -123.45])('keeps prior result %s out of the next closing entry (Å4)', async net => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany({ shortYear: true })
    const pool = getPool()
    const book = async (period: string, type: string, date: string, debit: string, credit: string, amount: number) => {
      const id = randomUUID()
      await pool.query(
        `INSERT INTO public.journal_entries
           (id,user_id,company_id,fiscal_period_id,voucher_number,voucher_series,entry_date,description,source_type,status)
         VALUES ($1,$2,$3,$4,0,'A',$5,'Test',$6,'draft')`,
        [id,userId,companyId,period,date,type],
      )
      await pool.query(
        `INSERT INTO public.journal_entry_lines (journal_entry_id,account_number,debit_amount,credit_amount)
         VALUES ($1,$2,$4,0), ($1,$3,0,$4)`, [id,debit,credit,amount],
      )
      await pool.query('SELECT public.commit_journal_entry($1,$2)', [companyId,id])
    }
    await book(fiscalPeriodId, 'manual', '2025-03-01', net > 0 ? '1930' : '5010',
      net > 0 ? '3001' : '2990', Math.abs(net))
    await carryLoss(companyId, fiscalPeriodId, userId)
    const first = await closePeriodViaRpc(companyId, fiscalPeriodId, userId, 'first')
    const next = String(first.next_period_id)
    const confirm = (amount: string | null, date: string | null, actor = userId) =>
      withServiceRole(async db => (await db.query(
        'SELECT public.year_end_prior_result($1,$2,$3,$4,$5) AS result',
        [companyId, next, actor, amount, date],
      )).rows[0].result)
    const amount = net.toFixed(2)
    const date = '2025-07-01'
    // Entitlement for the closed year alone must never pay for its successor.
    await expect(confirm(null, null)).rejects.toThrow('PRIOR_RESULT_DENIED')
    if (Math.abs(net) === 123.45) {
      await pool.query(
        `INSERT INTO public.company_subscriptions
          (company_id,plan_id,plan_version_id,status,external_provider,external_subscription_id)
         SELECT $1,pv.plan_id,pv.id,'active','stripe',$2 FROM public.platform_plan_versions pv
         JOIN public.platform_price_plans pp ON pp.id=pv.plan_id
         WHERE pp.code='company_plus' AND pv.status='active' ORDER BY pv.version_number DESC LIMIT 1`,
        [companyId, 'sub_' + randomUUID()],
      )
    } else {
      await pool.query(
        `INSERT INTO public.one_time_purchases
           (company_id,product_id,purchase_type,status,fiscal_period_id,permanent_access,access_starts_at,paid_at,created_by)
         SELECT company_id,product_id,purchase_type,'active',$2,true,now(),now(),created_by
         FROM public.one_time_purchases WHERE company_id=$1 AND fiscal_period_id=$3`,
        [companyId,next,fiscalPeriodId],
      )
    }
    await carryLoss(companyId, next, userId)
    await book(next, 'manual', '2025-09-01', '1930', '3001', 500)
    const blocked = async () => (await pool.query(
      `SELECT code FROM public.year_end_db_blockers($1,$2) WHERE code='prior_result_on_2099'`,
      [companyId,next],
    )).rowCount
    expect(await blocked()).toBe(1)
    await expect(closePeriodViaRpc(companyId, next, userId, 'second')).rejects.toThrow(/YE_READINESS_BLOCKED: prior_result_on_2099/)
    if (Math.abs(net) === 1000) {
      // The period-bound purchase permits the workflow, but the prior year
      // is never inferred from an already partially transferred balance.
      const transfer = (value: number) => book(next, 'result_appropriation', '2025-09-02',
        net > 0 ? '2099' : '2098', net > 0 ? '2098' : '2099', value)
      await transfer(Math.abs(net) - 0.01)
      expect(await blocked()).toBe(1)
      await expect(confirm(amount, date)).rejects.toThrow('PRIOR_RESULT_REVIEW')
      await transfer(0.01)
    } else {
      await expect(confirm(null, null, await insertAuthUser())).rejects.toThrow('PRIOR_RESULT_DENIED')
      expect(await confirm(null, null)).toEqual({ amount, date })
      await pool.query('UPDATE public.company_settings SET bookkeeping_locked_through=$2 WHERE company_id=$1', [companyId, date])
      await expect(confirm(amount, date)).rejects.toThrow('PRIOR_RESULT_UNAVAILABLE')
      await pool.query('UPDATE public.company_settings SET bookkeeping_locked_through=NULL WHERE company_id=$1', [companyId])
      const request = await pool.query(
        `INSERT INTO public.fiscal_period_reopen_requests
          (company_id,fiscal_period_id,reason,requested_changes,annual_report_already_filed,
           tax_return_already_filed,designated_approver_name,requested_by,period_snapshot)
         VALUES ($1,$2,'Test av omföring','[]',false,false,'Test AB',$3,'{}') RETURNING id`,
        [companyId, fiscalPeriodId, userId],
      )
      await expect(confirm(amount, date)).rejects.toThrow('PRIOR_RESULT_REVIEW')
      await pool.query("UPDATE public.fiscal_period_reopen_requests SET status='rejected' WHERE id=$1", [request.rows[0].id])
      await expect(confirm(amount, '2025-07-02')).rejects.toThrow('PRIOR_RESULT_CHANGED')
      await expect(confirm('0.00', date)).rejects.toThrow('PRIOR_RESULT_CHANGED')
      await expect(confirm(null, date)).rejects.toThrow('PRIOR_RESULT_CHANGED')
      expect(await blocked()).toBe(1)
      const attempts = await Promise.allSettled([confirm(amount, date), confirm(amount, date)])
      expect(attempts.filter(r => r.status === 'fulfilled')).toHaveLength(1)
      expect(attempts.find(r => r.status === 'rejected')?.reason.message).toBe('PRIOR_RESULT_REVIEW')
      const entry = attempts.find(r => r.status === 'fulfilled')?.value.entry_id
      const events = await pool.query(
        `SELECT e.journal_entry_id, e.created_by, e.amount::text, j.status, j.source_type,
                to_char(j.entry_date, 'YYYY-MM-DD') AS date
         FROM public.year_end_equity_events e JOIN public.journal_entries j ON j.id=e.journal_entry_id
         WHERE e.company_id=$1 AND e.fiscal_period_id=$2 AND e.event_type='prior_year_result_transfer'`,
        [companyId, next],
      )
      expect(events.rows).toEqual([{ journal_entry_id: entry, created_by: userId, amount: Math.abs(net).toFixed(2),
        status: 'posted', source_type: 'result_appropriation', date }])
      await expect(confirm(amount, date)).rejects.toThrow('PRIOR_RESULT_REVIEW')
    }
    expect(await blocked()).toBe(0)
    // Prior activity is already contained in the next period's linked opening.
    // Count that opening once, including the transfer made on its first day.
    const snapshots = await pool.query(
      `SELECT eq.ledger_balance::float8 AS equity, wp.ledger_amount::float8 AS workpaper,
              cash.ledger_balance::float8 AS cash
       FROM public.__year_end_control_ledger_snapshot($1,'equity_accounts','2026-06-30') eq
       CROSS JOIN public.__year_end_workpaper_category_snapshot($1,$2,'equity') wp
       CROSS JOIN public.__year_end_cash_ledger_snapshot($1,'1930','2026-06-30') cash`, [companyId, next],
    )
    expect(snapshots.rows).toEqual([{ equity: net, workpaper: net, cash: 500 + Math.max(net, 0) }])
    const preview = await pool.query(
      `SELECT public.create_year_end_preview($1,$2,$3,'{}'::jsonb) AS result`, [companyId,next,userId],
    )
    // The year-end route uses a service client with a separately verified
    // actor. Subscription features depend on that role in company_feature_access.
    const closed = await withServiceRole(async db => (await db.query(
      `SELECT public.execute_year_end_closing($1,$2,$3,'resolved',NULL,$4,$5) AS result`,
      [companyId, next, userId, preview.rows[0].result.preview_id, randomUUID()],
    )).rows[0].result)
    expect(closed.status).toBe('closed')
    const { rows } = await pool.query(
      `SELECT l.account_number, sum(l.credit_amount-l.debit_amount)::float8 AS balance
       FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
       WHERE j.company_id=$1 AND j.fiscal_period_id=$2 AND j.status='posted'
         AND l.account_number IN ('2098','2099') GROUP BY 1 ORDER BY 1`, [companyId,next],
    )
    expect(rows).toEqual([{ account_number: '2098', balance: net }, { account_number: '2099', balance: 500 }])
  })

  it('posts disposition, tax and accrual separately before one canonical closing entry', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    await postSimpleActivity({ userId, companyId, fiscalPeriodId, taxable: true })

    await stageAdjustmentGroup(companyId, fiscalPeriodId, userId, 'disposition', [
      {
        stable_key: 'pg-disposition-1',
        adjustment_kind: 'periodiseringsfond',
        description: 'Avsättning till periodiseringsfond',
        journal_lines: [
          { account_number: '8811', debit_amount: 100, credit_amount: 0 },
          { account_number: '2120', debit_amount: 0, credit_amount: 100 },
        ],
      },
      {
        stable_key: 'pg-disposition-2',
        adjustment_kind: 'overavskrivning',
        description: 'Förändring överavskrivning',
        journal_lines: [
          { account_number: '8850', debit_amount: 40, credit_amount: 0 },
          { account_number: '2150', debit_amount: 0, credit_amount: 40 },
        ],
      },
    ])
    await stageAdjustmentGroup(companyId, fiscalPeriodId, userId, 'tax', [{
      stable_key: 'pg-tax-1',
      adjustment_kind: 'bolagsskatt',
      description: 'Beräknad bolagsskatt',
      journal_lines: [
        { account_number: '8910', debit_amount: 170, credit_amount: 0 },
        { account_number: '2510', debit_amount: 0, credit_amount: 170 },
      ],
    }])
    await stageAdjustmentGroup(companyId, fiscalPeriodId, userId, 'accrual', [{
      stable_key: 'pg-accrual-1',
      adjustment_kind: 'manual_accrual',
      description: 'Upplupen kostnad',
      reversal_date: '2026-01-01',
      journal_lines: [
        { account_number: '6990', debit_amount: 25, credit_amount: 0 },
        { account_number: '2990', debit_amount: 0, credit_amount: 25 },
      ],
    }])

    const result = await closePeriodViaRpc(
      companyId,
      fiscalPeriodId,
      userId,
      'adjustments-combined',
    )
    expect(result.status).toBe('closed')

    const { rows } = await getPool().query<{ source_type: string; count: string }>(
      `SELECT source_type, count(*)::text AS count
       FROM public.journal_entries
       WHERE company_id = $1 AND fiscal_period_id = $2 AND status = 'posted'
         AND source_type IN (
           'year_end_accrual', 'year_end_disposition',
           'year_end_tax_adjustment', 'year_end_closing'
         )
       GROUP BY source_type`,
      [companyId, fiscalPeriodId],
    )
    expect(Object.fromEntries(rows.map((row) => [row.source_type, Number(row.count)]))).toEqual({
      year_end_accrual: 1,
      year_end_closing: 1,
      year_end_disposition: 2,
      year_end_tax_adjustment: 1,
    })
  })

  it('closes the period atomically: closing entry, lock, close, next period, IB, continuity', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    await postSimpleActivity({ userId, companyId, fiscalPeriodId })

    const result = await closePeriodViaRpc(companyId, fiscalPeriodId, userId, 'k1')
    expect(result.idempotent).toBe(false)
    expect(result.closing_entry_id).toBeTruthy()
    expect(result.opening_balance_entry_id).toBeTruthy()
    expect(result.next_period_id).toBeTruthy()

    const pool = getPool()
    const { rows: periodRows } = await pool.query(
      `SELECT is_closed, locked_at, closing_entry_id FROM public.fiscal_periods WHERE id = $1`,
      [fiscalPeriodId],
    )
    expect(periodRows[0].is_closed).toBe(true)
    expect(periodRows[0].locked_at).not.toBeNull()
    expect(periodRows[0].closing_entry_id).toBe(result.closing_entry_id)

    const { rows: nextRows } = await pool.query(
      `SELECT opening_balance_entry_id, opening_balances_set, continuity_verified
       FROM public.fiscal_periods WHERE id = $1`,
      [result.next_period_id],
    )
    expect(nextRows[0].opening_balance_entry_id).toBe(result.opening_balance_entry_id)
    expect(nextRows[0].opening_balances_set).toBe(true)
    expect(nextRows[0].continuity_verified).toBe(true)

    // Class 3-8 must net to zero after closing.
    const { rows: netRows } = await pool.query(
      `SELECT COALESCE(round(sum(l.debit_amount - l.credit_amount), 2), 0) AS net
       FROM public.journal_entry_lines l
       JOIN public.journal_entries e ON e.id = l.journal_entry_id
       WHERE e.fiscal_period_id = $1 AND e.status IN ('posted','reversed')
         AND substring(l.account_number, 1, 1) IN ('3','4','5','6','7','8')`,
      [fiscalPeriodId],
    )
    expect(Number(netRows[0].net)).toBe(0)

    // The run is recorded as closed.
    const { rows: runRows } = await pool.query(
      `SELECT status, idempotency_key FROM public.year_end_runs
       WHERE fiscal_period_id = $1 AND status = 'closed'`,
      [fiscalPeriodId],
    )
    expect(runRows).toHaveLength(1)
    expect(runRows[0].idempotency_key).toBe('k1')
  })

  it('replays idempotently on the same key and rejects a different key (B09)', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    await postSimpleActivity({ userId, companyId, fiscalPeriodId })

    // The preview snapshots readiness, so the manual cash attestation has to
    // exist BEFORE it is generated. A preview taken while a blocker is still
    // open carries that blocked state into the close.
    await satisfyManualCashReconciliation({ companyId, fiscalPeriodId, userId })
    const previewId = await createCanonicalPreview(companyId, fiscalPeriodId, userId)
    const first = await closePeriodViaRpc(
      companyId,
      fiscalPeriodId,
      userId,
      'retry-key',
      previewId,
    )
    const replay = await closePeriodViaRpc(
      companyId,
      fiscalPeriodId,
      userId,
      'retry-key',
      previewId,
    )
    expect(replay.idempotent).toBe(true)
    expect(replay.closing_entry_id).toBe(first.closing_entry_id)

    // A different idempotency key must never produce a second close. The
    // canonical preview was consumed by the run above, so the guard that fires
    // first is YE_PREVIEW_ALREADY_EXECUTED rather than YE_ALREADY_CLOSED —
    // both are stable, specific codes meaning "this close already happened",
    // and neither degrades to a generic failure. The invariant that matters is
    // asserted below: still exactly one closing entry and one IB.
    await expect(
      closePeriodViaRpc(companyId, fiscalPeriodId, userId, 'different-key'),
    ).rejects.toThrow(/YE_ALREADY_CLOSED|YE_PREVIEW_ALREADY_EXECUTED/)

    // Still exactly one closing entry + one IB.
    const { rows } = await getPool().query(
      `SELECT count(*)::int AS n FROM public.journal_entries
       WHERE company_id = $1 AND source_type = 'year_end_closing' AND status = 'posted'`,
      [companyId],
    )
    expect(rows[0].n).toBe(1)
  })

  it('two concurrent closes yield exactly one closing entry and one IB (B09)', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    await postSimpleActivity({ userId, companyId, fiscalPeriodId })
    // The preview snapshots readiness, so the manual cash attestation has to
    // exist BEFORE it is generated. A preview taken while a blocker is still
    // open carries that blocked state into the close.
    await satisfyManualCashReconciliation({ companyId, fiscalPeriodId, userId })
    const previewId = await createCanonicalPreview(companyId, fiscalPeriodId, userId)

    const results = await Promise.allSettled([
      closePeriodViaRpc(companyId, fiscalPeriodId, userId, 'conc-key', previewId),
      closePeriodViaRpc(companyId, fiscalPeriodId, userId, 'conc-key', previewId),
    ])
    // Both should resolve (second is an idempotent replay after the advisory
    // lock releases) — or the second may fail with ALREADY_CLOSED if it used
    // a different key. With the same key both succeed.
    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    expect(fulfilled.length).toBe(2)

    const pool = getPool()
    const { rows: closing } = await pool.query(
      `SELECT count(*)::int AS n FROM public.journal_entries
       WHERE company_id = $1 AND source_type = 'year_end_closing' AND status = 'posted'`,
      [companyId],
    )
    expect(closing[0].n).toBe(1)
    const { rows: obs } = await pool.query(
      `SELECT count(*)::int AS n FROM public.journal_entries
       WHERE company_id = $1 AND source_type = 'opening_balance' AND status = 'posted'`,
      [companyId],
    )
    expect(obs[0].n).toBe(1)
  })

  it('readiness runs INSIDE the transaction and fails closed on drafts (B03/B04)', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    await postSimpleActivity({ userId, companyId, fiscalPeriodId })

    // Leave a draft in the period.
    await getPool().query(
      `INSERT INTO public.journal_entries
         (id, user_id, company_id, fiscal_period_id, voucher_number, voucher_series,
          entry_date, description, source_type, status)
       VALUES ($1, $2, $3, $4, 0, 'A', '2025-06-02', 'Draft', 'manual', 'draft')`,
      [randomUUID(), userId, companyId, fiscalPeriodId],
    )

    await expect(
      closePeriodViaRpc(companyId, fiscalPeriodId, userId, 'draft-key'),
    ).rejects.toThrow(/YE_READINESS_BLOCKED: draft_entries/)

    // Nothing persisted: period fully open, no closing entry, no run row.
    const pool = getPool()
    const { rows: periodRows } = await pool.query(
      `SELECT is_closed, locked_at, closing_entry_id FROM public.fiscal_periods WHERE id = $1`,
      [fiscalPeriodId],
    )
    expect(periodRows[0].is_closed).toBe(false)
    expect(periodRows[0].locked_at).toBeNull()
    expect(periodRows[0].closing_entry_id).toBeNull()
    const { rows: entries } = await pool.query(
      `SELECT count(*)::int AS n FROM public.journal_entries
       WHERE company_id = $1 AND source_type IN ('year_end_closing','opening_balance')`,
      [companyId],
    )
    expect(entries[0].n).toBe(0)
  })

  it('a failing close leaves the books completely untouched (B02)', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    await postSimpleActivity({ userId, companyId, fiscalPeriodId })

    // Pre-create the next period WITH an opening balance from another source
    // so the close fails midway (after posting the closing entry).
    const nextPeriodId = await insertFiscalPeriod({
      userId,
      companyId,
      periodStart: '2026-01-01',
      periodEnd: '2026-12-31',
      name: '2026-next',
    })
    const obEntry = randomUUID()
    await getPool().query(
      `INSERT INTO public.journal_entries
         (id, user_id, company_id, fiscal_period_id, voucher_number, voucher_series,
          entry_date, description, source_type, status)
       VALUES ($1, $2, $3, $4, 0, 'A', '2026-01-01', 'IB other', 'opening_balance', 'draft')`,
      [obEntry, userId, companyId, nextPeriodId],
    )
    await getPool().query(
      `INSERT INTO public.journal_entry_lines
         (journal_entry_id, account_number, debit_amount, credit_amount)
       VALUES ($1, '1930', 500, 0), ($1, '2099', 0, 500)`,
      [obEntry],
    )
    await getPool().query(`SELECT * FROM public.commit_journal_entry($1::uuid, $2::uuid)`, [
      companyId,
      obEntry,
    ])
    await getPool().query(
      `UPDATE public.fiscal_periods SET opening_balance_entry_id = $1, opening_balances_set = true WHERE id = $2`,
      [obEntry, nextPeriodId],
    )

    await expect(
      closePeriodViaRpc(companyId, fiscalPeriodId, userId, 'fail-key'),
    ).rejects.toThrow(/YE_READINESS_BLOCKED: next_period_has_ob/)

    // Fully open — the closing entry that may have been created inside the
    // transaction was rolled back with it.
    const pool = getPool()
    const { rows: periodRows } = await pool.query(
      `SELECT is_closed, locked_at, closing_entry_id FROM public.fiscal_periods WHERE id = $1`,
      [fiscalPeriodId],
    )
    expect(periodRows[0].is_closed).toBe(false)
    expect(periodRows[0].locked_at).toBeNull()
    expect(periodRows[0].closing_entry_id).toBeNull()
    const { rows: yeEntries } = await pool.query(
      `SELECT count(*)::int AS n FROM public.journal_entries
       WHERE company_id = $1 AND source_type = 'year_end_closing'`,
      [companyId],
    )
    expect(yeEntries[0].n).toBe(0)
  })

  it('reuses an existing exact opening balance and repairs the missing period link', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    await postSimpleActivity({ userId, companyId, fiscalPeriodId })
    const nextPeriodId = await insertFiscalPeriod({
      userId,
      companyId,
      periodStart: '2026-01-01',
      periodEnd: '2026-12-31',
      name: '2026',
    })
    const existingObId = randomUUID()
    await getPool().query(
      `INSERT INTO public.journal_entries
         (id, user_id, company_id, fiscal_period_id, voucher_number, voucher_series,
          entry_date, description, source_type, status)
       VALUES ($1, $2, $3, $4, 0, 'A', '2026-01-01', 'Existing exact IB',
         'opening_balance', 'draft')`,
      [existingObId, userId, companyId, nextPeriodId],
    )
    await getPool().query(
      `INSERT INTO public.journal_entry_lines
         (journal_entry_id, account_number, debit_amount, credit_amount)
       VALUES ($1, '1930', 1000, 0), ($1, '2099', 0, 1000)`,
      [existingObId],
    )
    await getPool().query(
      `SELECT * FROM public.commit_journal_entry($1::uuid, $2::uuid)`,
      [companyId, existingObId],
    )

    const result = await closePeriodViaRpc(
      companyId,
      fiscalPeriodId,
      userId,
      'reuse-ob-key',
    )
    expect(result.opening_balance_entry_id).toBe(existingObId)
    expect(result.opening_balance_created).toBe(false)
    expect(result.next_period_created).toBe(false)

    const { rows } = await getPool().query(
      `SELECT opening_balance_entry_id, continuity_verified
       FROM public.fiscal_periods WHERE id = $1`,
      [nextPeriodId],
    )
    expect(rows[0].opening_balance_entry_id).toBe(existingObId)
    expect(rows[0].continuity_verified).toBe(true)
  })

  it('rejects a future period separated by a date gap and rolls back the close', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    await postSimpleActivity({ userId, companyId, fiscalPeriodId })
    await insertFiscalPeriod({
      userId,
      companyId,
      periodStart: '2026-02-01',
      periodEnd: '2027-01-31',
      name: 'Gap year',
    })

    await expect(
      closePeriodViaRpc(companyId, fiscalPeriodId, userId, 'gap-key'),
    ).rejects.toThrow(/YE_NEXT_PERIOD_NOT_CONTIGUOUS/)

    const { rows } = await getPool().query(
      `SELECT is_closed, closing_entry_id FROM public.fiscal_periods WHERE id = $1`,
      [fiscalPeriodId],
    )
    expect(rows[0]).toMatchObject({ is_closed: false, closing_entry_id: null })
  })

  it('exposes execute only to service_role and uses the seven-argument signature', async () => {
    const { rows } = await getPool().query(
      `SELECT
         to_regprocedure(
           'public.execute_year_end_closing(uuid,uuid,uuid,text,jsonb,uuid,text)'
         ) IS NOT NULL AS signature_exists,
         has_function_privilege(
           'authenticated',
           'public.execute_year_end_closing(uuid,uuid,uuid,text,jsonb,uuid,text)',
           'EXECUTE'
         ) AS authenticated_can_execute,
         has_function_privilege(
           'service_role',
           'public.execute_year_end_closing(uuid,uuid,uuid,text,jsonb,uuid,text)',
           'EXECUTE'
         ) AS service_role_can_execute`,
    )
    expect(rows[0]).toEqual({
      signature_exists: true,
      authenticated_can_execute: false,
      service_role_can_execute: true,
    })
  })

  it('DB unique index blocks a second posted year_end_closing entry per period', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()

    // Insert one posted year_end_closing entry directly into the OPEN period (with
    // balanced lines in the same transaction so the deferred balance guard
    // passes), then attempt a second — the partial unique index must reject.
    const client = await getPool().connect()
    try {
      const insertPostedYearEnd = async (voucherNumber: number) => {
        const id = randomUUID()
        await client.query('BEGIN')
        await client.query(
          `INSERT INTO public.journal_entries
             (id, user_id, company_id, fiscal_period_id, voucher_number, voucher_series,
              entry_date, description, source_type, status, committed_at)
           VALUES ($1, $2, $3, $4, $5, 'A', '2025-12-31', 'Close', 'year_end_closing', 'posted', now())`,
          [id, userId, companyId, fiscalPeriodId, voucherNumber],
        )
        await client.query(
          `INSERT INTO public.journal_entry_lines
             (journal_entry_id, account_number, debit_amount, credit_amount)
           VALUES ($1, '3001', 100, 0), ($1, '2099', 0, 100)`,
          [id],
        )
        await client.query('COMMIT')
      }

      await insertPostedYearEnd(9001)
      await expect(insertPostedYearEnd(9002)).rejects.toThrow(
        /journal_entries_one_year_end_closing_per_period|duplicate key/,
      )
      await client.query('ROLLBACK').catch(() => {})
    } finally {
      client.release()
    }
  })
})

describe('post_currency_revaluation (database-verified FX snapshot, B05)', () => {
  async function callReval(
    companyId: string,
    periodId: string,
    userId: string,
    clientSnapshotKey: string,
    lines: unknown[] = [],
    items: unknown[] = [],
  ): Promise<Record<string, unknown>> {
    const { rows } = await getPool().query(
      `SELECT public.post_currency_revaluation(
         $1::uuid, $2::uuid, $3::uuid, '2025-12-31'::date,
         $4, $5::jsonb, $6::jsonb
       ) AS result`,
      [companyId, periodId, userId, clientSnapshotKey, JSON.stringify(lines), JSON.stringify(items)],
    )
    return rows[0].result as Record<string, unknown>
  }

  it('revalues an open EUR invoice once, closes once and reverses the gain on the first day of the new year', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    const pool = getPool()
    const { rows: [invoice] } = await pool.query(
      `INSERT INTO public.invoices (user_id,company_id,invoice_date,due_date,invoice_number,status,currency,exchange_rate,total,subtotal)
       VALUES ($1,$2,'2025-12-10','2026-01-10','FX-1','sent','EUR',10,100,100) RETURNING id`,
      [userId,companyId])
    await pool.query(
      `SELECT public.__ye_post_entry($1,$2,$3,'2025-12-10','EUR','manual','A',$4::jsonb,null)`,
      [companyId,userId,fiscalPeriodId,JSON.stringify([
        { account_number:'1510',debit_amount:1000,credit_amount:0 },
        { account_number:'3001',debit_amount:0,credit_amount:1000 },
      ])])
    const item = { invoice_id: invoice.id, currency:'EUR', open_amount_currency:100, rate_original:10,
      rate_closing:11, rate_closing_date:'2025-12-30', rate_source:'riksbanken',
      open_amount_sek_original:1000, unrealized_diff_sek:100 }
    const lines = [
      { account_number:'1510', debit_amount:100, credit_amount:0, line_description:'Omvärdering kundfordringar — orealiserad kursvinst' },
      { account_number:'3960', debit_amount:0, credit_amount:100, line_description:'Orealiserade valutakursvinster' },
    ]
    const post = () => callReval(companyId,fiscalPeriodId,userId,'fx',lines,[item])
    await expect(post()).rejects.toThrow(/FX_RATE_SNAPSHOT_MISSING/)
    await pool.query(
      `INSERT INTO public.year_end_fx_rate_snapshots(company_id,fiscal_period_id,balance_date,currency,observed_date,rate,source,source_reference,source_payload_hash)
       VALUES ($1,$2,'2025-12-31','EUR','2025-12-30',11,'riksbanken','synthetic',repeat('a',64))`,
      [companyId,fiscalPeriodId])
    const fx = await post()
    expect(fx.entry_id).toBeTruthy()
    expect((await post()).entry_id).toBe(fx.entry_id)
    await carryLoss(companyId, fiscalPeriodId, userId)
    const close = () => closePeriodViaRpc(companyId,fiscalPeriodId,userId,'fx-close')
    const result = await close()
    expect(result.revaluation_entry_id).toBe(fx.entry_id)
    expect((await close()).closing_entry_id).toBe(result.closing_entry_id)
    const { rows } = await pool.query(
      `SELECT j.entry_date::text AS day, j.source_type, (l.credit_amount-l.debit_amount)::int AS net
       FROM journal_entries j JOIN journal_entry_lines l ON l.journal_entry_id=j.id
       WHERE j.company_id=$1 AND l.account_number='3960' AND j.status='posted'
       ORDER BY j.entry_date,j.source_type`, [companyId])
    expect(rows).toEqual([
      { day:'2025-12-31', source_type:'currency_revaluation', net:100 },
      { day:'2025-12-31', source_type:'year_end_closing', net:-100 },
      { day:'2026-01-01', source_type:'currency_revaluation_reversal', net:-100 },
    ])
  })

  it('Å2 reproduces the former schema lookup failure even with no foreign currency items', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    const sql = readFileSync('supabase/migrations/20260720130000_year_end_fx_database_verification.sql', 'utf8')
    const start = sql.indexOf('create or replace function public.post_currency_revaluation(')
    const end = sql.indexOf('$$;', start)
    expect(start).toBeGreaterThan(0)
    expect(end).toBeGreaterThan(start)
    // Only the historical definition gets a temporary name. It is never
    // installed in public, and the fixture is rolled back on either outcome.
    const historical = sql.slice(start, end + 3)
      .replace('public.post_currency_revaluation(', 'pg_temp.year_end_fx_legacy(')
    const client = await getPool().connect()
    try {
      await client.query('BEGIN')
      const { rows } = await client.query(
        `SELECT n.nspname AS installed FROM pg_extension e JOIN pg_namespace n ON e.extnamespace=n.oid
         WHERE e.extname='pgcrypto'`,
      )
      expect(rows[0]?.installed).toMatch(/^(public|extensions)$/)
      await client.query(historical)
      await client.query('SAVEPOINT before_legacy')
      const params = [companyId, fiscalPeriodId, userId]
      const args = "($1::uuid, $2::uuid, $3::uuid, '2025-12-31'::date, 'fixture', '[]'::jsonb, '[]'::jsonb)"
      const legacy = client.query('SELECT pg_temp.year_end_fx_legacy' + args, params)
      if (rows[0].installed === 'extensions') {
        await expect(legacy).rejects.toMatchObject({
          code: '42883', message: expect.stringContaining('digest(bytea, unknown)'),
        })
      } else {
        await expect(legacy).resolves.toMatchObject({ rowCount: 1 })
      }
      await client.query('ROLLBACK TO before_legacy')
      const current = await client.query('SELECT public.post_currency_revaluation' + args + ' AS result', params)
      expect(current.rows[0].result).toMatchObject({ entry_id: null, reused: false })
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
  })

  it('derives the canonical empty snapshot in PostgreSQL and reuses it regardless of a client key', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()

    const first = await callReval(companyId, fiscalPeriodId, userId, 'client-key-1')
    expect(first.reused).toBe(false)
    expect(first.entry_id).toBeNull()
    expect(first.snapshot_key).not.toBe('client-key-1')

    const replay = await callReval(companyId, fiscalPeriodId, userId, 'manipulated-client-key')
    expect(replay.reused).toBe(true)
    expect(replay.entry_id).toBeNull()
    expect(replay.run_id).toBe(first.run_id)
    expect(replay.snapshot_key).toBe(first.snapshot_key)
  })

  it('rejects balanced but client-invented journal lines when the database has no FX exposure', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    const inventedLines = [
      { account_number: '1510', debit_amount: 100, credit_amount: 0, line_description: 'FX' },
      { account_number: '3960', debit_amount: 0, credit_amount: 100, line_description: 'FX gain' },
    ]

    await expect(
      callReval(companyId, fiscalPeriodId, userId, 'client-key', inventedLines),
    ).rejects.toThrow(/FX_LINES_MISMATCH/)

    const { rows } = await getPool().query(
      `SELECT count(*)::int AS n
       FROM public.journal_entries
       WHERE company_id = $1 AND source_type = 'currency_revaluation'`,
      [companyId],
    )
    expect(rows[0].n).toBe(0)
  })

  it('refuses to revalue a closed/locked period', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany({ isClosed: true })
    await expect(
      callReval(companyId, fiscalPeriodId, userId, 'client-key'),
    ).rejects.toThrow(/FX_PERIOD_CLOSED/)
  })
})

describe('FX verification through the atomic close (B01 + B08)', () => {
  it('rejects a manipulated FX payload before closing and leaves the period economically untouched', async () => {
    const { userId, companyId, fiscalPeriodId } = await seedCompany()
    await postSimpleActivity({ userId, companyId, fiscalPeriodId })

    const manipulated = {
      balance_date: '2025-12-31',
      snapshot_key: 'attacker-controlled',
      lines: [
        { account_number: '1510', debit_amount: 250, credit_amount: 0, line_description: 'FX' },
        { account_number: '3960', debit_amount: 0, credit_amount: 250, line_description: 'FX gain' },
      ],
      items: [],
    }
    // The preview snapshots readiness, so the manual cash attestation has to
    // exist BEFORE it is generated. A preview taken while a blocker is still
    // open carries that blocked state into the close.
    await satisfyManualCashReconciliation({ companyId, fiscalPeriodId, userId })
    const previewId = await createCanonicalPreview(companyId, fiscalPeriodId, userId)

    await expect(
      getPool().query(
        `SELECT public.execute_year_end_closing(
           $1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb, $6::uuid
         ) AS result`,
        [
          companyId,
          fiscalPeriodId,
          userId,
          'fx-close-key',
          JSON.stringify(manipulated),
          previewId,
        ],
      ),
    ).rejects.toThrow(/FX_LINES_MISMATCH/)

    const { rows: periodRows } = await getPool().query(
      `SELECT is_closed, locked_at, closing_entry_id
       FROM public.fiscal_periods WHERE id = $1`,
      [fiscalPeriodId],
    )
    expect(periodRows[0]).toMatchObject({
      is_closed: false,
      locked_at: null,
      closing_entry_id: null,
    })

    const { rows: entries } = await getPool().query(
      `SELECT count(*)::int AS n
       FROM public.journal_entries
       WHERE fiscal_period_id = $1
         AND source_type IN ('year_end', 'year_end_closing', 'currency_revaluation')`,
      [fiscalPeriodId],
    )
    expect(entries[0].n).toBe(0)
  })
})

describe('AB final provision and profit appropriation', () => {
  it.each([0, 15000])('refuses 100,000 profit with %i current tax before locking', async amount => {
    const seed = await seedCompany()
    const {companyId, fiscalPeriodId, userId} = seed
    await postSimpleActivity({...seed, amount:100000, taxable:true})
    if (amount) await stageAdjustmentGroup(companyId, fiscalPeriodId, userId, 'disposition', [{
      stable_key:'bolagsskatt', adjustment_kind:'bolagsskatt', description:'Tax',
      journal_lines:[
        {account_number:'8910', debit_amount:amount, credit_amount:0},
        {account_number:'2512', debit_amount:0, credit_amount:amount},
      ],
    }])
    await expect(closePeriodViaRpc(companyId, fiscalPeriodId, userId, 'tax-blocked')).rejects.toThrow('corporate_tax')
    const {rows} = await getPool().query(
      'SELECT is_closed,closing_entry_id FROM public.fiscal_periods WHERE company_id=$1 AND id=$2',
      [companyId, fiscalPeriodId],
    )
    expect(rows).toEqual([{is_closed:false, closing_entry_id:null}])
  })

  it('rejects a changed approved loss in the same transaction, even if tax stays zero', async () => {
    const seed = await seedCompany()
    const {companyId, fiscalPeriodId, userId} = seed
    await postSimpleActivity(seed)
    await satisfyManualCashReconciliation(seed)
    const pool = getPool()
    const {rows:[row]} = await pool.query(
      `SELECT id FROM public.tax_declaration_adjustments WHERE company_id=$1 AND fiscal_period_id=$2
       AND field_code='7763'`, [companyId,fiscalPeriodId],
    )
    const evidence = {taxable:-9000, ledgerResult:1000, tax:0, alreadyReserved:0,
      interest:null, adjustments:[{id:row.id, code:'7763', amount:10000}]}
    const {rows:[preview]} = await pool.query(
      `SELECT public.create_year_end_preview($1,$2,$3,$4)->>'preview_id' AS id`,
      [companyId,fiscalPeriodId,userId,{abTax:evidence}],
    )
    await pool.query('UPDATE public.tax_declaration_adjustments SET amount=9999 WHERE company_id=$1 AND id=$2',
      [companyId,row.id])
    await expect(closePeriodViaRpc(companyId,fiscalPeriodId,userId,'loss-changed',preview.id))
      .rejects.toThrow('YE_ADJUSTMENTS_CHANGED')
    const {rows} = await pool.query(
      'SELECT is_closed,closing_entry_id FROM public.fiscal_periods WHERE company_id=$1 AND id=$2',
      [companyId, fiscalPeriodId],
    )
    expect(rows).toEqual([{is_closed:false, closing_entry_id:null}])
  })

  it('keeps the original approval in the audit log and requires approval of the new result', async () => {
    const seed = await seedCompany()
    const {companyId,fiscalPeriodId,userId} = seed
    const pool = getPool()
    await postSimpleActivity({...seed,amount:100000,taxable:true})
    const approve = async () => (await pool.query(
      `SELECT public.record_year_end_profit_disposition($1,$2,$3,'{}') AS decision`,
      [companyId,fiscalPeriodId,userId],
    )).rows[0].decision
    const initial = await approve()
    expect(initial.current_year_result).toBe(100000)
    await stageAdjustmentGroup(companyId,fiscalPeriodId,userId,'disposition',[
      {stable_key:'fond',adjustment_kind:'periodiseringsfond_avsattning',description:'P-fond',journal_lines:[
        {account_number:'8811',debit_amount:25000,credit_amount:0},
        {account_number:'2125',debit_amount:0,credit_amount:25000},
      ]},
      {stable_key:'skatt',adjustment_kind:'bolagsskatt',description:'Skatt',journal_lines:[
        {account_number:'8910',debit_amount:15450,credit_amount:0},
        {account_number:'2512',debit_amount:0,credit_amount:15450},
      ]},
    ])
    await closePeriodViaRpc(companyId,fiscalPeriodId,userId,'adjusted-result')
    const {rows} = await pool.query(
      'SELECT status FROM public.year_end_profit_dispositions WHERE company_id=$1 AND id=$2',
      [companyId,initial.id],
    )
    expect(rows).toEqual([{status:'superseded'}])
    expect((await approve()).current_year_result).toBe(59550)
    const audit = await pool.query(
      `SELECT old_state->'current_year_result' AS previous, new_state->'current_year_result' AS revised
       FROM public.audit_log WHERE company_id=$1 AND record_id=$2 AND new_state->>'status'='superseded'`,
      [companyId,initial.id],
    )
    expect(audit.rows).toEqual([{previous:100000,revised:59550}])
  })
})
