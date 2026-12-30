import { expect, it, vi } from 'vitest'
import { createWorkspaceSwitch, selectWorkspaceCompany } from '../workspace-switch'

it('F70 ignores a different row during a switch and before navigation', async () => {
  const select = vi.fn(async () => ({}))
  const pending = vi.fn()
  const open = createWorkspaceSwitch(select, pending)
  const first = open('client-2001')
  expect(await open('client-1')).toBeNull()
  expect(await first).toEqual({})
  expect(await open('client-1001')).toBeNull()
  expect(select.mock.calls).toEqual([['client-2001']])
  expect(pending.mock.calls).toEqual([['client-2001']])
})

it('F70 enables all rows after a rejected or failed switch', async () => {
  const select = vi
    .fn()
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({ error: 'Nekad' })
    .mockResolvedValue({})
  const pending = vi.fn()
  const open = createWorkspaceSwitch(select, pending)
  expect(await open('a')).toEqual({ error: 'Försök igen.' })
  expect(await open('b')).toEqual({ error: 'Nekad' })
  expect(await open('c')).toEqual({})
  expect(pending.mock.calls).toEqual([['a'], [null], ['b'], [null], ['c']])
})

it('waits for the correct destination and releases the list on failure', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ companyId: 'old' }))
    .mockResolvedValueOnce(Response.json({ companyId: 'old' }))
    .mockResolvedValueOnce(Response.json({ code: 'company_denied' }, { status: 403 }))
    .mockResolvedValueOnce(new Response('<html>'))
    .mockResolvedValueOnce(Response.json({ companyId: null }))
    .mockResolvedValueOnce(Response.json({ companyId: 'new' }))
  vi.stubGlobal('fetch', fetch)
  try {
    const open = createWorkspaceSwitch(selectWorkspaceCompany, vi.fn())
    expect((await open('new'))?.error).toMatch(/Försök igen/)
    expect((await open('new'))?.error).toMatch(/inte tillgång/)
    expect((await open('new'))?.error).toMatch(/Försök igen/)
    expect(await open('new')).toEqual({})
    expect(await open('other')).toBeNull()
    expect(fetch.mock.calls.map(([, options]) => options.method)).toEqual(['POST', 'GET', 'POST', 'POST', 'GET', 'POST'])
    expect(fetch).toHaveBeenCalledWith('/agency/clients/switch', expect.objectContaining({
      method: 'POST', redirect: 'error', body: JSON.stringify({ companyId: 'new' }),
    }))
  } finally {
    vi.unstubAllGlobals()
  }
})

it.each(['headers', 'body'])('releases the directory if the switch stalls at %s', async stage => {
  const controller = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(controller.signal)
  const pending = vi.fn()
  const fetch = vi.fn()
    .mockImplementationOnce((_url: string, init: RequestInit) => {
      const stalled = () => new Promise((_resolve, reject) => {
        if (!init.signal) return reject(new Error('missing timeout'))
        init.signal.throwIfAborted()
        init.signal.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
      })
      return stage === 'headers' ? stalled() : Promise.resolve({ status: 200, json: stalled })
    })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ companyId: 'target' }))
  vi.stubGlobal('fetch', fetch)
  try {
    const open = createWorkspaceSwitch(selectWorkspaceCompany, pending)
    const attempt = open('target')
    await Promise.resolve()
    controller.abort(new DOMException('timeout', 'TimeoutError'))
    const result = await attempt
    expect(timeout).toHaveBeenCalledWith(45_000)
    expect(timeout).toHaveBeenCalledWith(5_000)
    expect(result?.error).toMatch(/bekräfta/)
    expect(result?.unconfirmed).toBe(true)
    expect(pending).toHaveBeenLastCalledWith(null)
    expect(fetch.mock.calls.map(([, options]) => options.method)).toEqual(['POST', 'GET'])
    expect(await open('target')).toEqual({})
    expect(fetch.mock.calls.map(([, options]) => options.method)).toEqual(['POST', 'GET', 'POST'])
  } finally {
    timeout.mockRestore()
    vi.unstubAllGlobals()
  }
})

