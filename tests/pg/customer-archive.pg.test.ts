import { describe, expect, it } from 'vitest'
import { getPool } from './setup'
import { seedCompany } from './fixtures'

describe('Invoice customer history', () => {
  it('retains the first archive date, preserves draft references and permits a restored customer', async () => {
    const { userId, companyId } = await seedCompany()
    const pool = getPool()
    const { rows: [customer] } = await pool.query(
      `insert into public.customers(user_id, company_id, name, customer_type)
       values ($1,$2,'A','swedish_business') returning id`, [userId, companyId])
    const draft = () => pool.query(
      `insert into public.invoices(user_id, company_id, customer_id, invoice_date, due_date, currency,
       subtotal, vat_amount, total, vat_treatment, vat_rate, status, paid_amount, remaining_amount)
       values ($1,$2,$3,'2026-04-01','2026-05-01','SEK',100,25,125,'standard_25',25,'draft',0,125)`,
      [userId, companyId, customer.id])
    await draft()
    await expect(pool.query('delete from public.customers where id=$1', [customer.id])).rejects.toMatchObject({ code: '23503' })
    const archive = async (date: string | null) => (await pool.query(
      'update public.customers set archived_at=$2 where id=$1 returning archived_at',
      [customer.id, date])).rows[0].archived_at
    expect(await archive('2026-04-01')).toEqual(await archive('2026-05-01'))
    await expect(draft()).rejects.toMatchObject({ code: '23503' })
    expect(await archive(null)).toBeNull()
    await draft()
    expect((await pool.query('select id from public.invoices where customer_id=$1', [customer.id])).rowCount).toBe(2)
  })
})
