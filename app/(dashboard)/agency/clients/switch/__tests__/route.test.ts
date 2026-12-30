import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CompanyAccessDenied } from '@/lib/company/context'
import { POST } from '../route'

const { auth, save, warn } = vi.hoisted(() => ({ auth: vi.fn(), save: vi.fn(), warn: vi.fn() }))
vi.mock('@/lib/logger', () => ({ createLogger: () => ({ warn }) }))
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
  expect(save).toHaveBeenCalledExactlyOnceWith(supabase, 'consultant', companyId, expect.any(Function), expect.any(AbortSignal))
  expect(warn).not.toHaveBeenCalled()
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


afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it.each(['auth', 'company', 'save', 'cookie'])('F70 logs only the failed step and timings for %s', async stage => {
  const sensitive = 'private@example.test ' + companyId + ' consultant'
  if (stage === 'auth') auth.mockRejectedValueOnce(Error(sensitive))
  else save.mockImplementationOnce(async (_db, _user, _company, mark) => {
    mark('company')
    if (stage !== 'company') mark('save')
    if (stage === 'cookie') mark('cookie')
    throw Error(sensitive)
  })
  const result = await submit()
  expect(result.status).toBe(503)
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn.mock.calls[0][1]).toMatchObject({
    requestId: result.headers.get('X-Request-Id'), stage, phase: 'finished', status: 503,
    failureCategory: 'unknown',
    authMs: expect.any(Number), responseMs: expect.any(Number), durationMs: expect.any(Number),
    preferenceSaved: stage === 'cookie' ? true : stage === 'save' ? null : false,
  })
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/consultant|@example|8814e2eb|stack|Error:/)
  expect(save).toHaveBeenCalledTimes(stage === 'auth' ? 0 : 1)
})

it('F70 preserves the auth response without logging headers, body or supplied request ids', async () => {
  const unavailable = Response.json({ error: 'private@example.test' }, { status: 503 })
  auth.mockResolvedValueOnce({ error: unavailable })
  const response = await POST(new Request('https://example.test/agency/clients/switch?private=private-name', {
    method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json',
      Authorization: 'private-token', Cookie: 'private-cookie', 'X-Request-Id': 'private-id' },
    body: JSON.stringify({ companyId }),
  }))
  expect(response).toBe(unavailable)
  expect(response.headers.get('X-Request-Id')).toBeTruthy()
  expect(warn.mock.calls[0][1]).toMatchObject({ stage: 'auth', phase: 'finished', status: 503, saveMs: null, failureCategory: 'auth_response' })
  expect(JSON.stringify(warn.mock.calls)).not.toContain('private')
  expect(save).not.toHaveBeenCalled()
})

it.each([
  [{ code: 'PGRST000' }, 'postgrest_connection'],
  [{ code: 'PGRST002' }, 'postgrest_connection'],
  [{ code: 'PGRST003' }, 'postgrest_pool_timeout'],
  [{ code: 'PGRST202' }, 'postgrest_schema'],
  [{ code: 'PGRST116' }, 'postgrest_row_count'],
  [{ code: '57014' }, 'sql_cancelled'],
  [{ code: '53300' }, 'sql_connection_limit'],
  [{ code: '08006' }, 'sql_connection'],
  [{ code: '55P03' }, 'sql_lock'],
  [{ code: '40001' }, 'sql_serialization'],
  [{ code: '40P01' }, 'sql_deadlock'],
  [{ code: '23505' }, 'sql_unique'],
  [{ code: '23503' }, 'sql_constraint'],
  [{ code: '42501' }, 'sql_permission'],
  [{ name: 'TimeoutError' }, 'timeout'],
  [{ code: 'ETIMEDOUT' }, 'timeout'],
  [{ name: 'AbortError' }, 'aborted'],
  [{ cause: { code: 'UND_ERR_CONNECT_TIMEOUT', message: 'private' } }, 'timeout'],
  [{ cause: { code: 'ECONNRESET', message: 'private' } }, 'transport'],
  // postgrest-js reports fetch failures with an empty code.
  [{ code: '', message: 'TypeError: fetch failed' }, 'transport'],
  [{ code: '', message: 'TimeoutError: private' }, 'timeout'],
  [{ code: '', message: 'AbortError: private' }, 'aborted'],
  [{ code: '', message: 'private 57014 timeout' }, 'unknown'],
  [{ code: 'PGRST003 private' }, 'unknown'],
  [{ code: 'constructor' }, 'unknown'],
  [{ code: ['53300'] }, 'unknown'],
  [{ code: 'private', name: 'private', cause: 'private' }, 'unknown'],
] as const)('F70 records only the fixed 503 category %s → %s', async (fields, failureCategory) => {
  const sensitive = 'private@example.test ' + companyId + ' consultant'
  save.mockImplementationOnce(async (_db, _user, _company, mark) => {
    mark('save')
    throw { message: sensitive, details: sensitive, hint: sensitive, stack: sensitive, ...fields }
  })
  const response = await submit()
  expect(response.status).toBe(503)
  expect(await response.json()).toEqual({ code: 'switch_failed' })
  expect(save).toHaveBeenCalledOnce()
  expect(warn).toHaveBeenCalledOnce()
  expect(warn.mock.calls[0][1]).toMatchObject({ stage: 'save', status: 503, preferenceSaved: null, failureCategory })
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/private|consultant|PGRST|"57014"|"53300"|TimeoutError|fetch failed/)
})

