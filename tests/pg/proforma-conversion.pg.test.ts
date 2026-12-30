import { it, expect } from 'vitest'
import { getPool } from './setup'
import { seedCompany } from './fixtures'

it('converts only once, keeping the goods, due interval, posting and VAT amounts', async () => {
  const { companyId, userId } = await seedCompany()
  const db = getPool()
  const { rows: [source] } = await db.query(
    `insert into public.invoices(user_id,company_id,document_type,invoice_date,due_date,delivery_date,
      currency,subtotal,vat_amount,total,vat_treatment,vat_rate,status,sale_type,ore_rounding)
     values ($1,$2,'proforma','2026-02-01','2026-02-01','2026-01-31','EUR',100,12,112,'standard_12',12,'draft','goods',false)
     returning id`, [userId, companyId])
  await db.query(`insert into public.invoice_items(invoice_id,sort_order,description,quantity,unit,unit_price,line_total,vat_rate,vat_amount,revenue_account)
    values ($1,0,'A',1,'st',100,100,12,12,'3001')`, [source.id])
  const convert = () => db.query(`select public.convert_proforma_invoice(company_id,id,updated_at,'2026-02-10',11,'2026-02-10')
    from public.invoices where id=$1`, [source.id])
  const results = await Promise.allSettled([convert(), convert()])
  if (results[0].status === 'rejected' && results[1].status === 'rejected') throw results[0].reason
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  const { rows } = await db.query(
    `select i.invoice_number,i.sale_type,i.delivery_date::text,i.due_date::text,i.ore_rounding,
      i.remaining_amount::int, i.total_sek::int, l.vat_rate::int,l.vat_amount::int,l.revenue_account
     from public.invoices i join public.invoice_items l on i.id=l.invoice_id where converted_from_id=$1`, [source.id])
  expect(rows).toEqual([{ invoice_number: expect.any(String), sale_type: 'goods', delivery_date: '2026-01-31',
    due_date: '2026-02-10', ore_rounding: false, remaining_amount: 112, total_sek: 1232, vat_rate: 12, vat_amount: 12, revenue_account: '3001' }])
})

it('rolls back both invoice rows and the cancellation when numbering fails', async () => {
  const { companyId, userId } = await seedCompany()
  const db = getPool()
  const { rows: [source] } = await db.query(
    `insert into public.invoices(user_id,company_id,document_type,invoice_date,due_date,currency,
      subtotal,vat_amount,total,vat_treatment,vat_rate,status)
     values ($1,$2,'proforma','2026-02-01','2026-03-03','SEK',100,25,125,'standard_25',25,'draft')
     returning id`, [userId, companyId])
  await db.query(`insert into public.invoice_items(invoice_id,sort_order,description,quantity,unit,unit_price,line_total,vat_rate,vat_amount)
    values ($1,0,'A',1,'st',100,100,25,25)`, [source.id])
  await db.query('delete from public.company_settings where company_id=$1', [companyId])
  await expect(db.query(`select public.convert_proforma_invoice(company_id,id,updated_at,'2026-02-10',null,null)
    from public.invoices where id=$1`, [source.id])).rejects.toThrow(/settings not found/)
  expect((await db.query('select id,status from public.invoices where company_id=$1', [companyId])).rows)
    .toEqual([{id: source.id, status: 'draft'}])
})
