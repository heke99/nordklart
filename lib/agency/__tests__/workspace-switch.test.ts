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
    .mockResolvedValueOnce(Response.json({ code: 'company_denied' }, { status: 403 }))
    .mockResolvedValueOnce(new Response('<html>'))
    .mockResolvedValueOnce(Response.json({ companyId: 'new' }))
  vi.stubGlobal('fetch', fetch)
  try {
    const open = createWorkspaceSwitch(selectWorkspaceCompany, vi.fn())
    expect((await open('new'))?.error).toMatch(/Försök igen/)
    expect((await open('new'))?.error).toMatch(/inte tillgång/)
    expect((await open('new'))?.error).toMatch(/Försök igen/)
    expect(await open('new')).toEqual({})
    expect(await open('other')).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(4)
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
      return stage === 'headers' ? stalled() : Promise.resolve({ ok: true, json: stalled })
    })
    .mockResolvedValueOnce(Response.json({ companyId: 'target' }))
  vi.stubGlobal('fetch', fetch)
  try {
    const open = createWorkspaceSwitch(selectWorkspaceCompany, pending)
    const attempt = open('target')
    await Promise.resolve()
    controller.abort(new DOMException('timeout', 'TimeoutError'))
    const result = await attempt
    expect(timeout).toHaveBeenCalledWith(45_000)
    expect(result?.error).toMatch(/bekräfta/)
    expect(pending).toHaveBeenLastCalledWith(null)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await open('target')).toEqual({})
  } finally {
    timeout.mockRestore()
    vi.unstubAllGlobals()
  }
})
