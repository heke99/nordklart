import { createClient } from '@supabase/supabase-js'
import { afterEach, expect, it, vi } from 'vitest'
import DashboardPage from '../page'

const mocks = vi.hoisted(() => ({ session: vi.fn(), settings: vi.fn() }))
vi.mock('@/lib/supabase/dashboard-session', () => ({
  dashboardSession: mocks.session,
  dashboardSettings: mocks.settings,
  dashboardCompany: async () => ({ companyId: 'company' }),
}))
vi.mock('@/components/dashboard/DashboardContent', () => ({ default: () => null }))
vi.mock('@/components/dashboard/SessionUnavailable', () => ({ SessionUnavailable: () => null }))
vi.mock('@/lib/sandbox/ensure-agent', () => ({ ensureSandboxAgentProfile: vi.fn() }))

afterEach(() => vi.useRealTimers())

function setup(mode: 'normal' | 'first-month' | 'empty-month' | 'credit-month' | 'empty' | 'period-error' | 'sums-error' = 'normal',
  posted: 'none' | 'many' | 'error' = 'none', presence: string | null = null, banks: unknown[] = []) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-03-31T22:30:00Z')) // April 1 in Stockholm
  const period = {
    id: 'period', company_id: 'company', period_start: mode === 'first-month' ? '2026-04-01' : '2025-07-01',
    period_end: '2026-06-30', opening_balance_entry_id: 'opening',
  }
  const reads: string[] = []
  const activityRpc = vi.fn((_method: string | undefined, _params: Record<string, string>) =>
    Response.json({ code: 'PGRST202' }, { status: 404 }))
  const activityReads: unknown[] = []
  const presenceReads: unknown[] = []
  const suggestionReads: unknown[] = []
  const windows: Record<string, unknown>[] = []
  let releasePeriod: () => void
  let releaseSettings: () => void
  const periodGate = new Promise<void>(resolve => { releasePeriod = resolve })
  const settingsGate = new Promise<void>(resolve => { releaseSettings = resolve })
  const supabase = createClient('http://127.0.0.1:58431', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input))
        const table = url.pathname.split('/').at(-1)!
        reads.push(table)
        if (table === 'dashboard_activity') return activityRpc(init?.method, Object.fromEntries(url.searchParams))
        if (table === 'transactions' && url.searchParams.has('or')) {
          suggestionReads.push({
            ...Object.fromEntries(url.searchParams), method: init?.method, prefer: new Headers(init?.headers).get('prefer'),
          })
          return Response.json([], { headers: { 'Content-Range': '*/0' } })
        }
        if (init?.method === 'HEAD') return new Response(null, { headers: { 'Content-Range': '*/0' } })
        if (table === 'bank_connections') return Response.json(banks)
        if (['customers', 'invoices', 'receipts', 'transactions', 'sie_imports', 'skatteverket_connections_v'].includes(table)
          && !url.searchParams.has('journal_entry_id') && !url.searchParams.has('document_type')) {
          const prefer = new Headers(init?.headers).get('prefer') ?? ''
          presenceReads.push({ table, ...Object.fromEntries(url.searchParams), count: prefer.includes('count='), method: init?.method })
          if (presence === 'error') return Response.json({ message: 'unavailable' }, { status: 403 })
          if (presence !== table) return Response.json([], { headers: { 'Content-Range': '*/0' } })
          return Response.json([{ company_id: 'company' }], { headers: { 'Content-Range': '0-0/100000' } })
        }
        if (table === 'invoices' && url.searchParams.has('document_type')) {
          return Response.json([], { headers: { 'Content-Range': '*/0' } })
        }
        if (table === 'journal_entries') {
          const prefer = new Headers(init?.headers).get('prefer') ?? ''
          activityReads.push({ ...Object.fromEntries(url.searchParams), count: prefer.includes('count='), method: init?.method })
          if (posted === 'error') return Response.json({ message: 'unavailable' }, { status: 403 })
          const entries = posted === 'many' ? [{ id: 'one' }] : []
          return Response.json(entries, { headers: { 'Content-Range': entries.length ? '0-0/100000' : '*/0' } })
        }
        if (table === 'fiscal_periods') {
          if (url.searchParams.has('id')) return Response.json(period)
          await periodGate
          if (mode === 'period-error') return Response.json({ message: 'period' }, { status: 400 })
          return Response.json(mode === 'empty' ? [] : [period])
        }
        if (table === 'account_period_sums') {
          const args = JSON.parse(String(init?.body))
          windows.push(args)
          if (mode === 'sums-error') return Response.json({ message: 'sums' }, { status: 400 })
          const month = args.p_from_date === '2026-04-01' || mode === 'first-month'
          if (month && mode === 'empty-month') return Response.json([], { headers: { 'Content-Range': '*/0' } })
          if (month && mode === 'credit-month') return Response.json([
            { account_number: '5010', debit: 0, credit: 28.75 },
          ], { headers: { 'Content-Range': '0-0/1' } })
          return Response.json([
            { account_number: '3001', debit: 0, credit: month ? 100 : 850 },
            { account_number: '5010', debit: 40.25, credit: 0 },
            { account_number: '8310', debit: 0, credit: 1.25 },
            { account_number: '8999', debit: 0, credit: 950 },
          ], { headers: { 'Content-Range': '0-3/4' } })
        }
        return Response.json([])
      },
    },
  })
  mocks.session.mockResolvedValue({ user: { id: 'user' }, supabase })
  mocks.settings.mockImplementation(async () => { await settingsGate; return null })
  return { reads, windows, activityRpc, activityReads, presenceReads, suggestionReads, periodReady: () => releasePeriod(), settingsReady: () => releaseSettings() }
}

