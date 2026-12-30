import { afterEach, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/tax-deadlines/cron/route'

const client = vi.hoisted(() => vi.fn())
vi.mock('@supabase/supabase-js', () => ({ createClient: client }))
vi.mock('@/lib/api/with-cron-context', () => ({ withCronContext: (_key: string, handler: unknown) => handler }))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

it('F132 reports missing rows and failed tenants, retries without duplicates, includes December payroll', async () => {
  vi.useFakeTimers().setSystemTime(new Date('2027-01-02T10:00:00Z'))
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://localhost')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'local-test')
  type Row = { tax_deadline_type: string; tax_period: string }
  const saved = new Map<string, Row[]>()
  let failed = true
  const settings = ['ok', 'missing', 'error'].map(company_id => ({
    company_id, entity_type: 'aktiebolag', vat_registered: false, f_skatt: false, pays_salaries: true, fiscal_year_start_month: 1,
  }))
  client.mockReturnValue({
    from() {
      let company = ''
      return {
        select() { return this }, order() { return this },
        async range() { return { data: settings } },
        eq(key: string, value: string) { if (key === 'company_id') company = value; return this },
        async in() { return { data: saved.get(company) ?? [] } },
      }
    },
    async rpc(_name: string, { p_company_id: id, p_rows }: { p_company_id: string; p_rows: Row[] }) {
      if (failed && id === 'error') return { error: { code: '23502' } }
      const created = saved.has(id) ? 0 : p_rows.length
      if (!failed || id === 'ok') saved.set(id, p_rows)
      return { data: { created, deleted: 0 } }
    },
  })
  const log = { error: vi.fn(), info: vi.fn() }
  const run = () => (GET as unknown as (...args: unknown[]) => Promise<Response>)(null, { log })
  const first = await run()
  expect(first.status).toBe(500)
  expect(await first.json()).toMatchObject({ success: false, usersProcessed: 1, usersFailed: 2 })
  expect(saved.get('ok')).toContainEqual(expect.objectContaining({ tax_deadline_type: 'arbetsgivardeklaration', tax_period: '2026-12' }))
  failed = false
  expect((await run()).status).toBe(200)
  expect(await (await run()).json()).toMatchObject({ usersProcessed: 3, usersFailed: 0, success: true, totalCreated: 0 })
})
