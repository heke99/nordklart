import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET } from '../route'
import { supplierRate } from '@/lib/currency/supplier-rate'

vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: async () => ({ user: { id: 'user' } }) }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: async () => 'company' }))
vi.mock('@/lib/sandbox/guard', () => ({ guardSandbox: async () => null }))

afterEach(() => { vi.restoreAllMocks() })
const get = (date: string, currency = 'EUR') => GET(new Request(`https://example.test/api/currency/rate?date=${date}&currency=${currency}`))

describe('historical rates', () => {
  it.each(['2025-13-40', '2025-02-29', '', '2025-04-31'])('rejects invalid date %s before provider lookup', async date => {
    const fetch = vi.spyOn(global, 'fetch')
    expect((await get(date)).status).toBe(400)
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['EUR', 'GBP', 'NOK', 'DKK', 'USD'])('never returns a fixed %s rate on outage', async currency => {
    vi.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'))
    const res = await get('2025-02-04', currency)
    expect(res.status).toBe(503)
    expect(await res.json()).not.toHaveProperty('data')
  })

  it('distinguishes no observation from outage', async () => {
    vi.spyOn(global, 'fetch').mockImplementation(async () => Response.json([]))
    const res = await get('2025-02-04')
    expect(res.status).toBe(404)
    expect(await res.text()).toContain('FX_NO_OBSERVATION')
  })

  it('identifies the previous published day and rechecks the exact observation on save', async () => {
    vi.spyOn(global, 'fetch').mockImplementation(async url => String(url).includes('2025-02-01/')
      ? Response.json([{ date: '2025-02-07', value: '11.123456' }]) : new Response(null, {status:204}))
    const date = '2025-02-08'
    const res = await get(date)
    expect((await res.json()).data).toEqual({ currency: 'EUR', date: '2025-02-07', requested_date: date, rate: 11.123456, status: 'previous', source: 'riksbanken' })
    const quote = { exchange_rate_source: 'riksbanken', exchange_rate: 11.123456, exchange_rate_date: '2025-02-07' } as const
    const input = { currency: 'EUR', invoice_date: date, ...quote } as const
    expect(await supplierRate(input)).toEqual(quote)
    expect(await supplierRate({ ...input, exchange_rate: 12 })).toBeNull()
    expect(await supplierRate({ ...input, exchange_rate_date: date })).toBeNull()
  })

  it('requires an explicit manual rate during an outage, including for inbox documents', async () => {
    vi.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'))
    const input = { currency: 'USD', invoice_date: '2025-02-04' } as const
    expect(await supplierRate(input)).toBeNull()
    expect(await supplierRate(input, true)).toBeNull()
    expect(await supplierRate({ ...input, exchange_rate: 12 })).toEqual({
      exchange_rate: 12, exchange_rate_source: 'manual', exchange_rate_date: input.invoice_date,
    })
  })
})
