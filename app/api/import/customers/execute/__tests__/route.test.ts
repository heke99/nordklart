import { expect, it, vi } from 'vitest'
import { createXlsxBuffer } from '@/lib/test/create-xlsx-buffer'
import { parseCustomerImportFile } from '@/lib/import/customers/parser'
import { createMockRequest } from '@/tests/helpers'
import { POST } from '../route'

vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/events', () => ({ eventBus: { emit: vi.fn() } }))
vi.mock('@/lib/api/with-route-context', () => ({ withRouteContext: (_key: string, handler: unknown) => handler }))

async function runImport(cells: (string | number)[][], existing: boolean) {
  const { rows } = await parseCustomerImportFile(await createXlsxBuffer(cells, 'Kunder'), 'kunder.xlsx')
  const customer: Record<string, unknown> = existing ? {
    id: 'existing', email: 'lab@example.org', name: 'Lab', country: 'DE',
    default_payment_terms: 45, customer_type: 'eu_business', address_line2: 'C/O Lab',
  } : {}
  const eq = vi.fn().mockReturnThis()
  const write = vi.fn((changes: Record<string, unknown>) => {
    Object.assign(customer, changes)
    return { select: vi.fn().mockReturnThis(), eq, single: async () => ({ data: { ...customer } }) }
  })
  const supabase = { from: () => ({
    select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), eq,
    range: async () => ({ data: existing ? [{ ...customer }] : [] }),
    update: write, insert: write,
  }) }
  const log = { child: vi.fn().mockReturnThis(), info: vi.fn(), error: vi.fn(), warn: vi.fn() }
  const request = createMockRequest('/api/import/customers/execute', {
    method: 'POST', body: { rows, update_duplicates: true },
  })
  const response = await POST(request, { supabase, companyId: 'company', user: { id: 'actor' }, log } as never)
  expect(await response.json()).toMatchObject({ data: {
    success: true, created: existing ? 0 : 1, updated: existing ? 1 : 0,
  } })
  expect(write).toHaveBeenCalledOnce()
  expect(eq).toHaveBeenCalledWith('company_id', 'company')
  if (existing) expect(eq).toHaveBeenCalledWith('id', 'existing')
  return { customer, payload: write.mock.calls[0][0] }
}

it('does not replace existing customer type, country or terms with inferred values for empty cells', async () => {
  const { customer, payload } = await runImport([
    ['Kundtyp', 'Namn', 'E-post', 'Land', 'Betalningsvillkor'],
    ['', 'Nytt namn', 'lab@example.org', '', ''],
  ], true)
  expect(payload).toEqual({ name: 'Nytt namn', email: 'lab@example.org' })
  expect(customer).toMatchObject({ country: 'DE', customer_type: 'eu_business', default_payment_terms: 45 })
})

it('preserves explicit zero days and separates address line 2 from postal code and country', async () => {
  const { customer } = await runImport([
    ['Customer type', 'Customer name', 'Postal code', 'Country', 'Address line 2', 'Email', 'Payment terms'],
    ['Individual', 'Lab', '00100', 'FI', 'Box 2', 'lab@example.org', 0],
  ], true)
  expect(customer).toMatchObject({
    name: 'Lab', postal_code: '00100', country: 'FI', address_line2: 'Box 2',
    customer_type: 'individual', default_payment_terms: 0,
  })
})

it('uses defaults on creation and keeps the country column out of the street address', async () => {
  const { customer } = await runImport([
    ['Name', 'Country', 'Postal code', 'Email'],
    ['Lab', '', '12345', 'lab@example.org'],
  ], false)
  expect(customer).toMatchObject({
    company_id: 'company', user_id: 'actor', country: 'Sweden', postal_code: '12345',
    default_payment_terms: 30, address_line2: null,
  })
  expect(customer).not.toHaveProperty('defaulted_fields')
})
