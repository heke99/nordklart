import { expect, it } from 'vitest'
import { getPool, withUserContext } from './setup'
import { seedCompany, insertChartAccounts, insertDraftJournalEntry } from './fixtures'

it('retains a removed skattekonto link marker until a new draft is linked', async () => {
  const { userId, companyId, fiscalPeriodId } = await seedCompany()
  const db = getPool()
  const draft = async () => (await db.query(
    `INSERT INTO public.journal_entries
      (user_id, company_id, fiscal_period_id, voucher_number, voucher_series,
       entry_date, description, source_type, status)
     VALUES ($1, $2, $3, 0, 'A', '2026-06-01', 'Utkast', 'manual', 'draft') RETURNING id`,
    [userId, companyId, fiscalPeriodId],
  )).rows[0].id
  const first = await draft()
  const id = (await db.query(
    `INSERT INTO public.skattekonto_transactions
      (company_id,dedup_key,transaktionsdatum,transaktionstext,belopp_skatteverket,status,journal_entry_id)
     VALUES ($1,'example','2026-06-01','Prov',125,'booked',$2) RETURNING id`, [companyId, first],
  )).rows[0].id
  const read = async () => (await db.query(
    `SELECT t.journal_link_removed_at, j.status
       FROM public.skattekonto_transactions t LEFT JOIN public.journal_entries j
         ON j.id=t.journal_entry_id AND j.company_id=t.company_id WHERE t.id=$1`, [id],
  )).rows[0]
  expect(await read()).toEqual({ journal_link_removed_at: null, status: 'draft' })
  await db.query("UPDATE public.journal_entries SET status='cancelled' WHERE id=$1 AND status='draft'", [first])
  expect(await read()).toEqual({ journal_link_removed_at: null, status: 'cancelled' })
  await db.query('UPDATE public.skattekonto_transactions SET journal_entry_id=NULL WHERE id=$1', [id])
  expect(await read()).toEqual({ journal_link_removed_at: expect.any(Date), status: null })
  await db.query('UPDATE public.skattekonto_transactions SET journal_entry_id=$1 WHERE id=$2', [await draft(), id])
  expect(await read()).toEqual({ journal_link_removed_at: null, status: 'draft' })
})

it('creates the linked draft in one transaction and rejects stale or closed-period requests', async () => {
  const seed = await seedCompany()
  const { companyId, userId, fiscalPeriodId } = seed
  await insertChartAccounts({ ...seed, accountNumbers: ['1630', '1930'] })
  const db = getPool()
  const { rows: [{ id }] } = await db.query(
    `INSERT INTO public.skattekonto_transactions
       (company_id, dedup_key, transaktionsdatum, transaktionstext, belopp_skatteverket, status)
     VALUES ($1,'draft-check','2026-06-01','Inbetalning',14380.55,'booked') RETURNING id`,
    [companyId],
  )
  const create = (amount: number) => withUserContext(userId, async client => {
    const { rows: [{ entry }] } = await client.query(
      `SELECT public.create_skattekonto_draft(
         $1,$2,$3,$4,'2026-06-01','Inbetalning',$5,'1930','Bank','A'
       ) AS entry`,
      [companyId, userId, id, fiscalPeriodId, amount],
    )
    const link = await client.query(
      'SELECT journal_entry_id FROM public.skattekonto_transactions WHERE company_id=$1 AND id=$2',
      [companyId, id],
    )
    expect(link.rows).toEqual([{ journal_entry_id: entry.id }])
    return entry
  })
  // withUserContext rolls back each attempt so this source can be reused.
  await expect(create(14380.50)).rejects.toThrow('SKATTEKONTO_TRANSACTION_CHANGED')
  await expect(create(14380.55)).resolves.toMatchObject({
    status: 'draft', voucher_number: 0,
    lines: [
      { account_number: '1630', debit_amount: 14380.55 },
      { account_number: '1930', credit_amount: 14380.55 },
    ],
  })
  await db.query('UPDATE public.fiscal_periods SET locked_at=now() WHERE company_id=$1 AND id=$2',
    [companyId, fiscalPeriodId])
  await expect(create(14380.55)).rejects.toThrow('PERIOD_LOCKED')
})

it('F06 allows only one tax transaction per voucher even for two independent writes', async () => {
  const seed = await seedCompany()
  const db = getPool()
  const voucher = await insertDraftJournalEntry({ ...seed, entryDate: '2026-03-01' })
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO public.skattekonto_transactions
       (company_id, dedup_key, transaktionsdatum, transaktionstext, belopp_skatteverket, status)
     SELECT $1, 'match-' || n, '2026-03-01', 'Inbetalning', 125, 'booked'
     FROM generate_series(1,2) n RETURNING id`, [seed.companyId])
  const link = (id: string) => db.query(
    'UPDATE public.skattekonto_transactions SET journal_entry_id=$1 WHERE id=$2 AND journal_entry_id IS NULL',
    [voucher, id])
  const results = await Promise.allSettled(rows.map(row => link(row.id)))
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  const rejected = results.findIndex(result => result.status === 'rejected')
  expect(results[rejected]).toMatchObject({ reason: { code: '23505' } })
  const release = await db.query(
    'UPDATE public.skattekonto_transactions SET journal_entry_id=NULL WHERE journal_entry_id=$1', [voucher])
  expect(release.rowCount).toBe(1)
  expect((await link(rows[rejected].id)).rowCount).toBe(1)
})
