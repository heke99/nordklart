import type { SupabaseClient } from '@supabase/supabase-js'
import { getPool, withServiceRole } from './setup'

// Only the subset of PostgREST operations used by this flow. All writes,
// including the compare-and-set, run against migrated tables and triggers.
export function localDb(companyId?: string) {
  const hooks: { beforeClaim?: () => Promise<void>; claimError?: string } = {}
  const ident = (name: string) => {
    if (!/^[a-z_][a-z_0-9]*$/.test(name)) throw new Error(name)
    return name
  }
  const db = {
    async rpc(name: string, input: { p_company_id: string; p_invoice_id: string; p_document_type: string }) {
      if (name !== 'generate_invoice_number') throw new Error(name)
      const { rows } = await withServiceRole((client) =>
        client.query('select public.generate_invoice_number($1,$2,$3) as number', [
          input.p_company_id,
          input.p_invoice_id,
          input.p_document_type,
        ]),
      )
      return { data: rows[0].number }
    },
    from(name: string) {
      const table = ident(name)
      const args: unknown[] = []
      const param = (v: unknown) => '$' + args.push(v)
      const where: string[] = []
      if (companyId && table === 'recurring_invoice_schedules') where.push('company_id=' + param(companyId))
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
          where.push(ident(k) + '=ANY(' + param(v) + ')')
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
        select(fields = '') {
          if (fields.includes('items:recurring_invoice_schedule_items'))
            projection +=
              " || jsonb_build_object('items',(select jsonb_agg(to_jsonb(i)) from recurring_invoice_schedule_items i where i.schedule_id=t.id))"
          if (fields.includes('items:invoice_items'))
            projection +=
              " || jsonb_build_object('items',(select jsonb_agg(to_jsonb(i)) from invoice_items i where i.invoice_id=t.id),'customer',(select to_jsonb(c) from customers c where c.id=t.customer_id))"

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
          const keys = Object.keys(rows[0])
            .filter((k) => rows[0][k] !== undefined)
            .map(ident)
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
              if (table === 'recurring_invoice_runs' && (error as { code?: string }).code === '23505')
                return { error }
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
