import { beforeEach, expect, it, vi } from 'vitest'
import { switchWorkspaceContext } from '../actions'

const db = {
  auth: { getUser: async () => ({ data: { user: { id: 'user' } } }) },
  from: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  in: vi.fn().mockReturnThis(),
  limit: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn(),
  upsert: vi.fn().mockResolvedValue({ error: null }),
}
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => db }))
vi.mock('@/lib/access/company', () => ({ resolveCompanyAccess: async () => ({ canRead: true }) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

beforeEach(() => {
  vi.clearAllMocks()
  db.maybeSingle.mockReset()
})

it('does not replace a newer accounting company when saving workspace preferences', async () => {
  db.maybeSingle
    .mockResolvedValueOnce({ data: { active_company_id: 'old' } })
    .mockResolvedValueOnce({ data: { agency_id: 'agency' } })
  expect(await switchWorkspaceContext('agency', 'agency')).toEqual({ ok: true })
  expect(db.upsert).toHaveBeenCalledWith(
    { user_id: 'user', active_workspace_type: 'agency', active_agency_id: 'agency' },
    { onConflict: 'user_id' },
  )
})

it('does not save a new context after an unreadable preference', async () => {
  db.maybeSingle.mockResolvedValue({ error: { message: 'unavailable' } })
  expect(await switchWorkspaceContext('company')).toMatchObject({ ok: false })
  expect(db.upsert).not.toHaveBeenCalled()
})

it('does not save an unauthorized agency selection', async () => {
  db.maybeSingle
    .mockResolvedValueOnce({ data: { active_company_id: 'old' } })
    .mockResolvedValueOnce({ data: null, error: null })
  expect(await switchWorkspaceContext('agency', 'former')).toMatchObject({ ok: false })
  expect(db.upsert).not.toHaveBeenCalled()
})
