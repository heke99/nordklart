import { expect, it, vi } from 'vitest'
import { getPublicPricePlan, listPublicPricePlans } from '../public-pricing'

const signals: AbortSignal[] = []
const { read } = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceClient: () => ({
    from: (table: string) => ({
      select: () => ({
        order: () => ({ order: () => ({ abortSignal: (signal: AbortSignal) => {
          signals.push(signal)
          return read(table)
        } }) }),
        eq: (field: string, id: string) => ({ abortSignal: (signal: AbortSignal) => ({
          maybeSingle: () => read(table, field, id, signal),
        }) }),
      }),
    }),
  }),
}))

it('F09 shares a single public catalogue read across a burst but never retains stale prices', async () => {
  read.mockResolvedValueOnce({ data: [{ monthly_price_ex_vat: 100, currency: 'SEK', billing_interval: 'month' }] })
  const results = await Promise.all(Array.from({ length: 50 }, () => listPublicPricePlans()))
  expect(read).toHaveBeenCalledExactlyOnceWith('public_price_plans_v')
  expect(results.every(plans => plans[0].monthly_price_ex_vat === 100)).toBe(true)
  read.mockResolvedValueOnce({ data: [{ monthly_price_ex_vat: 200, currency: 'SEK', billing_interval: 'month' }] })
  expect((await listPublicPricePlans())[0].monthly_price_ex_vat).toBe(200)
  read.mockRejectedValueOnce(new Error('Simulated outage'))
  await expect(listPublicPricePlans()).rejects.toThrow('Simulated outage')
  read.mockResolvedValueOnce({ data: [] })
  expect(await listPublicPricePlans()).toEqual([])
  expect(read).toHaveBeenCalledTimes(4)
})

it('Å1 derives the registration label from the exact published amount, currency and period', async () => {
  read.mockResolvedValueOnce({ data: [
    { monthly_price_ex_vat: '199.50', currency: 'SEK', billing_interval: 'month', price_from_label: 'Från 200 kr/mån' },
    { monthly_price_ex_vat: '349.01', currency: 'EUR', billing_interval: 'year', price_from_label: 'Från 349 kr/år' },
    { monthly_price_ex_vat: 799, currency: 'SEK', billing_interval: 'one_time' },
  ] })
  expect((await listPublicPricePlans()).map(plan => plan.price_from_label.replace(/\s/g, ' ')))
    .toEqual(['Från 199,50 kr/mån', 'Från 349,01 €/år', 'Från 799 kr'])
})

it('Å1 never advertises incomplete prices as free, or compares them with valid amounts', async () => {
  const plan = { monthly_price_ex_vat: 0, currency: 'SEK', billing_interval: 'month' }
  read.mockResolvedValueOnce({ data: [
    { ...plan, currency: 'kronor' }, { ...plan, billing_interval: '' },
    { ...plan, monthly_price_ex_vat: null }, { ...plan, monthly_price_ex_vat: ' ' }, plan,
  ] })
  expect((await listPublicPricePlans()).map(row => row.monthly_price_ex_vat)).toEqual([0])
})

it('F09 releases 50 visitors after a stuck read, ignoring a delayed result during recovery', async () => {
  vi.useFakeTimers()
  read.mockClear()
  signals.length = 0
  const plans = (price: number) => ({ data: [{ monthly_price_ex_vat: price, currency: 'SEK', billing_interval: 'month' }] })
  let finishOld!: () => void
  let finishNew!: () => void
  read.mockReturnValueOnce(new Promise(resolve => { finishOld = () => resolve(plans(100)) }))
    .mockReturnValueOnce(new Promise(resolve => { finishNew = () => resolve(plans(200)) }))
  try {
    const seen: number[] = []
    const calls = Array.from({ length: 50 }, () => listPublicPricePlans().then(rows => seen.push(rows.length)))
    await vi.advanceTimersByTimeAsync(3100)
    expect.soft(seen).toEqual(Array(50).fill(0))
    expect.soft(signals[0]?.aborted).toBe(true)
    const fresh = listPublicPricePlans()
    finishOld()
    await Promise.all(calls)
    const concurrent = listPublicPricePlans()
    finishNew()
    const result = await Promise.all([fresh, concurrent])
    expect(result.map(rows => rows[0].monthly_price_ex_vat)).toEqual([200, 200])
    expect(read).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

it('Å1 distinguishes unavailable registration prices from unpublished plans and recovers', async () => {
  vi.useFakeTimers()
  try {
    read.mockClear().mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce({ data: null })
    const stuck = getPublicPricePlan('version')
    await vi.advanceTimersByTimeAsync(3100)
    expect(await stuck).toEqual({ ok: false })
    expect(read).toHaveBeenCalledWith('public_price_plans_v', 'plan_version_id', 'version', expect.any(AbortSignal))
    expect(read.mock.calls[0][3].aborted).toBe(true)
    expect(await getPublicPricePlan('version')).toEqual({ ok: true, plan: null })
  } finally {
    vi.useRealTimers()
  }
})
