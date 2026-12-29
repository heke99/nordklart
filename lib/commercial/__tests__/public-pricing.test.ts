import { expect, it, vi } from 'vitest'
import { listPublicPricePlans } from '../public-pricing'

const { read } = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceClient: () => ({
    from: (table: string) => ({
      select: () => ({ order: () => ({ order: () => read(table) }) }),
    }),
  }),
}))

it('F09 shares a single public catalogue read across a burst but never retains stale prices', async () => {
  read.mockResolvedValueOnce({ data: [{ monthly_price_ex_vat: 100 }] })
  const results = await Promise.all(Array.from({ length: 50 }, () => listPublicPricePlans()))
  expect(read).toHaveBeenCalledExactlyOnceWith('public_price_plans_v')
  expect(results.every(plans => plans[0].monthly_price_ex_vat === 100)).toBe(true)
  read.mockResolvedValueOnce({ data: [{ monthly_price_ex_vat: 200 }] })
  expect((await listPublicPricePlans())[0].monthly_price_ex_vat).toBe(200)
  read.mockRejectedValueOnce(new Error('Simulated outage'))
  await expect(listPublicPricePlans()).rejects.toThrow('Simulated outage')
  read.mockResolvedValueOnce({ data: [] })
  expect(await listPublicPricePlans()).toEqual([])
  expect(read).toHaveBeenCalledTimes(4)
})
