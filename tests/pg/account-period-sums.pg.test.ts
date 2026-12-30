import { describe, expect, it } from 'vitest'
import {
  insertAuthUser,
  insertBalancedLines,
  insertDraftJournalEntry,
  seedCompany,
} from '@/tests/pg/fixtures'
import { getPool, withUserContext } from '@/tests/pg/setup'

/** Covers 20260925124000_ledger_indexes_and_account_sums. */
describe('account_period_sums', () => {
  it('sums posted vouchers per account with the report filters', async () => {
    const s = await seedCompany()
    // Posted fixture vouchers are 1930 D 1000 / 3001 C 1000 (lines are immutable once posted).
    await insertDraftJournalEntry({ ...s, entryDate: '2026-02-01', status: 'posted', voucherNumber: 1 })
    await insertDraftJournalEntry({ ...s, entryDate: '2026-03-01', status: 'posted', voucherNumber: 2 })
    const draft = await insertDraftJournalEntry({ ...s, entryDate: '2026-03-02' })
    await insertBalancedLines(draft, 9999)

    const sums = await withUserContext(s.userId, (c) =>
      c.query(
        `SELECT account_number, debit::float AS d, credit::float AS c FROM public.account_period_sums($1, $2) ORDER BY account_number`,
        [s.companyId, s.fiscalPeriodId],
      ),
    )
    expect(sums.rows).toEqual([
      { account_number: '1930', d: 2000, c: 0 },
      { account_number: '3001', d: 0, c: 2000 },
    ])

    const march = await withUserContext(s.userId, (c) =>
      c.query(
        `SELECT account_number, debit::float AS d FROM public.account_period_sums($1, $2, '2026-03-01', '2026-03-31') WHERE account_number = '1930'`,
        [s.companyId, s.fiscalPeriodId],
      ),
    )
    expect(march.rows[0].d).toBe(1000)
  })

  it('refuses a user outside the company', async () => {
    const s = await seedCompany()
    const outsider = await insertAuthUser()
    await expect(
      withUserContext(outsider, (c) =>
        c.query(`SELECT * FROM public.account_period_sums($1, $2)`, [s.companyId, s.fiscalPeriodId]),
      ),
    ).rejects.toMatchObject({ code: '42501' })
  })
})

describe('account_period_sums_snapshot', () => {
  it('uses the same period, date and voucher filters in one scalar result', async () => {
    const s = await seedCompany()
    const post = (entryDate: string, voucherNumber: number) =>
      insertDraftJournalEntry({ ...s, entryDate, status: 'posted', voucherNumber })
    await post('2026-02-01', 1)
    await post('2026-03-01', 2)
    const excluded = await post('2026-03-02', 3)
    await post('2026-04-01', 4)
    const { rows } = await withUserContext(s.userId, c => c.query(
      `select public.account_period_sums_snapshot($1,$2,'2026-03-01','2026-03-31',$3) march,
              public.account_period_sums_snapshot($1,$2,'2026-05-01') empty`,
      [s.companyId, s.fiscalPeriodId, excluded],
    ))
    expect(rows).toEqual([{ march: [
      { account_number: '1930', debit: 1000, credit: 0 },
      { account_number: '3001', debit: 0, credit: 1000 },
    ], empty: [] }])
  })

  it('preserves the company restriction on the original aggregate', async () => {
    const s = await seedCompany()
    const outsider = await insertAuthUser()
    await expect(withUserContext(outsider, c => c.query(
      'select public.account_period_sums_snapshot($1,$2)', [s.companyId, s.fiscalPeriodId],
    ))).rejects.toMatchObject({ code: '42501' })
  })
})

it.each([10000, -10000])(
  'F125 removes closing and storno together after repeated closes, result %i',
  async (result) => {
    const s = await seedCompany()
    const db = getPool()
    const post = async (type: string, account: string, amount: number, reverses: string | null = null) => {
      const lines = [
        { account_number: '3001', debit_amount: Math.max(-amount, 0), credit_amount: Math.max(amount, 0) },
        { account_number: account, debit_amount: Math.max(amount, 0), credit_amount: Math.max(-amount, 0) },
      ]
      const { rows } = await db.query(
        "select public.__ye_post_entry($1,$2,$3,'2026-12-31','Prov',$4,'A',$5,$6) id",
        [s.companyId, s.userId, s.fiscalPeriodId, type, JSON.stringify(lines), reverses],
      )
      return rows[0].id
    }
    await post('manual', '1930', result)
    for (let i = 0; i < 2; i++) {
      const id = await post('year_end', '2099', -result)
      const reversal = await post('storno', '2099', result, id)
      await db.query("update journal_entries set status='reversed',reversed_by_id=$1 where id=$2", [
        reversal,
        id,
      ])
    }
    await post('year_end', '2099', -result)
    const { rows } = await db.query(
      "select (credit-debit)::int as result from account_period_sums($1,$2,null,null,null,array['year_end','year_end_closing']) where account_number='3001'",
      [s.companyId, s.fiscalPeriodId],
    )
    expect(rows).toEqual([{ result }])
    const { rows: snapshot } = await db.query(
      "select public.account_period_sums_snapshot($1,$2,null,null,null,array['year_end','year_end_closing']) as totals",
      [s.companyId, s.fiscalPeriodId],
    )
    expect(snapshot[0].totals).toEqual([
      { account_number: '1930', debit: Math.max(result, 0), credit: Math.max(-result, 0) },
      { account_number: '3001', debit: Math.max(-result, 0), credit: Math.max(result, 0) },
    ])
  },
)

