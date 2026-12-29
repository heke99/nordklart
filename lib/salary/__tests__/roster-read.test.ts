import { afterEach, expect, it, vi } from 'vitest'
import { GET as detail } from '@/app/api/salary/runs/[id]/route'
import { GET as pain } from '@/app/api/salary/runs/[id]/payment/pain001/route'
import { GET as lb } from '@/app/api/salary/runs/[id]/payment/bg-lb/route'

vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/api/with-route-context', () => ({ withRouteContext: (_key: string, handler: unknown) => handler }))
vi.mock('@/lib/auth/require-write', () => ({ requireWritePermission: async () => ({ ok: true }) }))
vi.mock('@/lib/branding/service', () => ({ getBranding: async () => ({}) }))

afterEach(() => vi.useRealTimers())

async function read(handler: unknown, roster: object, status = 'approved') {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-19T12:00Z'))
  const update = vi.fn()
  const tables: Record<string, object> = {
    salary_runs: { id: 'run', status, payment_date: '2026-10-23' },
    company_settings: { bankgiro: '991-2346', iban: 'SETEST', bic: 'TEST' },
    companies: { name: 'Prov AB' },
  }
  const db = {
    from(table: string) {
      return {
        select() { return this }, order() { return this }, eq() { return this }, update,
        single: async () => ({ data: tables[table] }),
        maybeSingle: async () => ({ data: tables[table] }),
        then(resolve: (result: unknown) => void) { resolve(roster) },
      }
    },
  }
  const response = await (handler as (...args: unknown[]) => Promise<Response>)(
    new Request('http://localhost'), { supabase: db, companyId: 'company', user: { id: 'user' },
      log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() }, requestId: 'test' },
    { params: Promise.resolve({ id: 'run' }) })
  expect(update).not.toHaveBeenCalled()
  return response
}

const row = { line_items: [], line_count: [{ count: 0 }], gross_salary: 0, tax_withheld: 0, net_salary: 0 }
for (const [name, handler] of Object.entries({ detail, pain, lb })) {
  it.each([
    { count: null, data: null, error: { message: 'offline' } },
    { count: 2, data: [row] },
  ])('F100 ' + name + ' stops on an incomplete roster %j', async result => {
    expect((await read(handler, result)).status).toBe(503)
  })
}
it('F100 the summary distinguishes a draft from missing payroll details', async () => {
  expect((await read(detail, { count: 1, data: [{ ...row, line_count: [{ count: 1 }] }] })).status).toBe(503)
  expect((await read(detail, { count: 0, data: [] })).status).toBe(503)
  const draft = await read(detail, { count: 0, data: [] }, 'draft')
  expect(draft.status).toBe(200)
  expect((await draft.json()).data.employees).toEqual([])
})
