import { beforeEach, expect, it, vi } from 'vitest'
import { CompanyAccessDenied } from '@/lib/company/context'
import { POST } from '../route'

const { auth, save } = vi.hoisted(() => ({ auth: vi.fn(), save: vi.fn() }))
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: auth }))
vi.mock('@/lib/company/context', () => ({ CompanyAccessDenied: class extends Error {}, setActiveCompany: save }))

const companyId = '8814e2eb-fcf2-4119-b87a-3ca19704f914'
const supabase = {}
function submit(body = JSON.stringify({ companyId }), site = 'same-origin') {
  return POST(new Request('https://example.test/agency/clients/switch', {
    method: 'POST', headers: { 'Sec-Fetch-Site': site, 'Content-Type': 'application/json' }, body,
  }))
}
beforeEach(() => {
  vi.resetAllMocks()
  auth.mockResolvedValue({ user: { id: 'consultant' }, supabase, error: null })
})

it('confirms the saved company once without returning the directory', async () => {
  const res = await submit()
  expect(res.headers.get('cache-control')).toContain('no-store')
  expect(await res.json()).toEqual({ companyId })
  expect(save).toHaveBeenCalledExactlyOnceWith(supabase, 'consultant', companyId)
})

it.each(['{', '{}', '{"companyId":"missing"}', JSON.stringify({ companyId, userId: 'other' })])('rejects invalid selection %s', async body => {
  expect((await submit(body)).status).toBe(400)
  expect(save).not.toHaveBeenCalled()
})

it('only accepts selections from this site', async () => {
  expect((await submit(undefined, 'cross-site')).status).toBe(403)
  expect(save).not.toHaveBeenCalled()
})

it('accepts a matching origin on older browsers without fetch metadata', async () => {
  const res = await POST(new Request('https://example.test/agency/clients/switch', {
    method: 'POST', headers: { Origin: 'https://example.test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId }),
  }))
  expect(res.status).toBe(200)
  expect(save).toHaveBeenCalledTimes(1)
})

it.each([401, 403, 503])('preserves session status %s without writing', async status => {
  auth.mockResolvedValueOnce({ error: new Response(null, { status }) })
  expect((await submit()).status).toBe(status)
  expect(save).not.toHaveBeenCalled()
})

it.each([[new CompanyAccessDenied(), 403, 'company_denied'], [new Error(), 503, 'switch_failed']] as const)(
  'distinguishes rejection and storage failure %s', async (error, status, code) => {
    save.mockRejectedValueOnce(error)
    const res = await submit()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ code })
    expect(save).toHaveBeenCalledTimes(1)
  })