it('F70 preserves the 503 if the error code cannot be read', async () => {
  save.mockRejectedValueOnce({ get code() { throw Error('private') } })
  const response = await submit()
  expect(response.status).toBe(503)
  expect(await response.json()).toEqual({ code: 'switch_failed' })
  expect(warn.mock.calls[0][1].failureCategory).toBe('unknown')
  expect(save).toHaveBeenCalledOnce()
})

it('F70 reports a stalled lookup before completion and correlates the remaining stages', async () => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] })
  auth.mockImplementationOnce(async () => {
    vi.advanceTimersByTime(600)
    return { user: { id: 'consultant' }, supabase, error: null }
  })
  let finish!: () => void
  let started!: () => void
  const pending = new Promise<void>(resolve => { started = resolve })
  save.mockImplementationOnce(async (_db, _user, _company, mark) => {
    started()
    mark?.('company')
    await new Promise<void>(resolve => { finish = resolve })
    mark('save')
    vi.advanceTimersByTime(350)
    mark('cookie')
    vi.advanceTimersByTime(50)
  })
  const result = submit()
  await pending
  vi.advanceTimersByTime(2400)
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn.mock.calls[0][1]).toMatchObject({
    phase: 'slow', stage: 'company', status: null, durationMs: 3000, authMs: 600, companyMs: 2400, saveMs: null,
  })
  finish()
  const response = await result
  expect(response.status).toBe(200)
  const requestId = response.headers.get('X-Request-Id')
  expect(warn.mock.calls[0][1].requestId).toBe(requestId)
  expect(warn.mock.calls[1][1]).toMatchObject({
    requestId, phase: 'finished', stage: 'response', status: 200, durationMs: 3400,
    authMs: 600, companyMs: 2400, saveMs: 350, cookieMs: 50, responseMs: 0, preferenceSaved: true,
  })
  expect(warn).toHaveBeenCalledTimes(2)
  expect(warn.mock.calls.every(([, event]) => !('failureCategory' in event))).toBe(true)
  expect(save).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

it('F70 distinguishes a disconnected client from a completed write', async () => {
  const controller = new AbortController()
  save.mockImplementationOnce(async (_db, _user, _company, mark) => {
    mark('save')
    controller.abort('private reason')
    mark('cookie')
  })
  const response = await POST(new Request('https://example.test/agency/clients/switch', {
    method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
    body: JSON.stringify({ companyId }), signal: controller.signal,
  }))
  expect(response.status).toBe(200)
  expect(warn.mock.calls[0][1]).toMatchObject({ phase: 'aborted', stage: 'save', status: null, preferenceSaved: null })
  expect(warn.mock.calls[1][1]).toMatchObject({ phase: 'finished', status: 200, preferenceSaved: true })
  expect(JSON.stringify(warn.mock.calls)).not.toContain('private')
  expect(save).toHaveBeenCalledTimes(1)
})

it('F70 does not repeat the selection or replace its response when telemetry fails', async () => {
  warn.mockImplementation(() => { throw Error('unavailable logger') })
  save.mockRejectedValueOnce(new CompanyAccessDenied())
  const result = await submit()
  expect(result.status).toBe(403)
  expect(warn).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledTimes(1)
})

it('F70 records a response failure after saving without another write', async () => {
  save.mockImplementationOnce(async (_db, _user, _company, mark) => {
    mark('company')
    mark('save')
    mark('cookie')
  })
  vi.spyOn(Response, 'json').mockImplementationOnce(() => { throw Error('private response') })
  const response = await submit()
  expect(response.status).toBe(503)
  expect(warn.mock.calls[0][1]).toMatchObject({
    stage: 'response', phase: 'finished', status: 503, preferenceSaved: true,
  })
  expect(JSON.stringify(warn.mock.calls)).not.toContain('private')
  expect(save).toHaveBeenCalledTimes(1)
})

it('F70 isolates overlapping requests that finish out of order', async () => {
  let finish!: () => void
  let began!: () => void
  const started = new Promise<void>(resolve => { began = resolve })
  save.mockImplementationOnce(async (_db, _user, _company, mark) => {
    mark('company')
    mark('save')
    began()
    await new Promise<void>(resolve => { finish = resolve })
    throw Error('private write')
  })
  const first = submit()
  await started
  auth.mockResolvedValueOnce({ error: new Response(null, { status: 401 }) })
  const denied = await submit()
  finish()
  const failed = await first
  const authId = denied.headers.get('X-Request-Id')
  const writeId = failed.headers.get('X-Request-Id')
  expect(authId).not.toBe(writeId)
  expect(warn.mock.calls[0][1]).not.toHaveProperty('failureCategory')
  expect(warn.mock.calls.map(call => call[1])).toMatchObject([
    { requestId: authId, stage: 'auth', status: 401, saveMs: null, preferenceSaved: false },
    { requestId: writeId, stage: 'save', status: 503, saveMs: expect.any(Number), preferenceSaved: null },
  ])
  expect(save).toHaveBeenCalledTimes(1)
})
