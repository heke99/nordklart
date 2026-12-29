import { describe, it, expect } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createQueuedMockSupabase } from '@/tests/helpers'
import { CreateSupplierInvoiceSchema } from '@/lib/api/schemas'
import { expensePeriodFields, supplierAccrualError } from '../supplier-registration'

const invoice = {
  supplier_id: '550e8400-e29b-41d4-a716-446655440000',
  supplier_invoice_number: 'F104',
  invoice_date: '2026-03-26',
  due_date: '2026-04-25',
}
const line = {
  description: 'Avtal', account_number: '6110', amount: 240, vat_rate: 0.25,
  accrual_period_start: '2026-04-01', accrual_period_end: '2026-06-30',
}

describe('F104 supplier invoice period validation', () => {
  it('retains the service period and supplies the same default as the journal', () => {
    const body = CreateSupplierInvoiceSchema.parse({ ...invoice, items: [line] })
    expect(expensePeriodFields(body.items[0])).toEqual({
      accrual_period_start: '2026-04-01', accrual_period_end: '2026-06-30', accrual_balance_account: '1790',
    })
  })

  it.each([
    { accrual_period_end: null }, { accrual_period_end: '2026-04-31' }, { accrual_period_end: '2026-04-30' },
    { accrual_period_end: '2036-06-30' }, { accrual_balance_account: '2970' },
    { account_number: '1930' }, { amount: 0.02 }, { amount: -240 },
  ])('does not silently drop invalid periods %o', patch => {
    expect(CreateSupplierInvoiceSchema.safeParse({ ...invoice, items: [{ ...line, ...patch }] }).success).toBe(false)
  })

  it('rejects unsupported accounting combinations before registration', async () => {
    const { supabase, enqueue } = createQueuedMockSupabase()
    const db = supabase as unknown as SupabaseClient
    const input = { items: [line] }
    enqueue({ data: { accounting_method: 'cash' } })
    enqueue({ data: { accounting_method: 'cash' } })
    enqueue({ data: { accounting_method: 'accrual', vat_deduction_percent: 60 } })
    await expect(supplierAccrualError(db, 'co', { ...input, reverse_charge: true })).resolves.toMatch(/omvänd moms/)
    await expect(supplierAccrualError(db, 'co', input)).resolves.toMatch(/kontantmetoden/)
    await expect(supplierAccrualError(db, 'co', { ...input, paid_with_private_funds: true })).resolves.toBeNull()
    await expect(supplierAccrualError(db, 'co', input)).resolves.toMatch(/avdragsrätt/)
  })
})
