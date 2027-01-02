import { expect, it, vi } from 'vitest'
import { POST } from '@/app/api/bookkeeping/fiscal-periods/[id]/tax-declaration/route'

vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_key: string, handler: unknown) => handler,
}))
vi.mock('@/lib/year-end/access', () => ({ requireYearEndAccess: async () => ({ allowed: true }) }))
vi.mock('@/lib/reports/ink2/ink2-engine', () => ({}))
vi.mock('@/lib/reports/ne-bilaga/ne-engine', () => ({}))
const previous = vi.hoisted(() => [] as object[])
vi.mock('@/lib/tax-declaration/adjustments', () => ({
  listTaxDeclarationAdjustments: async () => previous,
}))

const positive = { form: 'INK2', field_code: '7132', amount: 80000 }
const negative = { form: 'INK2', field_code: '7133', amount: 0 }
const costs = { form: 'INK2S', field_code: '8022', amount: 100000 }

async function submit(adjustments: object[], declaration_type = 'INK2') {
  const rpc = vi.fn().mockResolvedValue({ data: 'project', error: null })
  const request = new Request('https://example.invalid/', {
    method: 'POST', body: JSON.stringify({ declaration_type, adjustments }),
  })
  const ctx = { user: { id: 'user' }, companyId: 'company', supabase: { rpc } }
  const route = POST as unknown as (req: Request, context: typeof ctx, route: unknown) => Promise<Response>
  const response = await route(request, ctx, { params: Promise.resolve({ id: 'period' }) })
  return { status: response.status, rpc }
}

it('T8 sends one project update with the two bases and a separate cost', async () => {
  const { status, rpc } = await submit([positive, negative, costs])
  expect(status).toBe(200)
  expect(rpc).toHaveBeenCalledTimes(1)
  expect(rpc).toHaveBeenCalledWith('save_tax_declaration', expect.objectContaining({
    p_type: 'INK2', p_period_id: 'period',
    p_adjustments: [positive, negative, costs].map(row => expect.objectContaining({
      ...row, approved: true, requires_review: false, source: 'user_input',
    })),
  }))
})
it('T2 does not implicitly approve a pending adjustment', async () => {
  const { rpc } = await submit([{ ...costs, requires_review: true }])
  expect(rpc.mock.calls[0][1].p_adjustments[0]).toMatchObject({ approved: false, requires_review: true })
})
it('T8 rejects overlapping values, misplaced fields, incorrect signs and fractional SEK', async () => {
  for (const rows of [[positive, { ...negative, amount: 1 }], [positive, positive], [costs, costs],
    [{...positive, form:'INK2S'}], [{...costs, amount:-1}], [{...negative, amount:1.5}]]) {
    const { status, rpc } = await submit(rows)
    expect(status).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
  }
  expect((await submit([positive], 'NE')).status).toBe(400)
})

it('checks 4.14 reductions against new and retained adjustments', async () => {
  const prior = {form:'INK2S',field_code:'7763',amount:10000}
  const permanent = {form:'INK2S',field_code:'7671',amount:8000}
  const restricted = {form:'INK2S',field_code:'7672',amount:2000}
  expect((await submit([prior, permanent, restricted])).status).toBe(200)
  expect((await submit([prior, {...permanent, amount:11000}])).status).toBe(400)
  previous.push(...[prior, permanent, restricted].map(row => ({...row,source:'user_input'})))
  try {
    expect((await submit([restricted])).status).toBe(200)
    for (const change of [{...prior,amount:9999}, {...restricted,amount:2001}]) {
      const result = await submit([change])
      expect(result.status).toBe(400)
      expect(result.rpc).not.toHaveBeenCalled()
    }
  } finally { previous.length = 0 }
})
