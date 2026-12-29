import { beforeEach, expect, it, vi } from 'vitest'
import { acceptFinancingOffer } from '../service'
import { GET, POST } from '@/app/api/invoices/[id]/financing/route'

const { access, rpc, acceptOffer, book } = vi.hoisted(() => ({ access: vi.fn(), rpc: vi.fn(), acceptOffer: vi.fn(), book: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({
  rpc: (fn: string, args: unknown) => fn === 'resolve_company_access_for_user' ? access(args) : rpc(fn, args),
}) }))
vi.mock('@/lib/api/with-route-context', () => ({ withRouteContext: (_key: string, handler: unknown) => handler }))
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/events/bus', () => ({ eventBus: { emit: vi.fn() } }))
vi.mock('../provider', () => ({ getFinancingReadiness: () => 'sandbox_ready', getFinancingProvider: () => ({ acceptOffer }), FinancingOfferRejected: class extends Error {} }))
vi.mock('../accounting', () => ({ createFinancingPayoutEntry: book }))

const args = { companyId: 'company', applicationId: 'application', userId: 'user' }
function accept(status = 'sent') {
  const rows: Record<string, unknown> = {
    invoice_financing_applications: { id: 'application', status: 'offer_created', provider_reference: 'ref', invoice_id: 'i', requested_amount: 1250.25, recourse: false },
    invoice_financing_offers: { id: 'offer', offered_amount: 1250.25, payout_amount: 1212.74, fee_amount: 37.51, recourse: false },
    invoices: { status, invoice_number: 'F1', total: 1250.25, remaining_amount: 1250.25, currency: 'SEK',
      customer: { org_number: '123', customer_type: 'company' }, due_date: new Date().toISOString().slice(0, 10) },
    company_settings: { accounting_method: 'accrual' },
  }
  return acceptFinancingOffer({
    from(table: string) {
      return { select() { return this }, eq() { return this }, order() { return this }, limit() { return this },
        async maybeSingle() { return { data: rows[table] } } }
    },
  } as never, args)
}

beforeEach(() => {
  access.mockReset().mockResolvedValue({ data: [{ can_write: true }] })
  rpc.mockReset()
  acceptOffer.mockReset()
  book.mockReset()
})

it('F129 no provider call for a stale offer or changed invoice', async () => {
  for (const status of ['paid', 'partially_paid', 'credited']) expect((await accept(status)).ok).toBe(false)
  rpc.mockResolvedValue({ data: 'stale' })
  expect((await accept()).ok).toBe(false)
  expect(acceptOffer).not.toHaveBeenCalled()
  expect(book).not.toHaveBeenCalled()
})

it('F129 a timeout retains the claim for reconciliation', async () => {
  rpc.mockResolvedValueOnce({ data: 'claimed' }).mockResolvedValue({ data: 'stale' })
  acceptOffer.mockRejectedValue(new Error('timeout'))
  expect((await accept()).ok).toBe(false)
  expect((await accept()).ok).toBe(false)
  expect(rpc.mock.calls.map(call => call[0])).toEqual(['claim_financing_offer', 'claim_financing_offer'])
  expect(acceptOffer).toHaveBeenCalledTimes(1)
  expect(book).not.toHaveBeenCalled()
})

it('F128 only confirms the payout when the ledger and the settlement succeeded', async () => {
  rpc.mockResolvedValueOnce({ data: 'claimed' }).mockResolvedValue({ data: 'paid_out' })
  acceptOffer.mockResolvedValue({ providerReference: 'ref', payoutAmount: 1212.74, feeAmount: 37.51, payoutDate: '2026-01-01' })
  book.mockResolvedValue({ id: 'je' })
  expect(await accept()).toMatchObject({ ok: true, journalEntryId: 'je' })
  expect(rpc).toHaveBeenLastCalledWith('resolve_financing_claim', expect.objectContaining({ p_journal_entry_id: 'je' }))
})

it('F138 rejects a string recourse flag without touching the application table', async () => {
  const from = vi.fn()
  const response = await (POST as unknown as (...args: unknown[]) => Promise<Response>)(
    new Request('http://localhost/', { method: 'POST', body: JSON.stringify({ recourse: 'true' }) }),
    { supabase: { from } }, { params: Promise.resolve({ id: 'i' }) })
  expect(response.status).toBe(400)
  expect(from).not.toHaveBeenCalled()
})

it('requires current company write access before claiming a financing offer', async () => {
  access.mockResolvedValueOnce({ data: [{ can_write: false }] }).mockResolvedValueOnce({ error: { code: 'offline' } })
  expect((await accept()).ok).toBe(false)
  expect((await accept()).ok).toBe(false)
  expect(access).toHaveBeenCalledWith({ p_company_id: 'company', p_user_id: 'user' })
  expect(rpc).not.toHaveBeenCalled()
  expect(acceptOffer).not.toHaveBeenCalled()
})

it.each([null, 'inactive'])('F139 does not invite a new application when the provider is %s', async (status) => {
  const supabase = {
    from(table: string) {
      const row = table === 'invoices' ? { id: 'i' }
        : table === 'invoice_financing_providers' && status ? { status } : null
      return {
        select() { return this }, eq() { return this }, order() { return this }, limit() { return this },
        async maybeSingle() { return { data: row } },
      }
    },
  }
  const response = await (GET as unknown as (...args: unknown[]) => Promise<Response>)(
    new Request('http://localhost/'),
    { supabase, companyId: 'company', log: { error: vi.fn() } },
    { params: Promise.resolve({ id: 'i' }) },
  )
  expect(await response.json()).toMatchObject({
    data: { eligible: false, issues: [{ code: 'PROVIDER_NOT_CONFIGURED' }] },
  })
})
