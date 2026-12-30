import { expect, it, vi } from 'vitest'
import { localDb } from './local-invoice-db'
import { getPool, withUserContext } from './setup'
import { seedSettlementCompany } from './settlement-fixtures'
import { buildInvoiceWriteData } from '@/lib/invoices/build-invoice-write'
import { GET } from '@/app/api/invoices/recurring/cron/route'

let current: ReturnType<typeof localDb>['db']
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => current }))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/events', () => ({ eventBus: { emit: vi.fn() } }))

it('F134 and F64: run once, rerun, edit under RLS, retain complete draft on invalid line', async () => {
  const { companyId, userId } = await seedSettlementCompany()
  current = localDb(companyId).db
  const pg = getPool()
  await pg.query('update company_settings set vat_registered=true where company_id=$1', [companyId])
  const {
    rows: [{ customer }],
  } = await pg.query(
    "insert into customers(user_id,company_id,name,customer_type) values ($1,$2,'Provet AB','swedish_business') returning to_jsonb(customers) as customer",
    [userId, companyId],
  )
  const {
    rows: [{ id }],
  } = await pg.query(
    "insert into recurring_invoice_schedules(user_id,company_id,customer_id,name,day_of_month,next_run_date,max_occurrences,auto_send) values($1,$2,$3,'Prov',15,'2026-03-15',1,false) returning id",
    [userId, companyId, customer.id],
  )
  await pg.query(
    "insert into recurring_invoice_schedule_items(schedule_id,sort_order,description,quantity,unit,unit_price,vat_rate) values($1,0,'Original',1,'st',100,25)",
    [id],
  )
  vi.stubEnv('CRON_SECRET', 'local-cron')
  try {
    for (const spawned of [1, 0, 0]) {
      const res = await GET(
        new Request('http://localhost/api/invoices/recurring/cron', {
          headers: { authorization: 'Bearer local-cron' },
        }),
      )
      expect(await res.json()).toMatchObject({ spawned, failed: 0 })
      // Simulate losing the schedule update after persisting the successful run.
      if (spawned)
        await pg.query(
          "update recurring_invoice_schedules set generated_count=0,status='active',ended_at=null,last_invoice_id=null,last_run_at=null,next_run_date='2026-03-15' where id=$1",
          [id],
        )
    }
  } finally {
    vi.unstubAllEnvs()
  }
  const { rows } = await pg.query(
    'select s.generated_count,s.status,r.status as run_status,i.id,i.total::float as total,i.status as invoice_status from recurring_invoice_schedules s join recurring_invoice_runs r on r.schedule_id=s.id join invoices i on i.id=s.last_invoice_id and i.id=r.invoice_id where s.id=$1',
    [id],
  )
  expect(rows).toEqual([
    {
      generated_count: 1,
      status: 'ended',
      run_status: 'succeeded',
      id: expect.any(String),
      total: 125,
      invoice_status: 'draft',
    },
  ])
  const invoiceId = rows[0].id
  const build = (revenue_account: string) =>
    buildInvoiceWriteData({
      supabase: current,
      companyId,
      customer,
      documentType: 'invoice',
      input: {
        customer_id: customer.id,
        invoice_date: '2026-03-15',
        due_date: '2026-04-14',
        currency: 'SEK',
        ore_rounding: false,
        items: [
          { description: 'Ändrad', unit: 'st', quantity: 3, unit_price: 84, vat_rate: 25, revenue_account },
        ],
      },
    })
  expect(await build('3999')).toMatchObject({ ok: false, code: 'INVOICE_CREATE_REVENUE_ACCOUNT_INVALID' })
  const built = await build('3001')
  if (!built.ok) throw new Error(JSON.stringify(built))
  await withUserContext(userId, async (c) => {
    const update = async (items: unknown) =>
      c.query('select public.replace_invoice_draft($1,$2,$3,$4) as ok', [
        companyId,
        invoiceId,
        built.invoiceFields,
        JSON.stringify(items),
      ])
    const read = async () =>
      (
        await c.query(
          'select i.total::float as total,i.ore_rounding,l.description,l.revenue_account from invoices i join invoice_items l on l.invoice_id=i.id where i.id=$1',
          [invoiceId],
        )
      ).rows
    await c.query('savepoint broken_line')
    await expect(update([{ ...built.items[0], description: null }])).rejects.toMatchObject({ code: '23502' })
    await c.query('rollback to savepoint broken_line')
    expect(await read()).toEqual([
      { description: 'Original', total: 125, ore_rounding: null, revenue_account: null },
    ])
    expect((await update(built.items)).rows[0].ok).toBe(true)
    expect(await read()).toEqual([
      { description: 'Ändrad', total: 315, ore_rounding: false, revenue_account: '3001' },
    ])
  })
}, 60000)