it.each([400, 401, 403, 409, 429])('F70 does not query the preference after HTTP %i with a non-JSON body', async status => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response('rejected', { status }))
  vi.stubGlobal('fetch', fetch)
  try {
    const result = await selectWorkspaceCompany('target')
    expect(result.error).toBeTruthy()
    expect(result.unconfirmed).toBeUndefined()
    expect(fetch).toHaveBeenCalledOnce()
  } finally { vi.unstubAllGlobals() }
})

it.each(['lost-response', '503', 'invalid', 'mismatch', 'empty'])('F70 recovers a confirmed selection after %s with one read', async scenario => {
  const fetch = vi.fn()
  if (scenario === 'lost-response') fetch.mockRejectedValueOnce(new Error('connection closed'))
  else fetch.mockResolvedValueOnce(scenario === '503' ? Response.json({ code: 'switch_failed' }, { status: 503 })
    : scenario === 'invalid' ? new Response('<html>')
    : scenario === 'mismatch' ? Response.json({ companyId: 'old' }) : new Response(null, { status: 204 }))
  fetch.mockResolvedValueOnce(Response.json({ companyId: 'target' }))
  vi.stubGlobal('fetch', fetch)
  try {
    const pending = vi.fn()
    const open = createWorkspaceSwitch(selectWorkspaceCompany, pending)
    expect(await open('target')).toEqual({})
    expect(await open('other')).toBeNull()
    expect(pending.mock.calls).toEqual([['target']])
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenNthCalledWith(1, '/agency/clients/switch', expect.objectContaining({ method: 'POST' }))
    expect(fetch).toHaveBeenNthCalledWith(2, '/api/company/selection', expect.objectContaining({
      method: 'GET', mode: 'same-origin', redirect: 'error', cache: 'no-store',
    }))
    expect(fetch.mock.calls[1][1].body).toBeUndefined()
    expect(fetch.mock.calls[1][1].signal).not.toBe(fetch.mock.calls[0][1].signal)
  } finally { vi.unstubAllGlobals() }
})

it.each(['wrong', 'missing', 'invalid', 'status', 'timeout'])('F70 releases rows with an unconfirmed outcome after %s on GET', async scenario => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ code: 'switch_failed' }, { status: 503 }))
  let release!: () => void
  const reading = new Promise<void>(resolve => { release = resolve })
  const controller = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout')
    .mockReturnValueOnce(new AbortController().signal)
    .mockReturnValueOnce(controller.signal)
  fetch.mockImplementationOnce(async (_url: string, options: RequestInit) => {
    release()
    if (scenario === 'timeout') return {
      status: 200, json: () => new Promise((_resolve, reject) => {
        options.signal?.throwIfAborted()
        options.signal?.addEventListener('abort', () => reject(new Error('timeout')), { once: true })
      }),
    }
    if (scenario === 'invalid') return new Response('unavailable')
    if (scenario === 'status') return Response.json({ companyId: 'target' }, { status: 503 })
    return Response.json({ companyId: scenario === 'wrong' ? 'other' : null })
  })
  fetch.mockResolvedValueOnce(Response.json({ companyId: 'other' }))
  vi.stubGlobal('fetch', fetch)
  try {
    const pending = vi.fn()
    const open = createWorkspaceSwitch(selectWorkspaceCompany, pending)
    const attempt = open('target')
    await reading
    expect(await open('other')).toBeNull()
    if (scenario === 'timeout') controller.abort()
    const result = await attempt
    expect(result?.unconfirmed).toBe(true)
    expect(result?.error).toMatch(/Kontrollera aktivt företag/)
    expect(pending.mock.calls).toEqual([['target'], [null]])
    expect(fetch.mock.calls.map(([, options]) => options.method)).toEqual(['POST', 'GET'])
    expect(await open('other')).toEqual({})
    expect(fetch.mock.calls.map(([, options]) => options.method)).toEqual(['POST', 'GET', 'POST'])
  } finally {
    timeout.mockRestore()
    vi.unstubAllGlobals()
  }
})
