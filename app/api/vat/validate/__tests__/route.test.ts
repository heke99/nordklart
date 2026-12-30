import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createQueuedMockSupabase, createMockRequest, parseJsonResponse, emptyRouteParams } from '@/tests/helpers'

// Mock Supabase
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}))

vi.mock('@/lib/company/context', () => ({
  requireCompanyId: vi.fn().mockResolvedValue('company-1'),
  getActiveCompanyId: vi.fn().mockResolvedValue('company-1'),
}))

// Mock VIES client
const mockValidateVatNumber = vi.fn()
vi.mock('@/lib/vat/vies-client', () => ({
  validateVatNumber: (...args: unknown[]) => mockValidateVatNumber(...args),
}))

import { createClient } from '@/lib/supabase/server'
import { POST } from '../route'

const mockCreateClient = vi.mocked(createClient)

describe('POST /api/vat/validate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 401 when not authenticated', async () => {
    const { supabase } = createQueuedMockSupabase()
    supabase.auth.getUser.mockResolvedValue({
      data: { user: null },
      error: { message: 'Not authenticated' },
    })
    mockCreateClient.mockResolvedValue(supabase as never)

    const req = createMockRequest('/api/vat/validate', {
      method: 'POST',
      body: { vat_number: 'DE123456789' },
    })

    const res = await POST(req, emptyRouteParams())
    const { status, body } = await parseJsonResponse(res)

    expect(status).toBe(401)
    expect(body).toEqual({ error: 'Unauthorized' })
  })

  it('returns 400 when vat_number is missing', async () => {
    const { supabase } = createQueuedMockSupabase()
    supabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
      error: null,
    })
    mockCreateClient.mockResolvedValue(supabase as never)

    const req = createMockRequest('/api/vat/validate', {
      method: 'POST',
      body: {},
    })

    const res = await POST(req, emptyRouteParams())
    const { status } = await parseJsonResponse(res)

    expect(status).toBe(400)
  })

  it('returns 400 when vat_number is too short', async () => {
    const { supabase } = createQueuedMockSupabase()
    supabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
      error: null,
    })
    mockCreateClient.mockResolvedValue(supabase as never)

    const req = createMockRequest('/api/vat/validate', {
      method: 'POST',
      body: { vat_number: 'DE' },
    })

    const res = await POST(req, emptyRouteParams())
    const { status } = await parseJsonResponse(res)

    expect(status).toBe(400)
  })

  it('returns valid result from VIES', async () => {
    const { supabase } = createQueuedMockSupabase()
    supabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
      error: null,
    })
    mockCreateClient.mockResolvedValue(supabase as never)
    mockValidateVatNumber.mockResolvedValueOnce({
      valid: true,
      name: 'Test GmbH',
      address: 'Berlin',
      country_code: 'DE',
      vat_number: 'DE123456789',
    })

    const req = createMockRequest('/api/vat/validate', {
      method: 'POST',
      body: { vat_number: 'DE123456789' },
    })

    const res = await POST(req, emptyRouteParams())
    const { status, body } = await parseJsonResponse(res)

    expect(status).toBe(200)
    expect(body).toEqual({
      valid: true,
      name: 'Test GmbH',
      address: 'Berlin',
      country_code: 'DE',
      vat_number: 'DE123456789',
    })
  })

  it('returns invalid result from VIES', async () => {
    const { supabase } = createQueuedMockSupabase()
    supabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
      error: null,
    })
    mockCreateClient.mockResolvedValue(supabase as never)
    mockValidateVatNumber.mockResolvedValueOnce({
      valid: false,
      country_code: 'DE',
      vat_number: 'DE000000000',
    })

    const req = createMockRequest('/api/vat/validate', {
      method: 'POST',
      body: { vat_number: 'DE000000000' },
    })

    const res = await POST(req, emptyRouteParams())
    const { status, body } = await parseJsonResponse(res)

    expect(status).toBe(200)
    expect(body).toMatchObject({ valid: false })
  })

  it('updates customer when customer_id provided and valid', async () => {
    const { supabase, enqueueFor } = createQueuedMockSupabase()
    enqueueFor('customers', { data: { vat_number: null } })
    enqueueFor('customers', { data: { vat_number: 'DE123456789', vat_number_validated: true } })
    supabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
      error: null,
    })
    mockCreateClient.mockResolvedValue(supabase as never)
    mockValidateVatNumber.mockResolvedValueOnce({
      valid: true,
      name: 'Test GmbH',
      country_code: 'DE',
      vat_number: 'DE123456789',
    })

    const req = createMockRequest('/api/vat/validate', {
      method: 'POST',
      body: {
        vat_number: 'DE123456789',
        customer_id: '550e8400-e29b-41d4-a716-446655440000',
      },
    })

    const res = await POST(req, emptyRouteParams())
    const { status, body } = await parseJsonResponse(res)

    expect(status).toBe(200)
    expect(body).toMatchObject({ valid: true })
  })

  it.each([
    { reply: { data: null }, status: 409 },
    { reply: { error: { message: 'write failed' } }, status: 500 },
    { reply: { data: { vat_number: 'DE123456789', vat_number_validated: false } }, status: 500 },
  ])('does not report successful validation on failed persistence ($status)', async ({ reply, status }) => {
    const { supabase, enqueueFor } = createQueuedMockSupabase()
    enqueueFor('customers', { data: { vat_number: 'DK10000000' } })
    enqueueFor('customers', reply)
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null })
    mockCreateClient.mockResolvedValue(supabase as never)
    mockValidateVatNumber.mockResolvedValueOnce({ valid: true, vat_number: 'DE123456789' })
    const response = await POST(createMockRequest('/api/vat/validate', {
      method: 'POST',
      body: { vat_number: 'DE123456789', customer_id: '550e8400-e29b-41d4-a716-446655440000' },
    }), emptyRouteParams())
    expect(response.status).toBe(status)
    expect(await response.json()).not.toHaveProperty('valid', true)
  })

  it('does not update customer when validation fails', async () => {
    const { supabase, enqueueFor } = createQueuedMockSupabase()
    enqueueFor('customers', { data: { vat_number: 'DK10000000' } })
    supabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
      error: null,
    })
    mockCreateClient.mockResolvedValue(supabase as never)
    mockValidateVatNumber.mockResolvedValueOnce({
      valid: false,
      error: 'Invalid VAT number format',
    })

    const req = createMockRequest('/api/vat/validate', {
      method: 'POST',
      body: {
        vat_number: 'DE12345',
        customer_id: '550e8400-e29b-41d4-a716-446655440000',
      },
    })

    const res = await POST(req, emptyRouteParams())
    const { status, body } = await parseJsonResponse(res)

    expect(status).toBe(200)
    expect(body).toMatchObject({ valid: false })
  })

  it('handles VIES service error gracefully', async () => {
    const { supabase } = createQueuedMockSupabase()
    supabase.auth.getUser.mockResolvedValue({
      data: { user: { id: 'user-1' } },
      error: null,
    })
    mockCreateClient.mockResolvedValue(supabase as never)
    mockValidateVatNumber.mockResolvedValueOnce({
      valid: false,
      error: 'Could not verify VAT number. Service temporarily unavailable.',
    })

    const req = createMockRequest('/api/vat/validate', {
      method: 'POST',
      body: { vat_number: 'DE123456789' },
    })

    const res = await POST(req, emptyRouteParams())
    const { status, body } = await parseJsonResponse(res)

    expect(status).toBe(200)
    expect(body).toMatchObject({ valid: false, error: expect.stringContaining('unavailable') })
  })
})

