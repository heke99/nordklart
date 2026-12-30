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
