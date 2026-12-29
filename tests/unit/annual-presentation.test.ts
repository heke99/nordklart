import { beforeEach, expect, it, vi } from 'vitest'
import { POST as compare } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/comparatives/route'
import { POST as reclassify, DELETE as revoke } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/reclassifications/route'
import { buildK2FormalReportModel } from '@/lib/bokslut/formal-report/k2-model'

const state = vi.hoisted(() => ({
  difference: 0,
  failRead: false,
  rpc: vi.fn(),
  update: vi.fn(),
  allocated: 0,
  locked: false,
  missing: false,
}))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: unknown) => handler,
}))
vi.mock('@/lib/year-end/access', () => ({ requireYearEndAccess: async () => ({ allowed: true }) }))
vi.mock('@/lib/supabase/server', () => ({
  createServiceClient: () => ({ rpc: state.rpc, from: () => ({ update: state.update }) }),
}))
vi.mock('@/lib/reports/trial-balance', () => ({
  generateTrialBalance: async () => ({
    rows: [{ account_number: '2611', closing_debit: 20, closing_credit: 0 }],
  }),
}))
vi.mock('@/lib/bokslut/arsredovisning/build-data', () => ({
  buildArsredovisningData: async () => ({ formal_report: report() }),
}))

const source = 'd156b23a-9474-4216-9113-bb0272b00c13'
function report() {
  return buildK2FormalReportModel(
    {
      full: [
        {
          account_number: '1930',
          account_name: 'Bank',
          closing_debit: 24980 + state.difference,
          closing_credit: 0,
        },
        { account_number: '2611', account_name: 'Moms', closing_debit: 20, closing_credit: 0 },
        { account_number: '2081', account_name: 'Aktiekapital', closing_debit: 0, closing_credit: 25000 },
      ],
      preClosing: [],
    },
    null,
  )
}
beforeEach(() => {
  vi.clearAllMocks()
  state.difference = 0
  state.failRead = false
  state.rpc.mockResolvedValue({ data: 'saved', error: null })
  state.allocated = 0
  state.locked = false
  state.missing = false
  state.update.mockImplementation(() => ({
    eq() { return this }, is() { return this }, select() { return this },
    maybeSingle: async () => ({ data: { id: source }, error: null }),
  }))
})

async function submit(route: typeof compare | typeof reclassify | typeof revoke, body: object) {
  const request = new Request('https://example.invalid/', { method: route === revoke ? 'DELETE' : 'POST', body: JSON.stringify(body) })
  const ctx = {
    user: { id: 'user' },
    companyId: 'company',
    log: { error: vi.fn() },
    supabase: {
      from(table: string) {
        let id = ''
        const read = async () =>
          table === 'annual_report_projects'
            ? {
                data: state.missing ? null : { id: 'project', annual_report_locked: state.locked },
                error: state.failRead ? new Error('offline') : null,
              }
            : { data: id === source ? { id, name: '2024' } : { id, previous_period_id: source }, error: null }
        return {
          select() {
            return this
          },
          eq(key: string, v: string) {
            if (key === 'id') id = v
            return this
          },
          is: async () => ({ data: state.allocated ? [{id: source, account_number: '2611', amount: state.allocated}] : [] }),
          upsert: async () => ({ error: null }),
          single: read,
          maybeSingle: read,
        }
      },
    },
  }
  const handler = route as unknown as (
    req: Request,
    context: typeof ctx,
    params: unknown,
  ) => Promise<Response>
  return handler(request, ctx, { params: Promise.resolve({ id: '2025' }) })
}

it.each([
  [17.55, 0, 201],
  [20, 0, 201],
  [20.01, 0, 422],
  [17.55, 100, 422],
  [17.555, 0, 400],
])(
  'F77 checks %s SEK at a balance difference of %s before persisting',
  async (amount, difference, status) => {
    state.difference = difference
    const response = await submit(reclassify, {
      account_number: '2611',
      amount,
      target_concept: 'OvrigaFordringarKortfristiga',
      target_presentation: 'Övriga fordringar',
      reason: 'Verifierad debetpost i momsavstämningen',
    })
    expect(response.status).toBe(status)
    expect(state.rpc).toHaveBeenCalledTimes(status === 201 ? 1 : 0)
  },
)
it.each([
  ['2024', 100.1, 201],
  ['2025', 100.1, 422],
  ['2024', 80, 422],
  ['2024', null, 422],
  ['2024', 100.1, 500],
] as const)(
  'F78 checks the year %s, equity ratio %s and read status before saving (%s)',
  async (year, soliditet_pct, status) => {
    state.failRead = status === 500
    const response = await submit(compare, {
      source_fiscal_period_id: source,
      source_type: 'manually_verified',
      source_label: 'Fastställd handling',
      formal_report_snapshot: report(),
      overview_snapshot: { year, soliditet_pct, net_revenue: 0, result_after_financial: 0 },
    })
    expect(response.status).toBe(status)
    expect(state.rpc).toHaveBeenCalledTimes(status === 201 ? 1 : 0)
  },
)

it('F77 never reallocates the same account debit within a larger concept', async () => {
  state.allocated = 17.55
  const body = { account_number:'2611', target_concept:'OvrigaFordringarKortfristiga',
    target_presentation:'Övriga fordringar', reason:'Avstämt mot huvudboken' }
  expect((await submit(reclassify, {...body,amount:2.46})).status).toBe(422)
  expect(state.rpc).not.toHaveBeenCalled()
  expect((await submit(reclassify, {...body,amount:2.45})).status).toBe(201)
  expect(state.rpc).toHaveBeenCalledWith('add_annual_presentation_change',
    expect.objectContaining({p_expected_ids:[source], p_amount:2.45, p_account_debit:20}))
  state.rpc.mockResolvedValueOnce({data:null,error:null})
  expect((await submit(reclassify, {...body,amount:2.45})).status).toBe(422)
})

it.each([
  ['locked',422], ['missing',404], ['failRead',500], ['valid',200],
] as const)('F77 verifies project before revocation (%s)', async (mode,status) => {
  if (mode !== 'valid') state[mode] = true
  const response = await submit(revoke,{ id:source,reason:'Avstämningen behöver rättas' })
  expect(response.status).toBe(status)
  expect(state.update).toHaveBeenCalledTimes(mode === 'valid' ? 1 : 0)
})

it('F77 measures the revocation reason after removing control characters', async () => {
  expect((await submit(revoke,{id:source,reason:'Kort' + String.fromCharCode(1).repeat(10)})).status).toBe(400)
  expect(state.update).not.toHaveBeenCalled()
})
