import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { updateSession } from '../middleware'

const { read, write, rpc, update, upsert, eq, is } = vi.hoisted(() => ({
  read: vi.fn(), write: vi.fn(), rpc: vi.fn(), update: vi.fn(), upsert: vi.fn(), eq: vi.fn(), is: vi.fn(),
}))
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'consultant', app_metadata: { has_password: true } } } }),
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal2', nextLevel: 'aal2' } }) },
    },
    rpc,
    from(table: string) {
      if (table !== 'user_preferences') throw Error('Unexpected directory fallback')
      const q = { select: () => q, eq, is, maybeSingle: read, update, upsert }
      const w = { select: () => w, eq, is, maybeSingle: write }
      eq.mockReturnValue(q)
      for (const method of [upsert, update]) method.mockImplementation(() => {
        eq.mockReturnValue(w)
        is.mockReturnValue(w)
        return w
      })
      return q
    },
  }),
}))
vi.mock('@/lib/auth/mfa', () => ({ shouldEnforceMfa: () => false }))

const visit = () => updateSession(new NextRequest('https://app.nordklart.se/app', {
  headers: { cookie: 'nordklart-company-id=previous' },
}))
beforeEach(() => {
  vi.clearAllMocks()
  read.mockResolvedValue({ data: { active_company_id: 'chosen' } })
  write.mockResolvedValue({ data: { active_company_id: 'first' } })
  rpc.mockImplementation(async (name: string) => ({
    data: name === 'list_accessible_companies' ? [{ company_id: 'first' }] : [],
  }))
})

it.each(['preference', 'transport', 'access', 'directory', 'write', 'race'])(
  'F70 keeps the current selection on %s failure instead of confirming another company', async failure => {
    const error = { code: '57014' }
    if (failure === 'preference') read.mockResolvedValueOnce({ data: null, error })
    if (failure === 'transport') read.mockRejectedValueOnce(Error('offline'))
    if (failure === 'access' || failure === 'directory') {
      rpc.mockImplementation(async (name: string) => {
        if (name === (failure === 'access' ? 'resolve_company_access' : 'list_accessible_companies')) return { error }
        return { data: name === 'list_accessible_companies' ? [{ company_id: 'first' }] : [] }
      })
    }
    if (failure === 'write') write.mockResolvedValueOnce({ error })
    if (failure === 'race') write.mockResolvedValueOnce({ data: null })
    const response = await visit()
    expect(response.status).toBe(503)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(response.cookies.has('nordklart-company-id')).toBe(false)
    expect(upsert).not.toHaveBeenCalled()
    if (!['write', 'race'].includes(failure)) expect(update).not.toHaveBeenCalled()
    else expect(eq).toHaveBeenCalledWith('active_company_id', 'chosen')
  },
)

it.each(['missing', 'empty', 'revoked'])('F70 conditionally saves a verified default for %s selection', async state => {
  if (state === 'missing') read.mockResolvedValueOnce({ data: null })
  if (state === 'empty') read.mockResolvedValueOnce({ data: { active_company_id: null } })
  const response = await visit()
  expect(response.status).toBe(200)
  expect(response.cookies.get('nordklart-company-id')?.value).toBe('first')
  if (state === 'missing') expect(upsert).toHaveBeenCalledWith(
    { user_id: 'consultant', active_company_id: 'first' }, { onConflict: 'user_id', ignoreDuplicates: true },
  )
  else {
    expect(update).toHaveBeenCalledWith({ active_company_id: 'first' })
    expect(eq).toHaveBeenCalledWith('user_id', 'consultant')
    if (state === 'empty') expect(is).toHaveBeenCalledWith('active_company_id', null)
    else expect(eq).toHaveBeenCalledWith('active_company_id', 'chosen')
  }
})

it.each(['confirmed', 'directory', 'incomplete'])('F70 avoids any default write when access is %s', async mode => {
  rpc.mockImplementation(async (name: string) => {
    if (name === 'resolve_company_access') return mode === 'confirmed'
      ? { data: [{ can_read: true }] } : { error: { code: 'PGRST202' } }
    if (name === 'list_accessible_companies') return { data: [
      { company_id: 'first', can_read: true },
      ...(mode === 'directory' ? [{ company_id: 'chosen', can_read: true }] : []),
    ] }
    return { data: [] }
  })
  const response = await visit()
  expect(response.status).toBe(mode === 'incomplete' ? 503 : 200)
  if (mode !== 'incomplete') expect(response.cookies.get('nordklart-company-id')?.value).toBe('chosen')
  if (mode === 'confirmed') expect(rpc.mock.calls.map(call => call[0])).not.toContain('list_accessible_companies')
  expect(update).not.toHaveBeenCalled()
  expect(upsert).not.toHaveBeenCalled()
})
