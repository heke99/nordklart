import { afterEach, describe, expect, it, vi } from 'vitest'
import { readSkv } from '../read-service'

afterEach(() => { vi.restoreAllMocks() })

describe('Skatteverket dashboard reads', () => {
  it.each([
    [503, { code: 'EXTENSION_DISABLED' }, 'disabled'],
    [503, {}, 'unavailable'],
    [401, {}, 'unauthorized'],
    [403, {}, 'forbidden'],
    [200, { connected: true }, 'unavailable'],
    [200, { error: 'Offline' }, 'unavailable'],
  ] as const)('maps %s %o to %s', async (status, body, error) => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce(Response.json(body, { status }))
    expect(await readSkv('status')).toEqual({ data: null, error })
  })

  it('distinguishes a missing connection from a timeout and permits a fresh GET', async () => {
    const fetch = vi.spyOn(global, 'fetch').mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
      .mockResolvedValueOnce(Response.json({ connected: false, environment: 'test' }))
    expect((await readSkv('status')).error).toBe('unavailable')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
    expect(await readSkv('status')).toEqual({ error: null, data: { connected: false, environment: 'test' } })
  })

  it('allows local transactions even if the live balance is disconnected', async () => {
    const transactions = { data: { booked: [{ id: 'import' }], upcoming: [], overdue: [] } }
    vi.spyOn(global, 'fetch').mockResolvedValueOnce(Response.json({}, { status: 401 }))
      .mockResolvedValueOnce(Response.json(transactions))
    expect((await readSkv('skattekonto/saldo')).error).toBe('unauthorized')
    expect(await readSkv('skattekonto/transaktioner')).toEqual({ data: transactions, error: null })
  })

  it('distinguishes a truncated response from a valid empty result', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValueOnce(Response.json({ data: { booked: [] } }))
      .mockResolvedValueOnce(Response.json({ data: { booked: [], upcoming: [], overdue: [] } }))
    expect((await readSkv('skattekonto/transaktioner')).error).toBe('unavailable')
    expect((await readSkv('skattekonto/transaktioner')).error).toBeNull()
  })
})
