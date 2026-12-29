import { describe, expect, it, vi } from 'vitest'
import { destinationAfterJoin } from '@/lib/invitations/pending-invite'
import { POST as choose } from '../select-path/route'
import { POST as complete } from '../complete-core/route'

const { rpc, service } = vi.hoisted(() => ({ rpc: vi.fn(), service: vi.fn() }))
vi.mock('@/lib/auth/require-auth', () => ({
  requireAuth: async () => ({ supabase: { rpc }, user: { id: 'user' } }),
}))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: async () => 'company' }))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: service }))

describe('workspace handoff', () => {
  it.each([
    ['company','org','/app'], ['agency','org','/app'], ['agency',null,'/agency'],
  ] as const)('opens the joined %s workspace with active company %s', (type,companyId,destination) => {
    expect(destinationAfterJoin(type,companyId)).toBe(destination)
  })

  it('does not reapply a failed database write via fallback', async () => {
    rpc.mockResolvedValue({ error: { code: '42702' } })
    const response = await choose(new Request('https://example.test/api/onboarding/select-path', {
      method: 'POST', body: JSON.stringify({ path:'agency_setup' }),
    }))
    expect(response.status).toBe(503)
    expect((await complete()).status).toBe(503)
    expect(service).not.toHaveBeenCalled()
  })

  it('returns the saved destination for the active workspace',async () => {
    rpc.mockResolvedValue({ data: [{ company_id:'company', dashboard_href:'/agency' }] })
    const response = await complete()
    expect(await response.json()).toMatchObject({data:{dashboard_href:'/agency'}})
    expect(service).not.toHaveBeenCalled()
  })
})