const emptyActivity = {
  customers: false, invoices: false, receipts: false, transactions: false,
  posted: false, sie_imports: false, skatteverket: false,
}

it.each([null, ...Object.keys(emptyActivity)])('F70 uses one scoped activity read for %s', async key => {
  const db = setup('empty')
  db.activityRpc.mockReturnValueOnce(Response.json(key ? { ...emptyActivity, [key]: true } : emptyActivity))
  db.periodReady()
  db.settingsReady()
  const { props } = await DashboardPage()
  expect(db.activityRpc).toHaveBeenCalledExactlyOnceWith('GET', { p_company_id: 'company' })
  expect(db.activityReads).toEqual([])
  expect(db.presenceReads).toEqual([])
  expect(props.isEmptyWorkspace).toBe(key === null || key === 'skatteverket')
  expect(props.onboardingProgress).toEqual({
    hasCustomers: key === 'customers', hasInvoices: key === 'invoices', hasBankConnected: false,
    hasSIEImport: key === 'sie_imports', hasSkatteverketConnected: key === 'skatteverket',
  })
})

it.each([
  ['partial', { customers: true }, 200],
  ['false string', { ...emptyActivity, customers: 'false' }, 200],
  ['null flag', { ...emptyActivity, posted: null }, 200],
  ['array', [emptyActivity], 200],
  ['null', null, 200],
  ['error', { message: 'activity unavailable' }, 403],
] as const)('F70 falls back to all seven scoped reads on %s without mixing sources', async (_name, body, status) => {
  const db = setup('empty', 'many', 'sie_imports')
  db.activityRpc.mockReturnValueOnce(Response.json(body, { status }))
  db.periodReady()
  db.settingsReady()
  const { props } = await DashboardPage()
  expect(db.activityRpc).toHaveBeenCalledOnce()
  expect(db.activityReads).toHaveLength(1)
  expect(db.presenceReads).toHaveLength(6)
  expect(props.isEmptyWorkspace).toBe(false)
  expect(props.onboardingProgress).toMatchObject({ hasCustomers: false, hasSIEImport: true })
})

