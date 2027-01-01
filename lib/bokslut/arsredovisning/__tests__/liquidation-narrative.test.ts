import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import { GET, POST } from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/narrative/route'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('server-only', () => ({}))
vi.mock('@/lib/platform/entitlements', () => ({}))
vi.mock('@/lib/api/with-route-context', () => ({ withRouteContext: (_key: string, handler: unknown) => handler }))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({ rpc }) }))

function fixture(source: string, locked = false) {
  rpc.mockResolvedValue({ data: [{ allowed: true, access_source: source }] })
  const writes: Record<string, unknown>[] = []
  const row: Record<string, unknown> = { in_liquidation: null }
  const supabase = createClient('http://127.0.0.1:58431', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input))
        const table = url.pathname.split('/').at(-1)
        if (table === 'fiscal_periods') return Response.json([{ id: 'period', ledger_locked: true, period_start: '2025-01-01', period_end: '2025-12-31' }])
        if (table === 'annual_report_projects') return Response.json([{ annual_report_locked: locked }])
        if (table === 'arsredovisning_narrative_confirmations') {
          return new Response(null, { status: init?.method === 'HEAD' ? 200 : 201, headers: { 'content-range': '*/0' } })
        }
        if (table !== 'arsredovisning_narratives') throw new Error('Unexpected request')
        const write = init?.method === 'POST'
        if (write) {
          const payload = JSON.parse(String(init.body))
          writes.push(payload)
          Object.assign(row, payload)
        }
        const selected = url.searchParams.get('select')?.split(',') ?? []
        const fields = Object.fromEntries(Object.entries(row).filter(([key]) => selected.includes(key)))
        return Response.json(write ? fields : [fields])
      },
    },
  })
  const call = (body?: object) => {
    const handler = (body ? POST : GET) as unknown as (...args: unknown[]) => Promise<Response>
    return handler(new Request('http://local.invalid/', body ? {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    } : {}), { supabase, companyId: 'company', user: { id: 'user' }, log: { error: vi.fn(), warn: vi.fn() } },
    { params: Promise.resolve({ id: 'period' }) })
  }
  return { call, writes }
}

it.each(['one_time_purchase', 'feature_entitlement'])('Å4 persists explicit liquidation answers and clears them for %s', async source => {
  const { call, writes } = fixture(source)
  expect((await (await call()).json()).data).toEqual({ in_liquidation: null })
  for (const in_liquidation of [false, true, null]) {
    const response = await call({ in_liquidation })
    expect(response.status).toBe(200)
    expect((await response.json()).data.in_liquidation).toBe(in_liquidation)
    expect(writes.at(-1)).toMatchObject({ company_id: 'company', fiscal_period_id: 'period', in_liquidation })
    expect(rpc).toHaveBeenLastCalledWith('resolve_year_end_period_capability_for_user', expect.objectContaining({ p_require_write: true }))
    await call({ agm_date: null })
    expect(writes.at(-1)).not.toHaveProperty('in_liquidation')
    expect((await (await call()).json()).data.in_liquidation).toBe(in_liquidation)
  }
})

it('Å4 rejects non-boolean liquidation answers and changes to a locked report', async () => {
  const { call, writes } = fixture('feature_entitlement')
  for (const in_liquidation of ['false', 0, '']) expect((await call({ in_liquidation })).status).toBe(400)
  expect(writes).toEqual([])
  const locked = fixture('one_time_purchase', true)
  expect((await locked.call({ in_liquidation: false })).status).toBe(422)
  expect(locked.writes).toEqual([])
})

it.each(['one_time_purchase', 'feature_entitlement'])('Å4 clears stale parent details on no for %s', async source => {
  const { call, writes } = fixture(source)
  const details = {
    parent_company_name: 'Holding AB', parent_company_org_number: '556855-4884', parent_company_city: 'Lund',
  }
  const empty = { parent_company_name: null, parent_company_org_number: null, parent_company_city: null }
  for (const hasConsolidatingParent of [true, false]) {
    const framework_assessment = {
      periodStart: '2025-01-01', periodEnd: '2025-12-31', groupRole: 'subsidiary', hasConsolidatingParent,
    }
    const response = await call({ report_framework: 'k2', framework_assessment, ...details })
    expect(response.status).toBe(200)
    expect(writes.at(-1)).toMatchObject({ framework_assessment, ...(hasConsolidatingParent ? details : empty) })
  }
  await call({ description: 'Ny text' })
  for (const key of ['framework_assessment', ...Object.keys(details)]) {
    expect(writes.at(-1)).not.toHaveProperty(key)
  }
  await call({ ...details })
  expect((await (await call()).json()).data).toMatchObject(empty)
})

it.each(['one_time_purchase', 'feature_entitlement'])('requires a valid certificate role before saving for %s', async source => {
  const { call, writes } = fixture(source)
  expect((await call({ certificate_signer_role: 'Revisor' })).status).toBe(400)
  expect(writes).toEqual([])
  for (const role of ['Styrelseledamot', 'Styrelseordförande', 'VD', 'Verkställande direktör', null]) {
    expect((await call({ certificate_signer_role: role })).status).toBe(200)
    expect(writes.at(-1)).toMatchObject({ certificate_signer_role: role })
  }
})