it.each([false, true])('F74 records the requested changes atomically, filed=%s', async (filed) => {
  const s = await seedCompany()
  const closingId = await insertDraftJournalEntry({ ...s, status: 'posted', voucherNumber: 1 })
  await getPool().query(
    'update fiscal_periods set is_closed=true,closed_at=now(),ledger_locked=true,closing_entry_id=$1 where id=$2',
    [closingId, s.fiscalPeriodId],
  )
  const { rows } = await withUserContext(s.userId, (c) =>
    c.query(
      "select request_fiscal_period_reopen($1,$2,$3,'Rätta avstämningsdifferens',array['bank'], $4, false, 'Test AB') result",
      [s.companyId, s.fiscalPeriodId, s.userId, filed],
    ),
  )
  expect(rows[0].result).toMatchObject({
    status: filed ? 'blocked' : 'requested',
    requested_changes: ['bank'],
  })
})

it.each([false, true])('confirms the reopen receipt and ledger state, counter collision=%s', async (collision) => {
  const s = await seedCompany()
  const db = getPool()
  // The directly inserted fixture deliberately leaves the counter behind.
  // Normal posting consumes the first voucher number before the reversal.
  const closingId = collision
    ? await insertDraftJournalEntry({ ...s, status: 'posted', voucherNumber: 1 })
    : (await db.query(
        "select public.__ye_post_entry($1,$2,$3,'2026-12-31','Prov','year_end','A',$4) id",
        [s.companyId, s.userId, s.fiscalPeriodId, JSON.stringify([
          { account_number: '3001', debit_amount: 1000, credit_amount: 0 },
          { account_number: '2099', debit_amount: 0, credit_amount: 1000 },
        ])],
      )).rows[0].id
  await db.query(
    'update fiscal_periods set is_closed=true,closed_at=now(),ledger_locked=true,closing_entry_id=$1 where id=$2',
    [closingId, s.fiscalPeriodId],
  )
  await withUserContext(s.userId, async c => {
    const request = await c.query(
      "select request_fiscal_period_reopen($1,$2,$3,'Rätta avstämningsdifferens',array['bank'],false,false,'Test AB') result",
      [s.companyId, s.fiscalPeriodId, s.userId],
    )
    const { id, status } = request.rows[0].result
    expect(status).toBe('requested')
    expect(id).toBeTruthy()
    const approval = await c.query(
      "select approve_fiscal_period_reopen($1,$2,'Avstämningen behöver uppdateras') result",
      [id, s.userId],
    )
    const result = approval.rows[0].result
    if (collision) {
      expect(result).toMatchObject({ request_id: id, status: 'failed', error_code: '23505' })
      const failed = await c.query(
        `select r.status, p.is_closed, p.ledger_locked, p.closing_entry_id, r.closing_reversal_entry_id
         from fiscal_period_reopen_requests r join fiscal_periods p on p.id=r.fiscal_period_id
         where r.company_id=$1 and p.id=$2 and r.id=$3`,
        [s.companyId, s.fiscalPeriodId, id],
      )
      expect(failed.rows).toEqual([{ status: 'failed', is_closed: true, ledger_locked: true,
        closing_entry_id: closingId, closing_reversal_entry_id: null }])
      return
    }
    expect(result, result.error_message).toMatchObject({ request_id: id, status: 'reopened' })
    const saved = await c.query(
      `select r.status, p.is_closed, p.ledger_locked, e.status as reversal_status
        from fiscal_period_reopen_requests r join fiscal_periods p on p.id=r.fiscal_period_id
        join journal_entries e on e.id=r.closing_reversal_entry_id and e.company_id=r.company_id
        where r.company_id=$1 and p.id=$2 and r.id=$3 and e.id=$4`,
      [s.companyId, s.fiscalPeriodId, id, result.closing_reversal_entry_id],
    )
    expect(saved.rows).toEqual([{ status: 'reopened', is_closed: false, ledger_locked: false, reversal_status: 'posted' }])
  })
})