describe('VIES recheck of an existing customer', () => {
  it.each([
    { stored: 'DE123456789', error: undefined, saved: false, status: 200, writes: 1 },
    { stored: 'DE123456789', error: undefined, saved: true, status: 500, writes: 1 },
    { stored: 'DE123456789', error: undefined, saved: null, status: 409, writes: 1 },
    { stored: 'DE123456789', error: 'offline', saved: false, status: 200, writes: 0 },
    { stored: 'DE000000000', error: undefined, saved: false, status: 200, writes: 0 },
  ])('reconciles a negative result only for the same number %j', async ({ stored, error, saved, status, writes }) => {
    const { supabase, enqueueFor } = createQueuedMockSupabase()
    enqueueFor('customers', { data: { vat_number: stored, vat_number_validated_at: '2026-01-01T00:00:00Z' } })
    enqueueFor('customers', { data: saved === null ? null : { vat_number: stored, vat_number_validated: saved } })
    supabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null })
    mockCreateClient.mockResolvedValue(supabase as never)
    mockValidateVatNumber.mockResolvedValueOnce({ valid: false, vat_number: 'DE123456789', error })
    const response = await POST(createMockRequest('/api/vat/validate', {
      method: 'POST', body: { vat_number: 'DE123456789', customer_id: '550e8400-e29b-41d4-a716-446655440000' },
    }), emptyRouteParams())
    expect(response.status).toBe(status)
    expect(supabase.from.mock.calls.filter(([table]) => table === 'customers')).toHaveLength(1 + writes)
  })
})
