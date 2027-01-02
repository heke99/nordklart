import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { EquityEvidenceFields } from "@/app/(dashboard)/bookkeeping/year-end/historical-support/EquityEvidenceFields"
import { beforeEach, expect, it, vi } from 'vitest'
import { POST as support } from '@/app/api/bookkeeping/fiscal-periods/[id]/historical-support/route'
import { POST } from '@/app/api/bookkeeping/fiscal-periods/[id]/historical-support/evidence/route'

const mock = vi.hoisted(() => ({ upload: vi.fn(), rpc: vi.fn(), cleanup: vi.fn(), remove: vi.fn() }))
vi.mock('@/lib/api/with-route-context', () => ({ withRouteContext: (_key: string, handler: unknown) => handler }))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({
  rpc: mock.rpc,
  from: () => ({ delete: () => ({ eq: () => ({ eq: mock.cleanup }) }) }),
  storage: { from: () => ({ remove: mock.remove }) },
}) }))
vi.mock('@/lib/year-end/access', () => ({ requireYearEndAccess: async () => ({ allowed: true }) }))
vi.mock('@/lib/core/documents/document-service', () => ({
  uploadDocument: mock.upload, validateDocumentFile: () => null,
}))

beforeEach(() => {
  vi.clearAllMocks()
  mock.upload.mockResolvedValue({ id: 'attachment', storage_path: 'underlag.pdf' })
  mock.rpc.mockResolvedValue({ data: { id: 'saved' }, error: null })
})

async function submit(changes: Record<string, string | null> = {}) {
  const form = new FormData()
  form.set('file', new File(['test'], 'underlag.pdf', { type: 'application/pdf' }))
  for (const [key, value] of Object.entries({
    category: 'equity', verified_balance: '24000,30', verification_method: 'Avstämning',
    comment: 'Verifierat mot underlag', opening_equity: '25000', increases: '100,55',
    decreases: '1000.20', current_year_result: '-100,05', ...changes,
  })) if (value !== null) form.set(key, value)
  const request = new Request('https://example.invalid/', { method: 'POST', body: form })
  const ctx = { user: { id: 'user' }, companyId: 'company', log: { error: vi.fn() } }
  const route = POST as unknown as (req: Request, context: typeof ctx, params: unknown) => Promise<Response>
  return route(request, ctx, { params: Promise.resolve({ id: 'period' }) })
}

it('records four signed equity amounts with decimal commas and a loss', async () => {
  expect((await submit()).status).toBe(201)
  expect(mock.upload).toHaveBeenCalledOnce()
  expect(mock.rpc).toHaveBeenNthCalledWith(1, 'record_historical_balance_reconciliation', expect.objectContaining({
    p_company_id: 'company', p_fiscal_period_id: 'period', p_document_id: 'attachment',
    p_verified_balance: '24000.30', p_category: 'equity',
    p_details: { opening_equity: '25000', increases: '100.55', decreases: '1000.20', current_year_result: '-100.05' },
  }))
  expect(mock.rpc).toHaveBeenNthCalledWith(2, 'refresh_year_end_historical_workpapers', expect.anything())
})

it.each([
  ['opening_equity', null], ['increases', ''], ['decreases', '-1'], ['increases', '-5'],
  ['current_year_result', 'NaN'], ['current_year_result', '1e2'], ['opening_equity', '0,003'],
  ['verified_balance', '24000,31'], ['verified_balance', '10000000000000000.00'],
] as const)('rejects invalid %s (%s) before uploading anything', async (key, value) => {
  const response = await submit({ [key]: value })
  expect(response.status).toBe(400)
  expect((await response.json()).error.code).toBe('VALIDATION_ERROR')
  expect(mock.upload).not.toHaveBeenCalled()
  expect(mock.rpc).not.toHaveBeenCalled()
})

it('allows negative equity and explicit zero amounts without losing öre', async () => {
  expect((await submit({
    opening_equity: '-9999999999999999,98', increases: '0', decreases: '0', current_year_result: '-0,01',
    verified_balance: '-9999999999999999,99',
  })).status).toBe(201)
  expect(mock.rpc.mock.calls[0][1].p_verified_balance).toBe('-9999999999999999.99')
})

it('still accepts tax evidence without equity fields', async () => {
  expect((await submit({ category: 'tax', opening_equity: null, increases: null, decreases: null, current_year_result: null })).status).toBe(201)
  expect(mock.rpc.mock.calls[0][1]).toMatchObject({ p_details: {}, p_category: 'tax', p_verified_balance: 24000.3 })
})

it('renders all four required fields only for equity, allowing a loss and negative opening balance', () => {
  const render = (category: string) => renderToStaticMarkup(createElement(EquityEvidenceFields, { category }))
  expect(render('ar')).toBe('')
  expect(render('vat')).toBe('')
  const fields = render('equity').match(/<input[^>]*>/g) ?? []
  expect(fields).toHaveLength(4)
  for (const name of ['opening_equity', 'increases', 'decreases', 'current_year_result']) {
    const field = fields.find(tag => tag.includes('name="' + name + '"'))
    expect(field).toContain('required')
    expect(field).toContain('step="0.01"')
    expect(field?.includes('min="0"')).toBe(name === 'increases' || name === 'decreases')
  }
})

it('S1 explains conflicting ledger evidence from PostgREST and removes the failed upload', async () => {
  mock.rpc.mockResolvedValueOnce({ error: {
    code: '23514', message: 'HISTORICAL_BALANCE_RECONCILIATION_DIFFERENCE: verified=25000 ledger=0 difference=25000',
  } })
  const response = await submit()
  expect(response.status).toBe(409)
  expect((await response.json()).error).toMatchObject({
    code: 'HISTORICAL_BALANCE_RECONCILIATION_DIFFERENCE',
    message: expect.stringContaining('stämmer inte med bokföringen'),
  })
  expect(mock.cleanup).toHaveBeenCalledWith('id', 'attachment')
  expect(mock.remove).toHaveBeenCalledWith(['underlag.pdf'])
})

it('S10 explains why profit disposition cannot be saved for a sole trader', async () => {
  mock.rpc.mockResolvedValueOnce({ error: { code: '22023', message: 'YEAR_END_PROFIT_DISPOSITION_AB_ONLY' } })
  const request = new Request('https://example.invalid/', {
    method: 'POST', body: JSON.stringify({ action: 'save_profit_disposition', proposed_dividend: 0 }),
  })
  const ctx = { user: { id: 'user' }, companyId: 'company', log: { error: vi.fn() } }
  const route = support as unknown as (req: Request, context: typeof ctx, params: unknown) => Promise<Response>
  const response = await route(request, ctx, { params: Promise.resolve({ id: 'period' }) })
  expect(response.status).toBe(409)
  expect((await response.json()).error.message).toContain('endast för aktiebolag')
})
