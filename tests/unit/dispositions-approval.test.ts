import type { ExistingFond } from '@/lib/bokslut/reserves/periodiseringsfond-service'
import { test, expect, vi } from 'vitest'
import {
  GET,
  POST,
} from '@/app/api/bookkeeping/fiscal-periods/[id]/bokslutsdispositioner/route'
const adjustments = vi.hoisted(() => [] as { field_code: string; amount: number; requires_review?: boolean }[])
vi.mock('@/lib/tax-declaration/adjustments', () => ({ listTaxDeclarationAdjustments: async () => adjustments }))
const scenario = vi.hoisted(() => ({
  entity: 'aktiebolag',
  funds: [] as ExistingFond[],
  expense: '6072',
  amount: 10000,
  profit: 100000,
}))
vi.mock('@/lib/api/with-route-context', () => ({
  withRouteContext: (_op: string, handler: unknown) => handler,
}))
vi.mock('@/lib/year-end/access', () => ({
  requireYearEndAccess: async () => ({ allowed: true }),
}))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({}) }))
vi.mock('@/lib/company/entity-type', () => ({
  getCompanyEntityType: async () => scenario.entity,
}))
vi.mock('@/lib/core/bookkeeping/year-end-staging', () => ({
  getYearEndRuleset: async () => ({
    version: 'test',
    corporate_tax_rate: 0.206,
    periodiseringsfond_rate: 0.25,
    slp_rate: 0.2426,
    schablonintakt_rate: 0.0196,
  }),
  listStagedYearEndAdjustments: async () => [],
  stageYearEndAdjustments: async (...a: unknown[]) => a[5],
}))
vi.mock('@/lib/bokslut/reserves/periodiseringsfond-service', async (load) => ({
  ...(await load<object>()),
  listExistingPeriodiseringsfonder: async () => scenario.funds,
}))
vi.mock('@/lib/reports/income-statement', () => ({
  generateIncomeStatement: async () => ({ net_result: scenario.profit }),
}))
vi.mock('@/lib/reports/trial-balance', () => ({
  generateTrialBalance: async () => ({
    rows: [
      ['1930', scenario.profit, 0],
      ...scenario.funds.map(f => [f.account_number, 0, f.balance]),
      [scenario.expense, scenario.amount, 0],
      ['3001', 0, scenario.profit + scenario.amount],
    ].map(([account_number, d, c]) => ({
      account_number,
      account_class: Number(String(account_number)[0]),
      period_debit: d,
      period_credit: c,
      closing_debit: d,
      closing_credit: c,
    })),
  }),
}))
const db = {
  from() {
    return this
  },
  select() {
    return this
  },
  eq() {
    return this
  },
  gte() { return this },
  lte() { return this },
  order() { return this },
  limit() { return { data: [], error: null } },
  async single() {
    return {
      data: {
        id: 'p',
        period_start: '2025-01-01',
        period_end: '2025-12-31',
        is_closed: false,
      },
    }
  },
  async maybeSingle() {
    return { data: { accounting_framework: 'k2' } }
  },
}
type Handler = (...args: unknown[]) => Promise<Response>
const args = [
  {
    companyId: 'c',
    user: { id: 'u' },
    log: { child: () => console },
    supabase: db,
  },
  { params: Promise.resolve({ id: 'p' }) },
]
async function compare(expense: string, amount: number) {
  Object.assign(scenario, { expense, amount, profit: 100000 })
  const { data } = await (
    await (GET as unknown as Handler)(null, ...args)
  ).json()
  const items = data.proposals.map((p: { kind: string; amount: number }) =>
    p.kind === 'bolagsskatt'
      ? { kind: p.kind, manualAdjustments: {} }
      : p.kind === 'periodiseringsfond_avsattning'
        ? { kind: p.kind, desiredAmount: p.amount }
        : { kind: p.kind },
  )
  const resp = await (POST as unknown as Handler)(
    new Request('https://example.invalid/', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
    ...args,
  )
  const saved = await resp.json()
  return [
    data.proposals.map((p: { kind: string; amount: number }) => [
      p.kind,
      p.amount,
    ]),
    saved.data.staged.map(
      (s: {
        adjustment_kind: string
        calculation_payload: { proposal: { amount: number } }
      }) => [s.adjustment_kind, s.calculation_payload.proposal.amount],
    ),
  ]
}
async function approve(items: unknown[]) {
  return (POST as unknown as Handler)(new Request('https://example.invalid/', {
    method:'POST', body:JSON.stringify({items}),
  }),...args)
}
test('6072 increases the reserve ceiling, while a smaller selected reserve is respected', async () => {
  const [get, post] = await compare('6072', 10000)
  expect(get).toEqual([
    ['periodiseringsfond_avsattning', 27500],
    ['bolagsskatt', 16995],
  ])
  expect(post).toEqual(get)
  for (const [chosen, exempt, expected, tax] of [[25000,0,25000,17510],[30000,20000,22500,13905]]) {
    const response = await approve([
      {kind:'bolagsskatt',manualAdjustments:{ nonTaxableIncome:exempt }},
      {kind:'periodiseringsfond_avsattning',desiredAmount:chosen},
    ])
    const {data} = await response.json()
    expect(data.staged.map((s:{calculation_payload:{proposal:{amount:number}}})=>s.calculation_payload.proposal.amount))
      .toEqual([expected,tax])
  }
})
test('keeps EF out of the bookable AB disposition path', async () => {
  scenario.entity='enskild_firma'
  try {
    expect((await approve([{kind:'periodiseringsfond_avsattning',desiredAmount:10000}])).status).toBe(422)
  } finally { scenario.entity='aktiebolag' }
})
test('oldest fund first, mandatory reversal and unknown cohort', async () => {
  const older = {account_number:'2121',cohort_year:2021,balance:10000,opening_balance:10000,must_return_this_year:false}
  const newer = {...older,account_number:'2122',cohort_year:2022}
  const reverse = (returns:Record<string,number>)=>approve([{kind:'periodiseringsfond_ateforing',returns}])
  try {
    scenario.funds=[newer,older]
    expect((await reverse({'2122':1000})).status).toBe(422)
    expect((await reverse({'2121':9999,'2122':1000})).status).toBe(422)
    expect((await reverse({'2121':10000,'2122':1000})).status).toBe(200)
    scenario.funds=[{...older,account_number:'2129',cohort_year:2019,must_return_this_year:true}]
    expect((await approve([{kind:'bolagsskatt'}])).status).toBe(422)
    expect((await reverse({'2129':1})).status).toBe(422)
    expect((await reverse({'2129':10000})).status).toBe(200)
    scenario.funds=[{...older,account_number:'2110',cohort_year:null}]
    expect((await reverse({'2110':500})).status).toBe(422)
  } finally { scenario.funds=[] }
})
test('7410, 100 000 kr: pension tax precedes cap', async () => {
  const [get, post] = await compare('7410', 100000)
  expect(get).toEqual(post)
  expect(get.slice(0, 2)).toEqual([
    ['sarskild_loneskatt', 24260],
    ['periodiseringsfond_avsattning', 18935],
  ])
  expect((100000 - 24260) * 0.25).toBe(18935)
})

test('T8 credits costs already booked to 7533', async () => {
  const { calculateSarskildLoneskatt } = await import(
    '@/lib/bokslut/tax-provision/sarskild-loneskatt-calculator'
  )
  const calculate = (slpAlreadyBooked: number) =>
    calculateSarskildLoneskatt(
      db as unknown as Parameters<typeof calculateSarskildLoneskatt>[0],
      'c',
      'p',
      { pensionCostsBooked: 100000, slpAlreadyBooked },
    )
  expect(await calculate(24260)).toBeNull()
  expect((await calculate(20000))?.amount).toBe(4260)
})

test('B2 cannot omit the outstanding pension tax to raise the cap', async () => {
  Object.assign(scenario, { expense: '7410', amount: 100000, profit: 100000 })
  const response = await (POST as unknown as Handler)(
    new Request('https://example.invalid/', {
      method: 'POST',
      body: JSON.stringify({
        items: [{ kind: 'periodiseringsfond_avsattning', desiredAmount: 25000 }],
      }),
    }),
    ...args,
  )
  expect(response.status).toBe(422)
})

test('T8 reviewed basis updates the reserve cap at preview and approval', async () => {
  adjustments.push({ field_code: '7132', amount: 80000 }, { field_code: '8022', amount: 95000 })
  try {
    const [get, post] = await compare('7410',100000)
    expect(get).toEqual(post)
    expect(get.slice(0,2)).toEqual([['sarskild_loneskatt',19408], ['periodiseringsfond_avsattning',20148]])
  } finally { adjustments.length = 0 }
})

test('T8 overbooked SLP produces a reconciliation notice and cannot be staged with a reserve', async () => {
  Object.assign(scenario, { expense: '7533', amount: 25000, profit: 100000 })
  adjustments.push({ field_code: '7132', amount: 100000 })
  try {
    const { data } = await (await (GET as unknown as Handler)(null, ...args)).json()
    expect(data.proposals).toHaveLength(1)
    expect(data.proposals[0]).toMatchObject({ amount: 0, lines: [], computation: { difference: -740 } })
    for (const selected of [false, true]) {
      const items = [...(selected ? [{ kind: 'sarskild_loneskatt' }] : []), { kind: 'periodiseringsfond_avsattning', desiredAmount: 25000 }]
      const response = await (POST as unknown as Handler)(new Request('https://example.invalid/', {
        method: 'POST', body: JSON.stringify({ items }),
      }), ...args)
      expect(response.status).toBe(422)
      expect((await response.json()).error).toContain('740')
    }
  } finally { adjustments.length = 0 }
})

test('edited reserve requires confirmation of recalculated tax before staging', async () => {
  Object.assign(scenario, { expense: '6072', amount: 10000, profit: 100000 })
  const save = (tax:number) => (POST as unknown as Handler)(new Request('https://example.invalid/', {
    method:'POST', body:JSON.stringify({
      items:[{kind:'periodiseringsfond_avsattning',desiredAmount:25000},{kind:'bolagsskatt'}],
      expectedAmounts:{periodiseringsfond_avsattning:25000,bolagsskatt:tax},
    }),
  }),...args)
  const changed = await save(16995)
  expect(changed.status).toBe(409)
  expect((await changed.json()).recalculated).toEqual({periodiseringsfond_avsattning:25000,bolagsskatt:17510})
  expect((await save(17510)).status).toBe(200)
})
