import { beforeEach, expect, it, vi } from 'vitest'
import { POST } from '../route'

const { auth, access, set, save, warn } = vi.hoisted(() => ({
  auth: vi.fn(), access: vi.fn(), set: vi.fn(), save: vi.fn(), warn: vi.fn(),
}))
vi.mock('@/lib/logger', () => ({ createLogger: () => ({ warn }) }))
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: auth }))
vi.mock('@/lib/access/company', () => ({ resolveCompanyAccess: access, listAccessibleCompanies: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: async () => ({ set }) }))

const first = '8814e2eb-fcf2-4119-b87a-3ca19704f914'
const next = '5df47562-6a13-4561-ae47-0050d0f0bf21'
const allowed = { canRead: true, accessSource: 'agency', agencyId: 'agency' }
const session = { user: { id: 'consultant' }, error: null, supabase: { from: () => ({ upsert: save }) } }
let active: string | null

function submit(companyId: string, signal?: AbortSignal) {
  return POST(new Request('https://example.test/agency/clients/switch', {
    method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId }), signal,
  }))
}

beforeEach(() => {
  vi.resetAllMocks()
  active = null
  auth.mockResolvedValue(session)
  access.mockResolvedValue(allowed)
  save.mockImplementation(async row => { active = row.active_company_id; return { error: null } })
})

it.each(['before', 'auth', 'company'])('F70 ignores a disconnected switch at %s before starting a write', async phase => {
  const controller = new AbortController()
  let release!: () => void
  let started!: () => void
  const pause = new Promise<void>(resolve => { release = resolve })
  const waiting = new Promise<void>(resolve => { started = resolve })
  if (phase === 'auth') auth.mockImplementationOnce(async () => { started(); await pause; return session })
  if (phase === 'company') access.mockImplementationOnce(async () => { started(); await pause; return allowed })
  if (phase === 'before') controller.abort()
  const abandoned = submit(first, controller.signal)
  if (phase !== 'before') {
    await waiting
    controller.abort()
    // Complete a new switch while the previous lookup is still in flight.
    expect((await submit(next)).status).toBe(200)
  }
  release()
  const lost = await abandoned
  expect(active).toBe(phase === 'before' ? null : next)
  expect(lost.status).toBe(503)
  expect(await lost.json()).toEqual({ code: 'switch_failed' })
  expect(auth).toHaveBeenCalledTimes(phase === 'before' ? 0 : 2)
  expect(access).toHaveBeenCalledTimes(phase === 'before' ? 0 : phase === 'auth' ? 1 : 2)
  expect(save).toHaveBeenCalledTimes(phase === 'before' ? 0 : 1)
  expect(set).toHaveBeenCalledTimes(phase === 'before' ? 0 : 1)
  expect(warn.mock.calls.at(-1)?.[1]).toMatchObject({
    phase: 'finished', status: 503, preferenceSaved: false, saveMs: null, failureCategory: 'aborted',
  })
})

it('F70 preserves the result of a write already submitted at disconnect', async () => {
  const controller = new AbortController()
  save.mockImplementationOnce(async row => {
    controller.abort()
    active = row.active_company_id
    return { error: null }
  })
  const response = await submit(first, controller.signal)
  expect(response.status).toBe(200)
  expect(active).toBe(first)
  expect(save).toHaveBeenCalledOnce()
  expect(set).toHaveBeenCalledOnce()
  expect(warn.mock.calls.at(-1)?.[1]).toMatchObject({ phase: 'finished', status: 200, preferenceSaved: true })
})
