import { expect, it, vi } from 'vitest'
import { createFiscalYearFromCompanyCardAction } from '../actions'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({ rpc }) }))
vi.mock('@/lib/auth/platform', () => ({
  requirePlatformAdmin: async () => {
    const db = { from: () => db, select: () => db, eq: () => db, maybeSingle: async () => ({ data: { id: 'one' } }) }
    return { user: { id: 'actor' }, supabase: db }
  },
}))

it('preserves the Next redirect for both successful and rejected years', async () => {
  const form = new FormData()
  form.set('company_id', 'one')
  form.set('name', '2025')
  form.set('period_start', '2025-01-01')
  form.set('period_end', '2025-12-31')
  rpc.mockResolvedValueOnce({ data: { name: '2025' } })
  await expect(createFiscalYearFromCompanyCardAction(form)).rejects.toMatchObject({
    digest: expect.stringContaining('/platform/companies/one?notice='),
  })
  rpc.mockResolvedValueOnce({ error: { message: 'Overlap' } })
  await expect(createFiscalYearFromCompanyCardAction(form)).rejects.toMatchObject({
    digest: expect.stringContaining('/platform/companies/one?error=Overlap'),
  })
})