it('F70 reads the five latest suggestions and the exact badge in a single request, including zero', async () => {
  const db = setup('empty')
  db.periodReady()
  db.settingsReady()
  const { props } = await DashboardPage()
  expect(props.worklist.counts.suggested_match).toBe(0)
  expect(props.suggestedMatches).toEqual([])
  expect(db.suggestionReads).toEqual([{
    method: 'GET', prefer: 'count=exact', company_id: 'eq.company', is_business: 'is.null', is_ignored: 'eq.false',
    or: '(potential_invoice_id.not.is.null,potential_supplier_invoice_id.not.is.null)',
    select: 'id,date,description,amount,currency,potential_invoice_id,potential_supplier_invoice_id',
    order: 'date.desc', limit: '5',
  }])
})

it.each(['none', 'many', 'error'] as const)('F70 checks for posted activity without counting the ledger (%s)', async posted => {
  const db = setup('empty', posted)
  db.periodReady()
  db.settingsReady()
  const { props } = await DashboardPage()
  expect(props.isEmptyWorkspace).toBe(posted !== 'many')
  expect(db.activityReads).toEqual([{
    method: 'GET', select: 'id', company_id: 'eq.company', status: 'eq.posted', limit: '1', count: false,
  }])
})

it('F70 starts independent reads before the fiscal period returns and completes reports while settings wait', async () => {
  const db = setup()
  const rendering = DashboardPage()
  // Drain ready tasks only. Neither ordering assertion relies on elapsed time.
  await new Promise(resolve => setImmediate(resolve))
  const early = db.reads.slice()
  db.periodReady()
  await new Promise(resolve => setImmediate(resolve))
  const reports = db.windows.slice()
  db.settingsReady()
  const { props: { summary } } = await rendering
  expect(early).toEqual(expect.arrayContaining(['fiscal_periods', 'dashboard_activity', 'customers', 'bank_connections', 'deadlines']))
  // Only YTD and MTD. No roll-forward of prior months into an unused opening balance.
  expect(reports).toHaveLength(2)
  expect(reports).toContainEqual(expect.objectContaining({
    p_company_id: 'company', p_fiscal_period_id: 'period', p_exclude_entry_id: 'opening',
    p_from_date: null, p_to_date: '2026-04-01',
  }))
  expect(reports).toContainEqual(expect.objectContaining({
    p_company_id: 'company', p_fiscal_period_id: 'period', p_exclude_entry_id: 'opening',
    p_from_date: '2026-04-01', p_to_date: '2026-04-01',
  }))
  expect(summary).toMatchObject({
    fiscalYearStart: '2025-07-01', dataErrors: {},
    ytd: { income: 850, expenses: 39, net: 811 },
    mtd: { income: 100, expenses: 39, net: 61 },
  })
})

it('F70 does not carry earlier balances into an empty month or load a second chart', async () => {
  const db = setup('empty-month')
  db.periodReady()
  db.settingsReady()
  const { props: { summary } } = await DashboardPage()
  expect(summary.ytd).toEqual({ income: 850, expenses: 39, net: 811 })
  expect(summary.mtd).toEqual({ income: 0, expenses: 0, net: 0 })
  expect(summary.dataErrors).toEqual({})
  expect(db.windows).toHaveLength(2)
  expect(db.reads.filter(name => name === 'chart_of_accounts')).toHaveLength(1)
})

it('F70 preserves a real credit to expenses when normalizing zero', async () => {
  const db = setup('credit-month')
  db.periodReady()
  db.settingsReady()
  const { props: { summary } } = await DashboardPage()
  expect(summary.mtd).toEqual({ income: 0, expenses: -28.75, net: 28.75 })
})

it('F17 reads one report when the month and fiscal year have the same window', async () => {
  const db = setup('first-month')
  db.periodReady()
  db.settingsReady()
  const { props: { summary } } = await DashboardPage()
  expect(summary.ytd).toEqual({ income: 100, expenses: 39, net: 61 })
  expect(summary.mtd).toEqual(summary.ytd)
  expect(db.windows).toHaveLength(1)
  expect(db.reads.filter(name => name === 'chart_of_accounts')).toHaveLength(1)
})

