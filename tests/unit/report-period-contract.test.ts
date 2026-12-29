import { describe, expect, it, vi } from 'vitest'
import { createMockRequest, emptyRouteParams } from '@/tests/helpers'
import { GET as vat } from '@/app/api/reports/vat-declaration/route'
import { GET as xlsx } from '@/app/api/reports/vat-declaration/xlsx/route'
import { GET as ps } from '@/app/api/reports/periodisk-sammanstallning/route'
import { GET as csv } from '@/app/api/reports/periodisk-sammanstallning/csv/route'

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user' } } }) },
    from: () => ({
      select() { return this }, eq() { return this }, single: async () => ({ data: {} }),
      or() { return this }, in() { return this }, gte() { return this }, lte() { return this },
      order() { return this }, range: async () => ({ data: [{ account_number: '3107', credit_amount: 2000, debit_amount: 0 }] }),
      then(resolve: (result: { data: unknown[] }) => void) { resolve({ data: [] }) },
    }),
  }),
}))
vi.mock('@/lib/company/context', () => ({
  requireCompanyId: async () => 'company', getActiveCompanyId: async () => 'company',
}))

for (const [path, get] of [
  ['vat-declaration', vat], ['vat-declaration/xlsx', xlsx],
  ['periodisk-sammanstallning', ps], ['periodisk-sammanstallning/csv', csv],
] as const) {
  describe(path, () => {
    it.each([
      ['monthly', '2025', '2x'], ['monthly', '2025x', '2'], ['monthly', '1999', '2'],
      ['monthly', '2025', '13'], ['quarterly', '2025', '5'], ['yearly', '2025', '2'],
    ])('refuses %s %s %s', async (periodType, year, period) => {
      const req = createMockRequest('/api/reports/' + path, { searchParams: { periodType, year, period } })
      expect((await get(req, emptyRouteParams())).status).toBe(400)
    })
  })
}

it('keeps the warning on screen and stops the workbook for the same month', async () => {
  const searchParams = { periodType: 'monthly', year: '2025', period: '02' }
  const report = await vat(createMockRequest('/api/reports/vat-declaration', { searchParams }), emptyRouteParams())
  expect(report.status).toBe(200)
  expect((await report.json()).data.reconciliation.eu_accounts_to_review).toEqual(['3107'])
  const response = await xlsx(createMockRequest('/api/reports/vat-declaration/xlsx', { searchParams }), emptyRouteParams())
  expect(response.status).toBe(409)
  expect((await response.json()).accounts).toEqual(['3107'])
})
