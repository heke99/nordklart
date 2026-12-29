import { it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { CreateJournalEntryInput, SupplierInvoiceItem } from '@/types'
import { makeSupplierInvoice } from '@/tests/helpers'
import {
  createSupplierCreditNoteEntry,
  createSupplierInvoiceRegistrationEntry,
} from '@/lib/bookkeeping/supplier-invoice-entries'
import { planReversalJournal } from '@/lib/bookkeeping/storno-plan'
import {
  postDueInstallments,
  dissolveScheduleNow,
  createAccrualSchedule,
  reverseAccrualsAfterCredit,
} from '@/lib/bookkeeping/accruals/service'
import { findFiscalPeriod, reverseEntry } from '@/lib/bookkeeping/engine'
import { seedSettlementCompany, insertSupplierInvoice } from './settlement-fixtures'
import { insertChartAccounts } from './fixtures'
import { getPool, withServiceRole } from './setup'

// Use the actual line builders and PostgreSQL posting functions. Use a
// local PG adapter in place of HTTP to interleave two workers precisely.
vi.mock('@/lib/bookkeeping/engine', () => ({
  findFiscalPeriod: vi.fn(),
  createJournalEntry: async (_db: unknown, company: string, user: string, plan: CreateJournalEntryInput) =>
    withServiceRole(async (client) => {
      const { rows } = await client.query(
        `SELECT (public.create_planned_draft_entry($1,$2,$3,ARRAY[$4::text],$5,$6,'TEST')).id`,
        [company, user, plan, plan.source_type, plan.entry_date, plan.source_id],
      )
      await client.query("SELECT public.commit_journal_entry($1,$2,'user_accept',null,'user',null)", [
        company,
        rows[0].id,
      ])
      return rows[0]
    }),
  reverseEntry: async (_db: unknown, company: string, user: string, id: string, date = '2026-08-01') =>
    withServiceRole(async (c) => {
      const {
        rows: [row],
      } = await c.query(
        'select to_jsonb(e) as entry, (select jsonb_agg(to_jsonb(l)) from journal_entry_lines l where l.journal_entry_id=e.id) as lines from journal_entries e where e.id=$1 and e.company_id=$2',
        [id, company],
      )
      const plan = planReversalJournal(row.entry, row.lines, date)
      await c.query('select public.reverse_journal_entry_v2($1,$2,$3,$4::jsonb,$5::date)', [
        company,
        user,
        id,
        plan,
        date,
      ])
    }),
}))

// Only the subset of PostgREST operations used by this flow. All writes,
// including the compare-and-set, run against migrated tables and triggers.
function localDb() {
  const hooks: { beforeClaim?: () => Promise<void>; claimError?: string } = {}
  const ident = (name: string) => {
    if (!/^[a-z_]+$/.test(name)) throw new Error(name)
    return name
  }
  const db = {
    from(name: string) {
      const table = ident(name)
      const args: unknown[] = []
      const param = (v: unknown) => '$' + args.push(v)
      const where: string[] = []
      let order = '',
        projection = 'to_jsonb(t)',
        one = false,
        write = '',
        claim = false
      const q = {
        eq(k: string, v: unknown) {
          where.push(ident(k) + '=' + param(v))
          return q
        },
        neq(k: string, v: unknown) {
          where.push(ident(k) + '<>' + param(v))
          return q
        },
        lte(k: string, v: unknown) {
          where.push(ident(k) + '<=' + param(v))
          return q
        },
        in(k: string, v: string[]) {
          where.push(ident(k) + '=ANY(' + param(v) + '::uuid[])')
          return q
        },
        order(k: string) {
          order = ' ORDER BY ' + ident(k)
          return q
        },
        single() {
          one = true
          return q
        },
        maybeSingle() {
          one = true
          return q
        },
        select(fields: string) {
          if (fields.includes('schedule:'))
            projection +=
              " || jsonb_build_object('schedule',(select to_jsonb(s) from accrual_schedules s where s.id=t.schedule_id))"
          if (fields.includes('lines:'))
            projection +=
              " || jsonb_build_object('lines',(select jsonb_agg(jsonb_build_object('account_number',l.account_number,'debit_amount',l.debit_amount,'credit_amount',l.credit_amount)) from journal_entry_lines l where l.journal_entry_id=t.id))"
          return q
        },
        insert(input: Record<string, unknown> | Record<string, unknown>[]) {
          const rows = Array.isArray(input) ? input : [input]
          const keys = Object.keys(rows[0]).map(ident)
          write =
            'insert into ' +
            table +
            ' as t (' +
            keys.join() +
            ') values ' +
            rows.map((row) => '(' + keys.map((k) => param(row[k])).join() + ')').join()
          return q
        },
        update(input: Record<string, unknown>) {
          claim = input.status === 'posted'
          write =
            'update ' +
            table +
            ' as t set ' +
            Object.entries(input)
              .map(([k, v]) => ident(k) + '=' + param(v))
              .join()
          return q
        },
        then(resolve: (value: unknown) => void, reject: (err: unknown) => void) {
          async function run() {
            if (claim && hooks.beforeClaim) {
              const wait = hooks.beforeClaim
              delete hooks.beforeClaim
              await wait()
            }
            const sql =
              (write || 'select ' + projection + ' as item from ' + table + ' t') +
              (where.length ? ' where ' + where.join(' AND ') : '') +
              order +
              (write ? ' returning to_jsonb(t) as item' : '')
            try {
              const { rows } = await getPool().query(sql, args)
              return { data: one ? rows[0]?.item : rows.map((r) => r.item), count: rows.length, error: null }
            } catch (error) {
              if (!claim) throw error
              hooks.claimError = (error as Error).message
              return { error }
            }
          }
          return run().then(resolve, reject)
        },
      }
      return q
    },
  }
  return { db: db as unknown as SupabaseClient, hooks }
}

async function setup(creditDate = '2026-08-01') {
  const s = await seedSettlementCompany()
  await insertChartAccounts({ ...s, accountNumbers: ['1790', '6110'] })
  const id = await insertSupplierInvoice({ ...s, total: 500.01, status: 'registered' })
  const invoice = makeSupplierInvoice({
    id,
    invoice_date: '2026-03-01',
    total: 500.01,
    subtotal: 400.01,
    vat_amount: 100,
  })
  const {
    rows: [{ item }],
  } = await getPool().query<{ item: SupplierInvoiceItem }>(
    `INSERT INTO supplier_invoice_items(supplier_invoice_id, description, unit_price, quantity, line_total,
       account_number, vat_rate, vat_amount, accrual_period_start, accrual_period_end, accrual_balance_account)
     VALUES ($1,'Avtal',400.01,1,400.01,'6110',0.25,100,'2026-04-01','2026-07-31','1790') RETURNING to_jsonb(supplier_invoice_items) AS item`,
    [id],
  )
  const { db, hooks } = localDb()
  vi.mocked(findFiscalPeriod).mockResolvedValue(s.fiscalPeriodId)
  const je = await createSupplierInvoiceRegistrationEntry(
    db,
    s.companyId,
    s.userId,
    invoice,
    [item],
    'swedish_business',
  )
  await getPool().query('update supplier_invoices set registration_journal_entry_id=$1 where id=$2', [je!.id, id])
  const annul = () => withServiceRole((client) => client.query(
    'select public.cancel_registered_supplier_invoice($1,$2,$3,$4)',
    [s.companyId, s.userId, id, je!.id],
  ))
  const reverse = (entryId: string) => reverseEntry(db, s.companyId, s.userId, entryId, '2026-05-15')
  const schedule = await createAccrualSchedule(
    db,
    s.companyId,
    s.userId,
    {
      direction: 'expense',
      supplierInvoiceId: id,
      supplierInvoiceItemId: item.id,
      balanceAccount: '1790',
      targetAccount: '6110',
      totalAmountSek: 400.01,
      periodStart: '2026-04-01',
      periodEnd: '2026-07-31',
      description: 'Avtal',
    },
    { postingFloorDate: invoice.invoice_date, originJournalEntryId: je!.id, postCatchUp: false },
  )
  const monthly = (today: string) => postDueInstallments(db, s.companyId, { today })
  const final = () => dissolveScheduleNow(db, s.companyId, s.userId, schedule.id, { today: '2026-05-15' })
  const balances = async () => {
    const { rows } = await getPool().query(
      `select account_number,sum(debit_amount-credit_amount)::float as amount from journal_entries e join journal_entry_lines l on l.journal_entry_id=e.id where e.company_id=$1 and e.status in ('posted','reversed') group by account_number`,
      [s.companyId],
    )
    return Object.fromEntries(rows.map((row) => [row.account_number, row.amount]))
  }
  const cancel = () =>
    reverseAccrualsAfterCredit(db, s.companyId, s.userId, { supplierInvoiceId: id }, creditDate)
  const credit = async () => {
    const {
      rows: [note],
    } = await getPool().query(
      `insert into supplier_invoices(user_id,company_id,supplier_id,arrival_number,supplier_invoice_number,invoice_date,due_date,status,currency,total,paid_amount,remaining_amount,is_credit_note,credited_invoice_id)
 select user_id,company_id,supplier_id,arrival_number+1,'K-'||supplier_invoice_number,$2,$2,'registered',currency,total,0,total,true,id from supplier_invoices where id=$1 returning id`,
      [id, creditDate],
    )
    expect(
      await createSupplierCreditNoteEntry(
        db,
        s.companyId,
        s.userId,
        {
          ...invoice,
          id: note.id,
          is_credit_note: true,
          credited_invoice_id: id,
          invoice_date: creditDate,
        },
        [],
        'swedish_business',
      ),
    ).toBeTruthy()
    expect(await cancel()).toEqual([])
  }
  const verify = async (count: number) => {
    expect(await monthly('2026-09-01')).toMatchObject({ posted: 0, failed: 0 })
    const { rows } = await getPool().query(
      `select status from journal_entries where company_id=$1 and source_type='accrual'`,
      [s.companyId],
    )
    expect(rows.map((r) => r.status)).toEqual(Array(count).fill('reversed'))
    expect(await balances()).toEqual({ '1790': 0, '2440': 0, '2641': 0, ...(count ? { '6110': 0 } : {}) })
    expect(
      (await getPool().query('select status from accrual_schedules where id=$1', [schedule.id])).rows,
    ).toEqual([{ status: 'cancelled' }])
    expect(await cancel()).toEqual([])
  }
  return { hooks, monthly, final, balances, credit, verify, annul, reverse }
}

it.each([
  ['2026-03-31', 0, 400.01],
  ['2026-05-01', 2, 200],
  ['2026-07-31', 4, 0],
] as const)(
  'F106 full credit following releases through %s',
  async (today, n, remaining) => {
    const f = await setup(today)
    expect(await f.monthly(today)).toMatchObject({ posted: n, failed: 0 })
    expect(await f.balances()).toMatchObject({ '1790': remaining, '2641': 100, '2440': -500.01 })
    await f.credit()
    await f.verify(n)
  },
  60000,
)

it('F106 rolls back a partial claim when the monthly worker wins the first month', async () => {
  const f = await setup()
  f.hooks.beforeClaim = async () => {
    expect(await f.monthly('2026-04-01')).toMatchObject({ posted: 1, failed: 0 })
  }
  await expect(f.final()).rejects.toThrow(/ändrades samtidigt/)
  expect(f.hooks.claimError).toContain('ACCRUAL_CLAIM_TOTAL_MISMATCH')
  expect(await f.balances()).toMatchObject({ '1790': 300, '6110': 100.01 })
  expect(await f.final()).toMatchObject({ amount: 300 })
  await f.credit()
  await f.verify(3)
}, 60000)

it('F106 reverses the unclaimed release when credit wins before monthly claim', async () => {
  const f = await setup()
  f.hooks.beforeClaim = f.credit
  expect(await f.monthly('2026-04-01')).toMatchObject({ posted: 0, skipped: 1, failed: 0 })
  await f.verify(1)
}, 60000)

it('cancels a registration with pending months and reverses the two booked months', async () => {
  const f = await setup()
  expect(await f.monthly('2026-05-01')).toMatchObject({ posted: 2, failed: 0 })
  await f.annul()
  await f.verify(2)
}, 60000)

it.each([false,true])('cancels a single combined voucher once, already reversed = %s', async (alreadyReversed) => {
  const f = await setup()
  const combined = await f.final()
  if (alreadyReversed) await f.reverse(combined.journalEntryId)
  await f.annul()
  await f.verify(1)
}, 60000)
