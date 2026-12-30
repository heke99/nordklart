import JSZip from 'jszip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockRequest, emptyRouteParams } from '@/tests/helpers'
import { requireAuth } from '@/lib/auth/require-auth'
import { GET as customers } from '@/app/api/reports/ar-ledger/route'
import { GET as suppliers } from '@/app/api/reports/supplier-ledger/route'
import { GET as customerXlsx } from '@/app/api/reports/ar-ledger/xlsx/route'
import { GET as supplierXlsx } from '@/app/api/reports/supplier-ledger/xlsx/route'

vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: vi.fn() }))
vi.mock('@/lib/company/context', () => ({ getActiveCompanyId: async () => 'company-1' }))
const mocks = vi.hoisted(() => ({ ledger: vi.fn(), reconcile: vi.fn() }))
vi.mock('@/lib/reports/ar-ledger', () => ({ generateARLedger: mocks.ledger }))
vi.mock('@/lib/reports/supplier-ledger', () => ({ generateSupplierLedger: mocks.ledger }))
vi.mock('@/lib/reports/ar-reconciliation', () => ({ generateARReconciliation: mocks.reconcile }))
vi.mock('@/lib/reports/supplier-reconciliation', () => ({ generateReconciliation: mocks.reconcile }))

const supabase = { from(table: string) {
  return {
    select() { return this }, eq() { return this },
    async single() {
      return { data: table === 'fiscal_periods'
        ? { period_start: '2023-07-01', period_end: '2024-06-30' }
        : { company_name: 'Prov AB' }, error: null }
    },
  }
} }
const ledger = {
  entries: [{
    customer_name: 'Kund', supplier_name: 'Leverantör', invoices: [], current: 1325.35, days_1_30: 0,
    days_31_60: 0, days_61_90: 0, days_90_plus: 0, total_outstanding: 1325.35,
  }],
  unconverted_fx_count: 0,
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAuth).mockResolvedValue({ user: { id: 'user' }, supabase } as never)
  mocks.ledger.mockResolvedValue(ledger)
  mocks.reconcile.mockImplementation(async (_db, _company, _period, day) => ({ as_of_date: day ?? '2024-06-30' }))
})
for (const [name, report, xlsx] of [
  ['ar-ledger', customers, customerXlsx], ['supplier-ledger', suppliers, supplierXlsx],
] as const) {
  describe(name, () => {
    const req = (file: boolean, day?: string) =>
      createMockRequest('/api/reports/' + name + (file ? '/xlsx' : ''), {
        searchParams: { period_id: 'period', ...(day ? { as_of_date: day } : {}) },
      })
    it.each([undefined, '2024-03-31'])('matches report and XLSX for %s', async date => {
      const expected = date ?? '2024-06-30'
      const result = await report(req(false, date), emptyRouteParams())
      expect(result.status).toBe(200)
      expect((await result.json()).data.reconciliation.as_of_date).toBe(expected)
      expect(mocks.reconcile).toHaveBeenCalledWith(supabase, 'company-1', 'period', date)
      const download = await xlsx(req(true, date), emptyRouteParams())
      expect(download.status).toBe(200)
      expect(mocks.ledger).toHaveBeenCalledTimes(2)
      for (const call of mocks.ledger.mock.calls) expect(call).toEqual([supabase, 'company-1', expected])
      const workbook = await JSZip.loadAsync(await download.arrayBuffer())
      const sheet = await workbook.file('xl/worksheets/sheet1.xml')!.async('string')
      expect(sheet).toContain('<v>1325.35</v>')
    })
    it('rejects invalid dates and missing exchange rates before download', async () => {
      expect((await xlsx(req(true, '2023-06-30'), emptyRouteParams())).status).toBe(400)
      expect((await report(req(false, '2024-02-31'), emptyRouteParams())).status).toBe(400)
      expect(mocks.ledger).not.toHaveBeenCalled()
      mocks.ledger.mockResolvedValueOnce({ ...ledger, unconverted_fx_count: 1 })
      expect((await xlsx(req(true), emptyRouteParams())).status).toBe(409)
    })
  })
}
