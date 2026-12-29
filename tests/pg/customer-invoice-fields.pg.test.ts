import { expect, it } from 'vitest'
import { getPool } from './setup'
import { insertAuthUser, insertCompany } from './fixtures'

it('retains customer terms, clears stale VAT validation and stores each invoice rounding choice', async () => {
  const db = getPool()
  const user = await insertAuthUser()
  const company = await insertCompany({ createdBy: user })
  const {
    rows: [customer],
  } = await db.query(
    `insert into customers (user_id,company_id,name,address_line2,vat_number,vat_number_validated_at)
     values ($1,$2,'Test','Plan 2','DK10000000',now()) returning *`,
    [user, company],
  )
  expect(customer).toMatchObject({
    default_payment_terms: 30,
    address_line2: 'Plan 2',
    vat_number_validated: true,
  })
  const changed = await db.query(
    `update customers set vat_number='DK20000000',default_payment_terms=0
     where company_id=$1 and id=$2 returning *`,
    [company, customer.id],
  )
  expect(changed.rows[0]).toMatchObject({
    default_payment_terms: 0,
    vat_number_validated: false,
    vat_number_validated_at: null,
  })
  for (const rounding of [true, false, null]) {
    const draft = await db.query(
      `insert into invoices (user_id,company_id,customer_id,invoice_date,due_date,subtotal,vat_amount,total,ore_rounding)
       values ($1,$2,$3,'2026-08-01','2026-08-31',100,25,125,$4) returning ore_rounding,total`,
      [user, company, customer.id, rounding],
    )
    expect(draft.rows[0].ore_rounding).toBe(rounding)
    expect(Number(draft.rows[0].total)).toBe(125)
  }
})
