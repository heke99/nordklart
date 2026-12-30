import { beforeEach, expect, it, vi } from 'vitest'
import { setActiveCompany } from '../context'
import { switchCompany } from '../actions'

const { set, from, upsert, resolve, getUser } = vi.hoisted(() => ({
  set: vi.fn(), from: vi.fn(), upsert: vi.fn(), resolve: vi.fn(), getUser: vi.fn(),
}))
vi.mock('next/headers', () => ({ cookies: async () => ({ set }) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser }, from }) }))
vi.mock('@/lib/access/company', () => ({ resolveCompanyAccess: resolve, listAccessibleCompanies: vi.fn() }))
vi.mock('@/lib/company/verify-signatory', () => ({ verifyFounder: vi.fn() }))

beforeEach(() => {
  vi.clearAllMocks()
  getUser.mockResolvedValue({ data: { user: { id: 'consultant' } } })
  resolve.mockResolvedValue({ canRead: true, accessSource: 'agency', agencyId: 'agency' })
  from.mockReturnValue({ upsert })
  upsert.mockResolvedValue({ error: null })
})

it('saves the verified choice once and issues the cookie after persistence', async () => {
  expect(await switchCompany('client')).toEqual({})
  expect(resolve).toHaveBeenCalledWith(expect.objectContaining({ from }), 'client')
  expect(from).toHaveBeenCalledWith('user_preferences')
  expect(upsert).toHaveBeenCalledTimes(1)
  expect(upsert).toHaveBeenCalledWith({
    user_id: 'consultant', active_company_id: 'client', active_workspace_type: 'agency', active_agency_id: 'agency',
  }, { onConflict: 'user_id' })
  expect(set).toHaveBeenCalledExactlyOnceWith('nordklart-company-id', 'client', expect.objectContaining({ httpOnly: true }))
  expect(upsert).toHaveBeenCalledBefore(set)
})

it('retains the immediate cookie for onboarding', async () => {
  await setActiveCompany({ from } as unknown as Parameters<typeof setActiveCompany>[0], 'consultant', 'client')
  expect(set).toHaveBeenCalledWith('nordklart-company-id', 'client', expect.objectContaining({ httpOnly: true }))
})

it('does not save a denied choice', async () => {
  resolve.mockResolvedValueOnce(null)
  expect((await switchCompany('other')).error).toMatch(/inte tillgång/)
  expect(upsert).not.toHaveBeenCalled()
  expect(set).not.toHaveBeenCalled()
})

it('does not report a storage outage as a missing membership or retry the write', async () => {
  upsert.mockResolvedValueOnce({ error: { message: 'storage unavailable' } })
  expect((await switchCompany('client')).error).toMatch(/Försök igen/)
  expect(upsert).toHaveBeenCalledTimes(1)
  expect(set).not.toHaveBeenCalled()
})
