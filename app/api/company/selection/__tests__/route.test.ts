import { beforeEach, expect, it, vi } from 'vitest'
import { GET } from '../route'

const { auth, access } = vi.hoisted(() => ({ auth: vi.fn(), access: vi.fn() }))
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: auth }))
vi.mock('@/lib/access/company', () => ({ resolveCompanyAccess: access }))

const companyId = '8814e2eb-fcf2-4119-b87a-3ca19704f914'
const read = vi.fn()
const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: read }
const db = { from: vi.fn(() => query) }

beforeEach(() => {
  vi.clearAllMocks()
  auth.mockResolvedValue({ supabase: db, user: { id: 'consultant' } })
  read.mockResolvedValue({ data: { active_company_id: companyId }, error: null })
  access.mockResolvedValue({ canRead: true })
})

it('F70 confirms only the saved and readable selection, without mutating preferences', async () => {
  const response = await GET()
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toContain('no-store')
  expect(await response.json()).toEqual({ companyId })
  expect(db.from).toHaveBeenCalledExactlyOnceWith('user_preferences')
  expect(query.select).toHaveBeenCalledWith('active_company_id')
  expect(query.eq).toHaveBeenCalledWith('user_id', 'consultant')
  expect(access).toHaveBeenCalledWith(db, companyId)
})

it.each(['auth', 'missing', 'empty', 'error', 'denied', 'unknown', 'transport'])(
  'F70 never substitutes the first directory entry on %s', async mode => {
    if (mode === 'auth') auth.mockResolvedValueOnce({ error: new Response(null, { status: 401 }) })
    if (mode === 'missing') read.mockResolvedValueOnce({ data: null })
    if (mode === 'empty') read.mockResolvedValueOnce({ data: { active_company_id: null } })
    if (mode === 'error') read.mockResolvedValueOnce({ data: { active_company_id: companyId }, error: Error('offline') })
    if (mode === 'transport') read.mockRejectedValueOnce(Error('offline'))
    if (mode === 'denied') access.mockResolvedValueOnce({ canRead: false })
    if (mode === 'unknown') access.mockResolvedValueOnce(null)
    const result = await GET()
    expect(result.status).toBe(mode === 'auth' ? 401 : 503)
    expect(await result.text()).not.toContain(companyId)
    if (mode === 'auth') expect(db.from).not.toHaveBeenCalled()
    if (!['denied', 'unknown'].includes(mode)) expect(access).not.toHaveBeenCalled()
  },
)
