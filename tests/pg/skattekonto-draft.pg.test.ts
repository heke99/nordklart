import { expect, it } from 'vitest'
import { getPool } from './setup'
import { seedCompany } from './fixtures'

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