it.each([
  ['empty', undefined],
  ['period-error', 'Räkenskapsåret kunde inte läsas'],
  ['sums-error', 'Resultatet kunde inte laddas'],
] as const)('keeps %s distinct in the dashboard summary', async (mode, message) => {
  const db = setup(mode)
  db.periodReady()
  db.settingsReady()
  const { props: { summary } } = await DashboardPage()
  expect(summary.dataErrors.result).toBe(message)
  expect(summary.ytd).toEqual({ income: 0, expenses: 0, net: 0 })
  expect(summary.mtd).toEqual(summary.ytd)
  if (mode !== 'sums-error') expect(db.windows).toHaveLength(0)
})

it.each(['customers', 'invoices', 'receipts', 'transactions', 'sie_imports', 'skatteverket_connections_v', 'error', null])(
  'F70 checks presence without counting every company row for %s', async table => {
    const db = setup('empty', 'none', table)
    db.periodReady()
    db.settingsReady()
    const { props } = await DashboardPage()
    expect(props.isEmptyWorkspace).toBe(!table || table === 'error' || table === 'skatteverket_connections_v')
    expect(props.onboardingProgress).toEqual({
      hasCustomers: table === 'customers', hasInvoices: table === 'invoices', hasBankConnected: false,
      hasSIEImport: table === 'sie_imports', hasSkatteverketConnected: table === 'skatteverket_connections_v',
    })
    expect(db.presenceReads).toHaveLength(6)
    for (const name of ['customers', 'invoices', 'receipts', 'transactions', 'sie_imports', 'skatteverket_connections_v']) {
      expect(db.presenceReads).toContainEqual({
        table: name, method: 'GET', select: 'company_id', company_id: 'eq.company', limit: '1', count: false,
        ...(name === 'sie_imports' && { status: 'eq.completed' }),
      })
    }
  })

async function bankSummary(...accounts: unknown[]) {
  const db = setup('empty', 'none', null, accounts.map(account => ({ accounts_data: [account] })))
  db.periodReady()
  db.settingsReady()
  return (await DashboardPage()).props.summary
}

it.each([
  { uid: 'two', currency: 'EUR', balance: 50 },
  { uid: 'two', balance: 50 },
  { uid: 'two', currency: 'SEK' },
  { uid: 'two', currency: 'SEK', balance: '12x' },
])('does not present a partial or mixed bank total as SEK (%j)', async account => {
  const summary = await bankSummary({ uid: 'one', currency: 'SEK', balance: 100 }, account)
  expect(summary.bankBalance).toBeNull()
  expect(summary.dataErrors.bank).toBeTruthy()
})

it('compares reconnect timestamps by instant, excludes disabled accounts and sums in öre', async () => {
  const summary = await bankSummary(
    { iban: 'se 01', currency: 'SEK', balance: 80, balance_updated_at: '2026-03-31T23:00:00+02:00' },
    { iban: 'SE01', currency: 'SEK', balance: 0.1, balance_updated_at: '2026-03-31T22:00:00Z' },
    { uid: 'two', currency: 'SEK', balance: 0.2, balance_updated_at: '2026-03-28T22:00:00Z' },
    { uid: 'other', currency: 'EUR', balance: 500, enabled: false },
  )
  expect(summary.bankBalance).toBe(0.3)
  expect(summary.bankBalanceStale).toBe(true)
  expect(summary.dataErrors.bank).toBeUndefined()
  expect((await bankSummary({ uid: 'one', currency: 'SEK', balance: 0 })).bankBalance).toBe(0)
})

it('F70 shares one period and one account chart per render and reads both again on reload', async () => {
  const db = setup()
  db.periodReady()
  db.settingsReady()
  for (const n of [1, 2]) {
    const { props: { summary } } = await DashboardPage()
    expect(summary.ytd.net).toBe(811)
    expect(summary.mtd.net).toBe(61)
    expect(db.reads.filter(name => name === 'fiscal_periods')).toHaveLength(n)
    expect(db.reads.filter(name => name === 'chart_of_accounts')).toHaveLength(n)
  }
})
