import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockRequest, createMockRouteParams } from '@/tests/helpers'
import { GET, POST } from '../route'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  getUser: vi.fn(),
  write: vi.fn(),
  active: vi.fn(),
}))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({ auth: { getUser: mocks.getUser } }),
  createServiceClient: () => ({ rpc: mocks.rpc }),
}))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: mocks.active }))
vi.mock('@/lib/auth/require-write', () => ({ requireWritePermission: mocks.write }))

const userId = 'c5f8e564-99e7-4327-b759-1915297d5e43'
const companyId = 'b52b6979-c1af-4659-88ae-bb85fa8d8561'
const requestedId = '96fd013d-3e38-41fe-8c26-3a5ba0cdc736'
const periodId = 'ae18b4fd-f24b-404b-919e-81db7e23914e'
const entryId = 'b4fb2c8e-4d3a-42e5-ac2c-085ad3e93bc3'
const url = `/api/bookkeeping/fiscal-periods/${periodId}/prior-result`
const params = () => createMockRouteParams({ id: periodId })
const proposal = { amount: '-9007199254740993.05', date: '2024-02-29' }
const actor = { p_company_id: companyId, p_fiscal_period_id: periodId, p_user_id: userId }
const grant = (access_source = 'one_time_purchase') => ({
  data: [{ allowed: true, access_source }], error: null,
})
const post = (body: unknown) => POST(createMockRequest(url, { method: 'POST', body }), params())

beforeEach(() => {
  vi.resetAllMocks()
  mocks.getUser.mockResolvedValue({ data: { user: { id: userId } } })
  mocks.write.mockResolvedValue({ ok: true })
  mocks.active.mockResolvedValue(companyId)
})

describe('year-end prior result', () => {
  it('only previews on GET even when query parameters resemble a confirmation', async () => {
    mocks.rpc.mockResolvedValueOnce(grant()).mockResolvedValueOnce({ data: { ...proposal, internal: true } })
    const response = await GET(createMockRequest(url, { searchParams: proposal }), params())
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    expect(await response.json()).toEqual({ data: proposal })
    expect(mocks.rpc.mock.calls).toEqual([
      ['resolve_year_end_period_capability_for_user', { ...actor, p_require_write: true }],
      ['year_end_prior_result', { ...actor, p_confirm_amount: null, p_confirm_date: null }],
    ])
  })

  it.each(['7.01', proposal.amount])('confirms the exact signed amount %s without rounding', async amount => {
    mocks.rpc.mockResolvedValueOnce(grant('feature_entitlement')).mockResolvedValueOnce({ data: { entry_id: entryId } })
    const response = await post({ ...proposal, amount })
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ data: { entry_id: entryId } })
    expect(mocks.rpc.mock.calls).toEqual([
      ['resolve_year_end_period_capability_for_user', { ...actor, p_require_write: true }],
      ['year_end_prior_result', { ...actor, p_confirm_amount: amount, p_confirm_date: proposal.date }],
    ])
  })

  it('binds a requested company to both the permission check and booking', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ can_read: true, can_write: true }] })
      .mockResolvedValueOnce(grant()).mockResolvedValueOnce({ data: { entry_id: entryId } })
    const response = await POST(createMockRequest(url, {
      method: 'POST', body: proposal, searchParams: { company_id: requestedId },
    }), params())
    expect(response.status).toBe(201)
    expect(mocks.rpc.mock.calls).toEqual([
      ['resolve_company_access_for_user', { p_company_id: requestedId, p_user_id: userId }],
      ['resolve_year_end_period_capability_for_user', { ...actor, p_company_id: requestedId, p_require_write: true }],
      ['year_end_prior_result', {
        ...actor, p_company_id: requestedId, p_confirm_amount: proposal.amount, p_confirm_date: proposal.date,
      }],
    ])
  })

  it.each(['GET', 'POST'] as const)('checks sign-in, company write and period write before %s', async method => {
    const request = () => method === 'POST' ? post(proposal) : GET(createMockRequest(url), params())
    mocks.getUser.mockResolvedValueOnce({ data: { user: null } })
    expect((await request()).status).toBe(401)
    mocks.write.mockResolvedValueOnce({ ok: false, response: new Response(null, { status: 403 }) })
    expect((await request()).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.rpc.mockResolvedValueOnce({ data: [{ allowed: false, code: 'YEAR_END_COMPANY_WRITE_FORBIDDEN' }] })
    const denied = await request()
    expect(denied.status).toBe(403)
    expect(await denied.json()).toMatchObject({ code: 'PRIOR_RESULT_DENIED' })
    mocks.rpc.mockResolvedValueOnce({ data: [{ allowed: false, code: 'YEAR_END_PERIOD_PURCHASE_REQUIRED' }] })
    expect((await request()).status).toBe(403)
    mocks.rpc.mockResolvedValueOnce({ error: { message: 'unavailable' } })
    expect((await request()).status).toBe(503)
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual(Array(3).fill('resolve_year_end_period_capability_for_user'))
  })

  it.each([
    {}, { amount: '1.00' }, { date: proposal.date }, { ...proposal, date: '2025-02-29' },
    { ...proposal, date: '2025-01-01T12:00:00Z' }, { ...proposal, company_id: requestedId },
    ...[1.23, null, '', '0.00', '-0.00', '12', '1.2', '1.000', '1,00', '+1.23', ' 1.23', '1e2', '1.23\n', '10000000000000000.00']
      .map(amount => ({ ...proposal, amount })),
  ])('does not send incomplete or malformed confirmation %# to the booking RPC', async body => {
    mocks.rpc.mockResolvedValueOnce(grant())
    const response = await post(body)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: 'VALIDATION_ERROR', message: expect.stringContaining('belopp') })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })

  it('handles a permission change at the final accounting actor check', async () => {
    mocks.rpc.mockResolvedValueOnce(grant()).mockResolvedValueOnce({ error: { message: 'YE_PERMISSION_DENIED' } })
    const response = await post(proposal)
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ code: 'PRIOR_RESULT_DENIED' })
  })

  it.each([
    ['PRIOR_RESULT_UNAVAILABLE', 409, 'olåst'],
    ['PRIOR_RESULT_REVIEW', 409, 'Stäm av'],
    ['PRIOR_RESULT_CHANGED', 409, 'Hämta förslaget igen'],
    ['PRIOR_RESULT_DENIED', 403, 'behörighet'],
  ] as const)('returns a Swedish action for %s on both calls', async (code, status, message) => {
    for (const call of [() => GET(createMockRequest(url), params()), () => post(proposal)]) {
      mocks.rpc.mockResolvedValueOnce(grant()).mockResolvedValueOnce({ error: { message: code } })
      const response = await call()
      expect(response.status).toBe(status)
      expect(await response.json()).toMatchObject({ code, message: expect.stringContaining(message), error: { code } })
    }
  })

  it('never reports success for incomplete receipts, unreadable previews or an unrecognised error', async () => {
    mocks.rpc.mockResolvedValueOnce(grant()).mockResolvedValueOnce({ data: { ...proposal, amount: 1.23 } })
    expect((await GET(createMockRequest(url), params())).status).toBe(500)
    for (const result of [{ data: null }, { data: proposal }, { data: { entry_id: '' } }, { error: { message: 'private' } }]) {
      mocks.rpc.mockResolvedValueOnce(grant()).mockResolvedValueOnce(result)
      const response = await post(proposal)
      expect(response.status).toBe(500)
      expect(await response.json()).toMatchObject({ code: 'INTERNAL_ERROR', message: expect.stringContaining('verifikationerna') })
    }
  })
})
