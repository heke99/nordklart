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

vi.mock('@/lib/legal/acceptance-gate', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/legal/acceptance-gate')>(),
  verifyLegalAck: async () => true,
}))

const previous = '11111111-1111-4111-8111-111111111111'
const selected = '22222222-2222-4222-8222-222222222222'
function withHint(path = '/app', hint = previous) {
  return updateSession(new NextRequest('https://app.nordklart.se' + path, {
    method: path.endsWith('switch') ? 'POST' : 'GET',
    headers: { cookie: 'nordklart-company-id=' + hint },
  }))
}

it.each(['matching', 'revoked', 'missing', 'unavailable'])(
  'F70 never writes a default or a stale cookie before an explicit switch (%s)', async mode => {
    read.mockResolvedValue(mode === 'unavailable' ? { error: { code: '57014' } } :
      { data: mode === 'missing' ? null : { active_company_id: previous } })
    if (mode === 'matching') rpc.mockResolvedValue({ data: [{ can_read: true }] })
    const response = await withHint('/agency/clients/switch')
    expect(response.status).toBe(200)
    expect(response.cookies.has('nordklart-company-id')).toBe(false)
    expect(read).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  },
)

it.each(['/app'])('F70 overlaps matching company reads on %s', async path => {
  const started = Promise.withResolvers<void>()
  const pending = Promise.withResolvers<{ data: { active_company_id: string } }>()
  read.mockImplementationOnce(() => { started.resolve(); return pending.promise })
  rpc.mockResolvedValueOnce({ data: [{ can_read: true }] })
  const response = withHint(path)
  await started.promise
  const callsWhilePending = rpc.mock.calls.length
  pending.resolve({ data: { active_company_id: previous } })
  expect((await response).status).toBe(200)
  expect(callsWhilePending).toBe(1)
  expect(rpc).toHaveBeenCalledExactlyOnceWith('resolve_company_access', { p_company_id: previous }, { get: true })
  expect(upsert).not.toHaveBeenCalled()
  expect(update).not.toHaveBeenCalled()
})

it.each(['granted', 'failed', 'unavailable'])('F70 ignores a stale hint even if its lookup is %s', async mode => {
  read.mockResolvedValueOnce({ data: { active_company_id: selected } })
  rpc.mockImplementation(async (_name: string, args: { p_company_id: string }) => {
    if (args.p_company_id === previous) {
      if (mode === 'failed') throw Error('offline')
      if (mode === 'unavailable') return { error: { code: '57014' } }
    }
    return { data: [{ can_read: true }] }
  })
  const response = await withHint()
  expect(response.status).toBe(200)
  expect(response.cookies.get('nordklart-company-id')?.value).toBe(selected)
  expect(rpc.mock.calls.map(call => call[1].p_company_id)).toEqual([previous, selected])
  expect(upsert).not.toHaveBeenCalled()
  expect(update).not.toHaveBeenCalled()
})

it.each(['preference', 'matched', 'new'])('F70 never substitutes a hint for failed %s verification', async mode => {
  read.mockResolvedValueOnce(mode === 'preference' ? { error: { code: '57014' } }
    : { data: { active_company_id: mode === 'new' ? selected : previous } })
  rpc.mockImplementation(async (_name: string, args: { p_company_id: string }) => {
    if (mode === 'matched' || args.p_company_id === selected) throw Error('offline')
    return { data: [{ can_read: true }] }
  })
  const response = await withHint()
  expect(response.status).toBe(503)
  expect(response.cookies.has('nordklart-company-id')).toBe(false)
  expect(update).not.toHaveBeenCalled()
  expect(upsert).not.toHaveBeenCalled()
})

it.each([['/app', 'invalid']])('F70 avoids speculative access on %s with %s', async (path, hint) => {
  rpc.mockResolvedValueOnce({ data: [{ can_read: true }] })
  expect((await withHint(path,hint)).status).toBe(200)
  expect(rpc).toHaveBeenCalledExactlyOnceWith('resolve_company_access', { p_company_id: 'chosen' }, { get: true })
})

const selection = { user_id: 'consultant', active_company_id: selected, locale: 'en' }
it('F17 reads the verified directory selection once, ignoring a stale cookie and preserving locale', async () => {
  rpc.mockResolvedValueOnce({ data: [selection] })
  const response = await withHint('/agency/clients')
  expect(response.status).toBe(200)
  expect(response.cookies.get('nordklart-company-id')?.value).toBe(selected)
  expect(response.cookies.get('nordklart-locale')?.value).toBe('en')
  expect(rpc).toHaveBeenCalledExactlyOnceWith('agency_company_selection', {}, { get: true })
  expect(read).not.toHaveBeenCalled()
  expect(update).not.toHaveBeenCalled()
  expect(upsert).not.toHaveBeenCalled()
})

it.each([{ data: [] }, { error: { code: 'PGRST202' } }, { error: { code: '42883' } }])(
  'F17 checks saved preferences without trusting hints on an absent selection or older schema %j', async result => {
    rpc.mockResolvedValueOnce(result).mockResolvedValueOnce({ data: [{ can_read: true }] })
    const response = await withHint('/agency/clients')
    expect(response.status).toBe(200)
    expect(read).toHaveBeenCalledOnce()
    expect(rpc.mock.calls).toEqual([
      ['agency_company_selection', {}, { get: true }],
      ['resolve_company_access', { p_company_id: 'chosen' }, { get: true }],
    ])
  },
)

it.each([
  { error: { code: '57014' } }, { data: null }, { data: [null] }, { data: [selection, selection] },
  { data: [{ ...selection, user_id: 'other' }] }, { data: [{ ...selection, locale: 'bad' }] },
  { data: [{ ...selection, active_company_id: 'bad' }] }, 'offline',
])('F17 keeps preferences intact on an unconfirmed directory selection %j', async result => {
  if (result === 'offline') rpc.mockRejectedValueOnce(Error('offline'))
  else rpc.mockResolvedValueOnce(result)
  expect((await withHint('/agency/clients')).status).toBe(503)
  expect(read).not.toHaveBeenCalled()
  expect(update).not.toHaveBeenCalled()
  expect(upsert).not.toHaveBeenCalled()
})
