import { describe, it, expect, vi } from 'vitest'
import type { PendingOperation } from '@/types'
import { validateVatNumber } from '@/lib/vat/vies-client'
import { eventBus } from '@/lib/events'
import { commitPendingOperation } from '../commit'
import { AccountsNotInChartError } from '@/lib/bookkeeping/errors'
import { createSupplierCreditNoteEntry } from '@/lib/bookkeeping/supplier-invoice-entries'
import { createQueuedMockSupabase } from '@/tests/helpers'
import { extensionRegistry } from '@/lib/extensions/registry'

// In-memory DB with conditional writes and failures both before and after a write.
// No bank, mail or government services are accessed.
vi.mock('@/lib/bookkeeping/supplier-invoice-entries', () => ({ createSupplierCreditNoteEntry: vi.fn() }))
vi.mock('@/lib/vat/vies-client', () => ({ validateVatNumber: vi.fn() }))
vi.mock('@/lib/events', () => ({ eventBus: { emit: vi.fn() } }))
vi.mock('@/lib/extensions/registry', () => ({ extensionRegistry: { get: vi.fn() } }))

type Row = Record<string, unknown>
type Query = { table: string; filters: Row; insert?: Row; update?: Row }
type Reply = { data?: Row | null; error?: { code: string; message: string }; count?: number }
const outage = { error: { code: '08006', message: 'connection interrupted' } }

function makeOperation(type: PendingOperation['operation_type'], params: Row): PendingOperation {
  return {
    id: 'op',
    company_id: 'company',
    operation_type: type,
    params,
    status: 'pending',
    result_data: null,
    user_id: 'user',
    title: 'Test',
    preview_data: {},
    actor_type: 'user',
    actor_id: null,
    actor_label: null,
    risk_level: 'high',
    agent_metadata: null,
    rejection_category: null,
    rejection_reason: null,
    created_at: '2026-04-10T00:00:00.000Z',
    updated_at: '2026-04-10T00:00:00.000Z',
    resolved_at: null,
  }
}

function scenario(type: PendingOperation['operation_type'], params: Row = {}) {
  const operation = makeOperation(type, params)
  const row: Row = { ...operation }
  const created: Row[] = []
  const attempts: Query[] = []
  const db = (q: Query): Reply => {
    if (q.table === 'pending_operations') {
      if (q.filters.company_id !== 'company' || q.filters.id !== 'op') throw Error('missing scope')
      if (!q.update) return { data: row }
      if (q.filters.status !== row.status) return { data: null, count: 0 }
      if (
        row.status === 'committing' &&
        q.filters['result_data->>claim_id'] !== (row.result_data as Row).claim_id
      )
        return { count: 0 }
      Object.assign(row, q.update)
      return { data: { id: row.id }, count: 1 }
    }
    if (q.insert) {
      if (
        q.insert.source_pending_operation_id &&
        created.some((v) => v.source_pending_operation_id === q.insert?.source_pending_operation_id)
      )
        return { error: { code: '23505', message: 'duplicate' } }
      const record = { ...q.insert, id: 'created' }
      created.push(record)
      return { data: record }
    }
    return {
      data:
        created.find(
          (v) =>
            v.company_id === q.filters.company_id &&
            v.source_pending_operation_id === q.filters.source_pending_operation_id,
        ) ?? null,
    }
  }
  let respond = db
  const supabase = {
    from(table: string) {
      const q: Query = { table, filters: {} }
      attempts.push(q)
      const chain = {
        eq(k: string, v: unknown) {
          q.filters[k] = v
          return chain
        },
        update(v: Row) {
          q.update = v
          return chain
        },
        insert(v: Row) {
          q.insert = v
          return chain
        },
        select() {
          return chain
        },
        maybeSingle() {
          return chain
        },
        single() {
          return chain
        },
        then(resolve: (r: Reply) => void) {
          resolve(respond(q))
        },
      }
      return chain
    },
  }
  return {
    row,
    created,
    attempts,
    db,
    intercept: (fn: typeof db) => {
      respond = fn
    },
    run: () => commitPendingOperation(supabase as never, 'user', 'company', operation),
  }
}

