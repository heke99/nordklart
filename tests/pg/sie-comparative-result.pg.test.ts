import { expect, it } from 'vitest'
import { getClient, getPool, withUserContext } from './setup'
import { insertAuthUser, insertBalancedLines, insertDraftJournalEntry, seedCompany } from './fixtures'

it('returns a single complete result for 7,000 comparative P&L accounts', async () => {
  const s = await seedCompany()
  const db = await getClient()
  try {
    await db.query('begin')
    await db.query(`with posted as (
      insert into public.journal_entries
        (user_id,company_id,fiscal_period_id,entry_date,description,source_type,status,voucher_number,voucher_series)
      values ($1,$2,$3,'2026-03-01','Wide chart','manual','posted',1,'A') returning id
    )
    insert into public.journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
    select id,'1930',70,0 from posted
    union all select id,n::text,0,0.01 from posted cross join generate_series(3000,9999) n`,
    [s.userId, s.companyId, s.fiscalPeriodId])
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [s.userId])
    await db.query('set local role authenticated')
    const { rows } = await db.query(
      `with started as materialized (select clock_timestamp() as start_at),
            balances as materialized (
              select start_at,public.sie_comparative_result($1,$2) as result from started
            )
       select result, extract(epoch from clock_timestamp()-start_at)*1000 as ms,
         octet_length(result::text) as bytes from balances`, [s.companyId, s.fiscalPeriodId])
    if (process.env.SIE_BENCHMARK) console.log({ ms: rows[0].ms, bytes: rows[0].bytes })
    expect(rows).toHaveLength(1)
    expect(rows[0].result.row_count).toBe(7000)
    const amounts = Object.entries(rows[0].result.movements)
    expect(amounts).toHaveLength(7000)
    expect(amounts.every(([key, amount], i) => key === String(3000 + i) && Number(amount) === -0.01)).toBe(true)
  } finally {
    await db.query('rollback')
    db.release()
  }
}, 60000)

it('excludes drafts, closing and storno and refuses another company or mismatched period', async () => {
  const s = await seedCompany()
  const other = await seedCompany()
  const outsider = await insertAuthUser()
  const draft = await insertDraftJournalEntry({ ...s, entryDate: '2026-03-03' })
  await insertBalancedLines(draft, 9999)
  const post = async (type: string, value: number, reverses: string | null = null) => {
    const lines = [
      { account_number: '3001', debit_amount: Math.max(-value, 0), credit_amount: Math.max(value, 0) },
      { account_number: '1930', debit_amount: Math.max(value, 0), credit_amount: Math.max(-value, 0) },
    ]
    const { rows } = await getPool().query(
      "select public.__ye_post_entry($1,$2,$3,'2026-12-31','Prov',$4,'A',$5,$6) id",
      [s.companyId, s.userId, s.fiscalPeriodId, type, JSON.stringify(lines), reverses])
    return rows[0].id
  }
  await post('manual', 101.11)
  const closed = await post('year_end', -101.11)
  const reversal = await post('storno', 101.11, closed)
  await getPool().query("update journal_entries set status='reversed',reversed_by_id=$1 where id=$2", [reversal, closed])
  await post('year_end', -101.11)
  const run = (userId: string, periodId: string) => withUserContext(userId, c => c.query(
    'select public.sie_comparative_result($1,$2) as result', [s.companyId, periodId]))
  expect((await run(s.userId, s.fiscalPeriodId)).rows[0].result).toEqual({row_count: 1, movements: {'3001': '-101.11'}})
  await expect(run(outsider, s.fiscalPeriodId)).rejects.toMatchObject({code: 'P0002'})
  await expect(run(s.userId, other.fiscalPeriodId)).rejects.toMatchObject({code: 'P0002'})
}, 60000)
