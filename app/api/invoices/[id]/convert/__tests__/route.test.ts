import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  createMockRequest,
  createMockRouteParams,
  parseJsonResponse,
  createQueuedMockSupabase,
} from '@/tests/helpers'
import { eventBus } from '@/lib/events'

const { supabase: mockSupabase, enqueue, reset } = createQueuedMockSupabase()
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => Promise.resolve(mockSupabase),
}))

vi.mock('@/lib/init', () => ({
  ensureInitialized: vi.fn(),
}))

vi.mock('@/lib/company/context', () => ({
  // The route is wrapped in withRouteContext now, which resolves the
  // active company through getActiveCompanyId() rather than
  // requireCompanyId(). Both are mocked so the file keeps working
  // whichever the code under test reaches for.
  requireCompanyId: vi.fn().mockResolvedValue('company-1'),
  getActiveCompanyId: vi.fn().mockResolvedValue('company-1'),
}))

vi.mock('@/lib/auth/require-write', () => ({
  requireWritePermission: vi.fn().mockResolvedValue({ ok: true }),
}))

import { POST } from '../route'

describe('POST /api/invoices/[id]/convert', () => {
  const mockUser = { id: 'user-1', email: 'test@test.se' }

  const baseProforma = {
    id: 'pf-1',
    document_type: 'proforma',
    status: 'draft',
    customer_id: 'customer-1',
    updated_at: '2026-03-03T11:00:00Z',
    customer: { id: 'customer-1', customer_type: 'swedish_business' },
    due_date: '2026-06-15',
    currency: 'SEK',
    exchange_rate: null,
    exchange_rate_date: null,
    subtotal: 10000,
    subtotal_sek: null,
    vat_amount: 2500,
    vat_amount_sek: null,
    total: 12500,
    total_sek: null,
    vat_treatment: 'standard_25',
    vat_rate: 25,
    moms_ruta: '10',
    reverse_charge_text: null,
    your_reference: null,
    our_reference: null,
    notes: null,
    items: [
      {
        sort_order: 0,
        description: 'Konsultation',
        quantity: 10,
        unit: 'tim',
        unit_price: 1000,
        line_total: 10000, vat_rate: 25, vat_amount: 2500,
      },
    ],
  }

  beforeEach(() => {
    vi.clearAllMocks()
    reset()
    eventBus.clear()
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: mockUser } })
  })

  it('returns 401 when not authenticated', async () => {
    mockSupabase.auth.getUser.mockResolvedValue({ data: { user: null } })

    const response = await POST(
      createMockRequest('/api/invoices/pf-1/convert', { method: 'POST' }),
      createMockRouteParams({ id: 'pf-1' })
    )
    const { status } = await parseJsonResponse(response)

    expect(status).toBe(401)
  })

  it('returns 404 when proforma not found', async () => {
    enqueue({ data: null, error: { message: 'not found' } })

    const response = await POST(
      createMockRequest('/api/invoices/pf-1/convert', { method: 'POST' }),
      createMockRouteParams({ id: 'pf-1' })
    )
    const { status } = await parseJsonResponse(response)

    expect(status).toBe(404)
  })

  it('returns 400 when invoice is not a proforma', async () => {
    enqueue({ data: { ...baseProforma, document_type: 'invoice' }, error: null })

    const response = await POST(
      createMockRequest('/api/invoices/pf-1/convert', { method: 'POST' }),
      createMockRouteParams({ id: 'pf-1' })
    )
    const { status } = await parseJsonResponse(response)

    expect(status).toBe(400)
  })

  it.each(['items insert failed', 'cancel failed', 'number allocation failed'])(
    'reports transaction failure without issuing separate writes: %s', async message => {
      enqueue({ data: baseProforma, error: null })
      enqueue({ data: { vat_registered: true }, error: null })
      enqueue({ data: null, error: { message } })
      const response = await POST(
        createMockRequest('/api/invoices/pf-1/convert', { method: 'POST' }),
        createMockRouteParams({ id: 'pf-1' })
      )
      expect(response.status).toBe(500)
      expect(mockSupabase.rpc).toHaveBeenCalledTimes(1)
    }
  )

  it('refuses inconsistent line VAT before any write', async () => {
    enqueue({ data: { ...baseProforma, items: [{ ...baseProforma.items[0], vat_amount: 0 }] }, error: null })
    enqueue({ data: { vat_registered: true }, error: null })
    const response = await POST(
      createMockRequest('/api/invoices/pf-1/convert', { method: 'POST' }),
      createMockRouteParams({ id: 'pf-1' })
    )
    expect(response.status).toBe(409)
    expect(mockSupabase.rpc).not.toHaveBeenCalled()
  })

  it('converts and numbers the validated source in one transaction', async () => {
    enqueue({ data: baseProforma, error: null })
    enqueue({ data: { vat_registered: true }, error: null })
    enqueue({ data: 'inv-1', error: null })
    enqueue({
      data: { id: 'inv-1', invoice_number: 'F-2026005', items: [] },
      error: null,
    })

    const response = await POST(
      createMockRequest('/api/invoices/pf-1/convert', { method: 'POST' }),
      createMockRouteParams({ id: 'pf-1' })
    )
    const { status, body } = await parseJsonResponse<{ data: { invoice_number: string } }>(response)

    expect(status).toBe(200)
    expect(body.data.invoice_number).toBe('F-2026005')
    expect(mockSupabase.rpc).toHaveBeenCalledWith(
      'convert_proforma_invoice',
      expect.objectContaining({
        p_company_id: 'company-1',
        p_proforma_id: 'pf-1',
      })
    )
  })
})