describe('commit failures and retries', () => {
  it.each([true, false])('applies VIES only to the same VAT number (unchanged: %s)', async (unchanged) => {
    const vat = 'DK10000000'
    const f = scenario('create_customer', { name: 'Lab', customer_type: 'eu_business', payment_terms: 0, vat_number: vat })
    vi.mocked(validateVatNumber).mockResolvedValueOnce({ valid: true, vat_number: vat })
    f.intercept(q => {
      if (q.table !== 'customers' || !q.update) return f.db(q)
      if (!unchanged) f.created[0].vat_number = 'DK20000000'
      if (q.filters.vat_number !== f.created[0].vat_number) return { data: null }
      return { data: { ...q.update, vat_number_validated: true } }
    })
    expect((await f.run()).status).toBe('committed')
    expect(f.created[0].default_payment_terms).toBe(0)
    const update = f.attempts.find(q => q.table === 'customers' && q.update)
    expect(update?.filters).toEqual({ company_id: 'company', id: 'created', vat_number: vat })
    expect(update?.update).toEqual({ vat_number_validated_at: expect.any(String) })
    expect(Boolean(f.created[0].vat_number_validated)).toBe(unchanged)
    expect(eventBus.emit).toHaveBeenLastCalledWith(expect.objectContaining({
      type: 'customer.created', payload: expect.objectContaining({ customer: f.created[0] }),
    }))
  })

  it.each(['create_customer', 'create_supplier'] as const)(
    'reconciles %s after the insert response is lost',
    async (type) => {
      const f = scenario(type, { name: 'Lab' })
      f.intercept((q) => {
        const response = f.db(q)
        if (q.insert && response.data) throw Error('response lost')
        return response
      })
      expect((await f.run()).status).toBe('failed')
      expect(f.row).toMatchObject({ status: 'pending', resolved_at: null })
      expect(await f.run()).toMatchObject({
        status: 'committed',
        data: { [type === 'create_customer' ? 'customer_id' : 'supplier_id']: 'created' },
      })
      expect(f.created).toHaveLength(1)
      expect(f.created[0]).toMatchObject({ company_id: 'company', source_pending_operation_id: 'op' })
    },
  )

  it('releases only its own claim if the initial update reached the database but its response was lost', async () => {
    const f = scenario('create_customer', { name: 'Lab' })
    f.intercept((q) => {
      const response = f.db(q)
      if (q.update?.status === 'committing') throw Error('lost')
      return response
    })
    expect((await f.run()).status).toBe('failed')
    expect(f.created).toHaveLength(0)
    expect(f.row.status).toBe('pending')
    f.intercept(f.db)
    expect((await f.run()).status).toBe('committed')
  })

  it('cannot release a concurrent claim after an inconclusive claim attempt', async () => {
    const f = scenario('create_customer', { name: 'Lab' })
    f.intercept((q) => {
      if (q.update?.status === 'committing') {
        Object.assign(f.row, { status: 'committing', result_data: { claim_id: 'other' } })
        return outage
      }
      return f.db(q)
    })
    expect((await f.run()).status).toBe('failed')
    expect(f.row).toMatchObject({ status: 'committing', result_data: { claim_id: 'other' } })
    expect(f.created).toHaveLength(0)
  })

  it.each(['returned', 'thrown'])(
    'distinguishes a %s lookup failure from a deleted invoice',
    async (variant) => {
      const f = scenario('approve_supplier_invoice', { supplier_invoice_id: 'invoice' })
      f.intercept((q) => {
        if (q.table === 'supplier_invoices') {
          if (variant === 'thrown') throw Error('lost')
          return outage
        }
        return f.db(q)
      })
      expect(await f.run()).toMatchObject({ status: 'failed', http_status: 500 })
      expect(f.row).toMatchObject({ status: 'pending', resolved_at: null })
      f.intercept(f.db)
      expect(await f.run()).toMatchObject({ status: 'rejected', http_status: 404, auto_rejected: true })
      expect(f.row.status).toBe('rejected')
    },
  )

  it.each(['before', 'after'])(
    'retries only the final status when interrupted %s the write',
    async (timing) => {
      const f = scenario('create_customer', { name: 'Lab' })
      let first = true
      f.intercept((q) => {
        if (first && q.update?.status === 'committed') {
          first = false
          if (timing === 'after') f.db(q)
          throw Error('lost')
        }
        return f.db(q)
      })
      expect((await f.run()).status).toBe('committed')
      expect(f.row.status).toBe('committed')
      expect(f.attempts.filter((q) => q.insert)).toHaveLength(1)
    },
  )

  it('does not confirm zero updated rows or replay a non-idempotent write', async () => {
    const f = scenario('create_transaction', { date: '2026-04-10', description: 'Lab', amount: 42 })
    f.intercept((q) => (q.update?.status === 'committed' ? { count: 0 } : f.db(q)))
    expect(await f.run()).toMatchObject({ status: 'failed', http_status: 500 })
    expect(f.row.status).toBe('committing')
    expect((await f.run()).http_status).toBe(409)
    expect(f.created).toHaveLength(1)
  })

  it('requires reconciliation if a transaction insert succeeded with lost response', async () => {
    const f = scenario('create_transaction', { date: '2026-04-10', description: 'Lab', amount: 42 })
    f.intercept((q) => {
      const response = f.db(q)
      if (q.insert) return outage
      return response
    })
    expect((await f.run()).status).toBe('failed')
    expect(f.row.status).toBe('failed')
    expect((await f.run()).http_status).toBe(409)
    expect(f.created).toHaveLength(1)
  })

  it('does not resubmit an AGI that the service already accepted for processing', async () => {
    const submit = vi.fn().mockResolvedValue({
      ok: false,
      code: 'SKATTEVERKET_PROCESSING',
      http_status: 202,
      recoverable: true,
      error: 'processing',
    })
    vi.mocked(extensionRegistry.get).mockReturnValueOnce({
      services: { commitSubmitAgi: submit, commitSubmitVatDeclaration: vi.fn() },
    } as never)
    const f = scenario('submit_agi', { salary_run_id: 'run' })
    expect(await f.run()).toMatchObject({ status: 'failed', http_status: 503 })
    expect(f.row.status).toBe('failed')
    expect((await f.run()).http_status).toBe(409)
    expect(submit).toHaveBeenCalledTimes(1)
  })
})

it.each([0, 1])('only releases a credit when rollback is confirmed, %i rows deleted', async (count) => {
  const { supabase, enqueueMany } = createQueuedMockSupabase()
  enqueueMany([
    { data: { id: 'op' } },
    { data: { id: 'source', items: [], status: 'registered' } },
    { data: 1 },
    { data: { id: 'credit' } },
    {},
    { data: { accounting_method: 'accrual' } },
    { count },
    { data: { id: 'op' }, count: 1 },
  ])
  vi.mocked(createSupplierCreditNoteEntry).mockRejectedValueOnce(new AccountsNotInChartError(['2440']))
  const op = makeOperation('credit_supplier_invoice', { supplier_invoice_id: 'source' })
  const result = await commitPendingOperation(supabase as never, 'user', 'company', op)
  expect(result.status).toBe('failed')
  expect(result.http_status).toBe(count === 1 ? 400 : 500)
  expect(result.code).toBe(count === 1 ? 'ACCOUNTS_NOT_IN_CHART' : undefined)
})
