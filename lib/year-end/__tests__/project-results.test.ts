import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import YearEndProductPage from '@/app/(dashboard)/year-end/page'
import { GET } from '@/app/api/bookkeeping/fiscal-periods/[id]/year-end/runs/route'

const { from, access } = vi.hoisted(() => ({ from: vi.fn(), access: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({ from, auth: { getUser: () => ({ data: { user: { id: 'user' } } }) } }),
  createServiceClient: () => ({ from }),
}))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: () => 'company' }))
vi.mock('@/lib/platform/entitlements', () => ({ checkFeatureAccess: access, NORDKLART_FEATURES: {} }))
vi.mock('@/lib/api/with-route-context', () => ({ withRouteContext: (_key: string, handler: unknown) => handler }))
vi.mock('@/lib/year-end/access', () => ({ requireYearEndAccess: () => ({ allowed: true }) }))
vi.mock('@/lib/reports/continuity-check', () => ({ validateBalanceContinuity: () => ({ valid: true }) }))
vi.mock('next/link', () => ({ default: 'a' }))

function query(result: unknown) {
  return {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
    single: () => result, maybeSingle: () => result,
    then: (resolve: (result: unknown) => void) => resolve(result),
  }
}

beforeEach(() => {
  from.mockReset()
  access.mockResolvedValue({ allowed: true })
})

it.each([true, false])('E3 keeps failures distinct from empty results, subscription %s', async subscription => {
  access.mockResolvedValue({ allowed: subscription })
  from.mockImplementation(table => query(table === 'one_time_purchases' ? { count: 1 } : { error: { code: 'offline' }, count: 0 }))
  const html = renderToStaticMarkup(await YearEndProductPage())
  expect(html).toContain('Aktiv')
  expect(html).toContain('Projektlistan kunde inte hämtas')
  expect(html).not.toContain('Inga bokslutsprojekt')
  expect(html.match(/>Okänt</g)).toHaveLength(4)
  expect(html.match(/>Försök igen</g)).toHaveLength(4)
})

it.each([['failed', 0], ['building', 0], ['ready', 1]] as const)('E7 counts only ready projects with status %s', async (status, count) => {
  const packages = query({ count })
  from.mockReturnValueOnce(query({ data: [{ id: 'p', fiscal_period_id: 'p', status: 'draft', export_package_status: status }] }))
    .mockReturnValueOnce(query({ count: 0 })).mockReturnValueOnce(query({ count: 0 }))
    .mockReturnValueOnce(query({ count: 2 })).mockReturnValueOnce(packages)
  const html = renderToStaticMarkup(await YearEndProductPage())
  expect(html).toMatch(new RegExp('>Exportpaket</div><div[^>]*>' + count + '<'))
  expect(html).toMatch(/>Dokument<\/div><div[^>]*>2</)
  expect(html).toMatch(/>Avvikelser<\/div><div[^>]*text-success[^>]*>0</)
  expect(packages.eq).toHaveBeenCalledWith('export_package_status', 'ready')
  expect(packages.eq).toHaveBeenCalledWith('company_id', 'company')
})

const load = () => (GET as unknown as (...args: unknown[]) => Promise<Response>)(
  new Request('http://localhost'), { user: { id: 'user' }, companyId: 'company', log: { child: () => ({ error: vi.fn() }) } },
  { params: Promise.resolve({ id: 'period' }) },
)
it('E6 distinguishes a historical closure without a run, incomplete records, read errors and recovery', async () => {
  from.mockReturnValueOnce(query({ data: [] }))
  expect((await (await load()).json()).committedResultStatus).toBe('no_closed_run')
  from.mockReturnValueOnce(query({ data: [{ status: 'closed' }] }))
  expect((await (await load()).json()).committedResultStatus).toBe('incomplete')
  for (const failed of [true, false]) {
    from.mockReturnValueOnce(query({ data: [{ status: 'closed', closing_entry_id: 'c', opening_balance_entry_id: 'o', next_period_id: 'next', preview_id: 'preview' }] }))
      .mockReturnValueOnce(query(failed ? { error: { message: 'offline' } } : { data: { fiscal_period_id: 'period' } }))
      .mockReturnValueOnce(query({ data: { fiscal_period_id: 'next' } }))
      .mockReturnValueOnce(query({ data: { id: 'next' } }))
      .mockReturnValueOnce(query({ data: null }))
    const response = await load()
    expect(response.status).toBe(failed ? 500 : 200)
    if (!failed) expect((await response.json()).committedResultStatus).toBe('available')
  }
})
