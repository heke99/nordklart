import { createMockRouteParams } from '@/tests/helpers'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockAuth = vi.fn()
const mockServiceFrom = vi.fn()

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn().mockResolvedValue({
    from: vi.fn(),
    auth: { getUser: () => mockAuth() },
  }),
  createServiceClient: vi.fn(() => ({ from: (...args: unknown[]) => mockServiceFrom(...args) })),
}))

vi.mock('@/lib/company/context', () => ({
  requireCompanyId: vi.fn().mockResolvedValue('company-1'),
  getActiveCompanyId: vi.fn().mockResolvedValue('company-1'),
}))

vi.mock('@/lib/platform/entitlements', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/platform/entitlements')>()),
  checkFeatureAccess: vi.fn().mockResolvedValue({ allowed: true }),
}))

const mockAccess = vi.fn()
vi.mock('@/lib/access/company', () => ({
  resolveCompanyAccess: (...args: unknown[]) => mockAccess(...args),
}))

const mockCapacity = vi.fn()
vi.mock('@/lib/agency/commercial', () => ({
  assertAgencyClientCapacity: (...args: unknown[]) => mockCapacity(...args),
}))

import { PATCH } from '../route'

function chain(result: { data?: unknown; error?: unknown }) {
  const c: Record<string, ReturnType<typeof vi.fn> | unknown> = {}
  for (const m of ['select', 'eq', 'in', 'update', 'insert']) c[m] = vi.fn().mockReturnValue(c)
  c.maybeSingle = vi.fn().mockResolvedValue(result)
  c.then = (resolve: (v: unknown) => void) => resolve(result)
  return c as Record<string, ReturnType<typeof vi.fn>>
}

const url = 'http://localhost/api/company/agency-links/link-1'
const req = (body: unknown) => new Request(url, { method: 'PATCH', body: JSON.stringify(body) })

beforeEach(() => {
  vi.clearAllMocks()
  mockAuth.mockResolvedValue({ data: { user: { id: 'owner-1', email: 'o@x.se' } } })
  mockAccess.mockResolvedValue({ canManageCompany: true })
  mockCapacity.mockResolvedValue({ ok: true })
})

describe('PATCH /api/company/agency-links/[id]', () => {
  it('returns 401 without a user', async () => {
    mockAuth.mockResolvedValue({ data: { user: null } })
    const res = await PATCH(req({ action: 'approve' }), createMockRouteParams({ id: 'link-1' }))
    expect(res.status).toBe(401)
  })

  it('returns 403 for agency staff (no canManageCompany)', async () => {
    mockAccess.mockResolvedValue({ canManageCompany: false, accessSource: 'agency' })
    const res = await PATCH(req({ action: 'approve' }), createMockRouteParams({ id: 'link-1' }))
    expect(res.status).toBe(403)
    expect(mockServiceFrom).not.toHaveBeenCalled()
  })

  it('returns 400 on an unknown action', async () => {
    const res = await PATCH(req({ action: 'promote' }), createMockRouteParams({ id: 'link-1' }))
    expect(res.status).toBe(400)
  })

  it('approves only a pending link of the active company', async () => {
    const lookup = chain({ data: { id: 'link-1', agencies: { company_id: 'agency-co' } }, error: null })
    const update = chain({ data: { id: 'link-1', agency_id: 'a1', status: 'active', access_level: 'review' }, error: null })
    mockServiceFrom.mockReturnValueOnce(lookup).mockReturnValueOnce(update).mockReturnValue(chain({ data: null, error: null }))
    const res = await PATCH(req({ action: 'approve', access_level: 'review' }), createMockRouteParams({ id: 'link-1' }))
    expect(res.status).toBe(200)
    expect(mockCapacity).toHaveBeenCalledWith(expect.anything(), 'agency-co')
    expect(update.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'active', access_level: 'review', approved_by_client_user_id: 'owner-1' }))
    expect(update.eq).toHaveBeenCalledWith('company_id', 'company-1')
    expect(update.in).toHaveBeenCalledWith('status', ['pending'])
  })

  it('refuses to approve when the agency is at its client cap', async () => {
    const lookup = chain({ data: { id: 'link-1', agencies: { company_id: 'agency-co' } }, error: null })
    mockServiceFrom.mockReturnValueOnce(lookup)
    mockCapacity.mockResolvedValue({ ok: false, response: new Response(null, { status: 402 }) })
    const res = await PATCH(req({ action: 'approve' }), createMockRouteParams({ id: 'link-1' }))
    expect(res.status).toBe(409)
  })

  it.each([
    ['decline', ['pending'], 'agency_link_declined'],
    ['revoke', ['active', 'paused', 'suspended'], 'agency_link_revoked'],
  ] as const)('limits %s to the reviewed state and identifies the event', async (action, statuses, event) => {
    const update = chain({ data: { id: 'link-1', agency_id: 'a1', status: 'ended' } })
    const audit = chain({ data: null })
    mockServiceFrom.mockReturnValueOnce(update).mockReturnValueOnce(audit)
    const result = await PATCH(req({ action }), createMockRouteParams({ id: 'link-1' }))
    expect(result.status).toBe(200)
    expect(update.in).toHaveBeenCalledWith('status', statuses)
    expect(update.eq).toHaveBeenCalledWith('company_id', 'company-1')
    expect(audit.insert).toHaveBeenCalledWith(expect.objectContaining({ event_type: event }))
  })

  it('rejects a stale decline after approval and does not record a false event', async () => {
    const update = chain({ data: null })
    mockServiceFrom.mockReturnValueOnce(update)
    const result = await PATCH(req({ action: 'decline' }), createMockRouteParams({ id: 'link-1' }))
    expect(result.status).toBe(409)
    expect(update.in).toHaveBeenCalledWith('status', ['pending'])
    expect(mockServiceFrom).toHaveBeenCalledTimes(1)
  })

  it('does not continue with approval after a failed capacity lookup', async () => {
    const lookup = chain({ error: { message: 'unavailable' } })
    mockServiceFrom.mockReturnValueOnce(lookup)
    const result = await PATCH(req({ action: 'approve' }), createMockRouteParams({ id: 'link-1' }))
    expect(result.status).toBe(500)
    expect(mockServiceFrom).toHaveBeenCalledTimes(1)
  })

  it('returns 409 when the link was already handled', async () => {
    mockServiceFrom.mockReturnValue(chain({ data: null, error: null }))
    const res = await PATCH(req({ action: 'revoke' }), createMockRouteParams({ id: 'link-1' }))
    expect(res.status).toBe(409)
  })

  it('returns 500 on a database error', async () => {
    mockServiceFrom.mockReturnValue(chain({ data: null, error: { message: 'boom' } }))
    const res = await PATCH(req({ action: 'revoke' }), createMockRouteParams({ id: 'link-1' }))
    expect(res.status).toBe(500)
  })
})
