import { beforeEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import DashboardLayout from '@/app/(dashboard)/layout'
import AgencyTeamPage from '@/app/(dashboard)/agency/team/page'

const mocks = vi.hoisted(() => ({
  pathname: '/agency/clients', from: vi.fn(), rpc: vi.fn(), company: vi.fn(), directory: vi.fn(), resolve: vi.fn(),
  settings: vi.fn(), pending: vi.fn(), transactions: vi.fn(), catalog: vi.fn(), check: vi.fn(),
  clientContext: vi.fn(), navigation: vi.fn(), summary: vi.fn(), identity: vi.fn(), seedAgent: vi.fn(),
  nav: vi.fn((_props: unknown, _workspace: string) => 'menu'), members: vi.fn(), context: vi.fn(),
}))
vi.mock('next/headers', () => ({ headers: async () => ({ get: () => mocks.pathname }) }))
vi.mock('next/navigation', () => ({
  redirect: (href: string) => { throw new Error('redirect:' + href) },
  usePathname: () => mocks.pathname,
}))
vi.mock('@/lib/supabase/dashboard-session', () => ({
  dashboardSession: async () => ({ supabase: { from: mocks.from, rpc: mocks.rpc }, user: { id: 'consultant' } }),
  dashboardCompany: mocks.company, dashboardCompanies: mocks.directory, dashboardSettings: mocks.settings,
}))
vi.mock('@/components/agency/InviteStaffDialog', () => ({ InviteStaffDialog: () => 'Bjud in' }))
vi.mock('@/components/agency/PendingStaffInvites', () => ({ PendingStaffInvites: () => null }))
vi.mock('@/lib/agency/memberships', () => ({ agencyMemberships: mocks.members }))
vi.mock('@/lib/access/company', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/access/company')>(), resolveCompanyAccess: mocks.resolve,
}))
vi.mock('@/lib/platform/entitlements', () => ({
  checkFeatureAccess: mocks.check, listCompanyFeatureAccess: mocks.catalog,
}))
vi.mock('@/lib/worklist', () => ({
  countPendingOperations: mocks.pending, countUnbookedTransactions: mocks.transactions,
}))
vi.mock('@/components/dashboard/DashboardNav', async () => {
  const { useCompany } = await import('@/contexts/CompanyContext')
  return { default: function Navigation(props: unknown) {
    const context = useCompany()
    mocks.context(context)
    return mocks.nav(props, context.workspaceType)
  } }
})
vi.mock('@/components/dashboard/CompanyTabSync', () => ({ default: () => null }))
vi.mock('@/components/agent/AgentTrigger', () => ({ default: () => null }))
vi.mock('@/components/dashboard/SandboxBanner', () => ({ SandboxBanner: () => 'Sandlåda' }))
vi.mock('@/lib/sandbox/ensure-agent', () => ({ ensureSandboxAgentProfile: mocks.seedAgent }))
vi.mock('@/components/agent/AgentSheetProvider', () => ({
  AgentSheetProvider: ({ children, identity }: { children: unknown; identity: unknown }) => {
    mocks.identity(identity)
    return children
  },
}))
vi.mock('@/components/dashboard/MainContainer', () => ({ MainContainer: () => null }))
vi.mock('@/components/common/CommandPalette', () => ({ default: () => null }))
vi.mock('@/components/settings/SettingsHotkey', () => ({ SettingsHotkey: () => null }))
vi.mock('@/components/RecaptIdentify', () => ({ RecaptIdentify: () => null }))

const access = { effectiveRole: 'reviewer', canRead: true, canWrite: false }
const company = { companyId: 'company', access: null, workspacePrefs: { active_workspace_type: 'agency' } }
const purchase = {
  id: '06d6faf0-0021-46f8-8c68-aa9075238fa3', fiscal_period_id: '0db3f9b0-2d49-4a3d-8284-08657ddf63cf',
  status: 'paid', paid_at: '2025-01-01T12:00:00+00:00', access_revoked_at: null,
  permanent_access: true, access_starts_at: null, access_expires_at: null,
}
const layout = () => DashboardLayout({ children: 'content', settingsModal: null })
const team = {
  id: '069d2733-99c4-4875-b1e0-f5eb97a1385c', name: 'Testbyrån', created_by: '6afcc939-f4bc-44a9-bdcd-703178e5d81f',
  created_at: '2026-01-01T12:00:00+00:00', updated_at: '2026-12-01T12:00:00+00:00',
}
const userRow = { user_id: 'consultant', full_name: 'Test Konsult', can_manage_platform: true, team_id: team.id, team }
const summary = {
  company_id: 'company', settings: { company_name: 'Valt kundbolag', is_sandbox: false, ore_rounding: true },
  agent: { display_name: 'Hjälp', avatar_id: 'test', verified_at: '2026-01-02T12:00:00+00:00' },
  unbooked: 11, pending: 7,
}
const contextTables = ['team_members', 'teams', 'profiles', 'platform_roles']
const contextReads = () => mocks.from.mock.calls.map(([table]) => table).filter(name => contextTables.includes(name))
const menuCodes = [
  'bookkeeping.core', 'invoicing.core', 'reports.core', 'skatteverket.submissions',
  'year_end.projects', 'bankgiro.application', 'bookkeeping.automation', 'ai.assistant',
]
const features = menuCodes.map(feature_code => ({ feature_code, enabled: feature_code === 'invoicing.core' }))
const navigation = { ...summary, features, purchases: [purchase], pending: 12, unbooked: 23 }
const companyAccess = {
  company_id: 'company', access_source: 'agency', agency_id: 'agency', effective_role: 'reviewer',
  can_read: true, can_write: false, can_review: true,
  can_manage_company: false, can_manage_agency: false, can_manage_platform: false,
}
const workspace = {
  user_id: 'consultant', active_company_id: 'company', active_agency_id: 'agency', active_workspace_type: 'agency',
  company_access: companyAccess,
}
const clientContext = {
  workspace, actor: { ...userRow, can_manage_platform: false }, navigation,
  company: {
    id: 'company', name: 'Kund', entity_type: 'aktiebolag', accounting_framework: 'k3', org_number: '5560000001',
    team_id: team.id, created_by: team.created_by, created_at: team.created_at, updated_at: team.updated_at, archived_at: null,
  },
}
const expired = { ...purchase, permanent_access: false, access_expires_at: '2025-02-01T00:00:00Z' }
const otherPeriod = {
  ...purchase, id: '7a47ea3f-6c0a-40f5-87c2-6cec67341b17', fiscal_period_id: '33adaaa0-12dd-4940-abc0-a5059367ba76',
  status: 'fulfilled', permanent_access: false, access_starts_at: '2025-04-01T00:00:00Z', access_expires_at: '2099-12-31T12:00:00Z',
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.pathname = '/agency/clients'
  // Keep both earlier deployment paths under test when the combined reads are unavailable.
  mocks.clientContext.mockResolvedValue({ data: null, error: { code: 'PGRST202' } })
  mocks.navigation.mockResolvedValue({ data: null, error: { code: 'PGRST202' } })
  mocks.summary.mockResolvedValue({ data: [summary], error: null })
  mocks.rpc.mockImplementation(async (name, args, options) => {
    if (name === 'agency_client_context') return mocks.clientContext(args, options)
    if (name === 'agency_navigation') return mocks.navigation(args, options)
    if (name === 'agency_dashboard_summary') return mocks.summary(args, options)
    return { data: [{ user_id: 'consultant', full_name: null, can_manage_platform: false, team_id: null, team: null }], error: null }
  })
  mocks.company.mockResolvedValue(company)
  mocks.resolve.mockResolvedValue(access)
  mocks.members.mockResolvedValue([{ agency_id: 'agency' }])
  mocks.directory.mockResolvedValue([])
  mocks.settings.mockResolvedValue({ is_sandbox: false })
  mocks.pending.mockResolvedValue(7)
  mocks.transactions.mockResolvedValue(11)
  mocks.catalog.mockResolvedValue([{ feature_code: 'bookkeeping.core', enabled: true }])
  mocks.check.mockResolvedValue({ allowed: false, reason: 'missing_entitlement' })
  mocks.from.mockImplementation((table: string) => {
    const q = {
      select: () => q, eq: () => q, in: () => q, limit: () => q, is: () => q, order: () => q,
      single: () => ({ data: { id: 'company', entity_type: 'aktiebolag', name: 'Kund', accounting_framework: 'k3' } }),
      maybeSingle: () => ({ data: table === 'agency_members' ? { agency_id: 'agency' } : null }),
      data: table === 'one_time_purchases' ? [purchase] : [],
    }
    return q
  })
})

function expectOnlyClientContext() {
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('agency_client_context', { p_feature_codes: menuCodes }, { get: true })
  for (const read of [mocks.company, mocks.resolve, mocks.navigation, mocks.summary, mocks.settings,
    mocks.transactions, mocks.pending, mocks.catalog, mocks.check, mocks.from]) {
    expect(read).not.toHaveBeenCalled()
  }
}

it('F17 starts the client context and agency membership together and reuses the entire result', async () => {
  const snapshot = Promise.withResolvers<unknown>()
  const membership = Promise.withResolvers<unknown>()
  mocks.clientContext.mockReturnValueOnce(snapshot.promise)
  mocks.members.mockReturnValueOnce(membership.promise)
  const rendering = layout()
  await new Promise(resolve => setImmediate(resolve))
  const concurrent = mocks.members.mock.calls.length === 1 && mocks.clientContext.mock.calls.length === 1 &&
    mocks.directory.mock.calls.length === 1
  membership.resolve([{ agency_id: 'agency' }])
  snapshot.resolve({ data: [clientContext], error: null })
  renderToStaticMarkup(await rendering)
  expect(concurrent).toBe(true)
  expectOnlyClientContext()
  expect(mocks.members).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'consultant')
  expect(mocks.directory).toHaveBeenCalledOnce()
  expect(mocks.context.mock.calls[0][0]).toMatchObject({
    company: { ...clientContext.company, name: 'Valt kundbolag' },
    canWrite: false, role: 'member', team, isTeamMember: true, agencyId: 'agency', canManagePlatform: false,
  })
  expect(mocks.nav.mock.calls[0]).toEqual([
    expect.objectContaining({ userName: 'Test Konsult', companyName: 'Valt kundbolag', pendingOperationsCount: 12,
      uncategorizedTransactionCount: 23, enabledFeatures: ['invoicing.core'], hasYearEndAccess: true }),
    'agency',
  ])
  expect(mocks.identity).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Hjälp', avatarId: 'test' }))
})

it.each([false, true])('F17 uses the subscription with an expired purchase (year-end enabled=%s)', async enabled => {
  const codes = features.map(f => f.feature_code === 'year_end.projects' ? { ...f, enabled } : f)
  mocks.clientContext.mockResolvedValueOnce({ data: [{
    ...clientContext, navigation: { ...navigation, features: codes, purchases: [expired], settings: null, agent: null },
  }], error: null })
  renderToStaticMarkup(await layout())
  expectOnlyClientContext()
  expect(mocks.nav.mock.calls[0][0]).toMatchObject({ companyName: 'Kund', hasYearEndAccess: enabled })
})

it.each(['PGRST202', '42883', 'empty'])('F17 retains the earlier company and menu lookups for %s', async code => {
  mocks.clientContext.mockResolvedValueOnce(code === 'empty' ? { data: [], error: null } : { data: null, error: { code } })
  mocks.navigation.mockResolvedValueOnce({ data: [navigation], error: null })
  renderToStaticMarkup(await layout())
  expect(mocks.clientContext).toHaveBeenCalledExactlyOnceWith({ p_feature_codes: menuCodes }, { get: true })
  expect(mocks.clientContext).toHaveBeenCalledBefore(mocks.company)
  expect(mocks.company).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'consultant')
  expect(mocks.rpc).toHaveBeenCalledWith('dashboard_user_context', {}, { get: true })
  expect(mocks.from).toHaveBeenCalledWith('companies')
  expect(mocks.resolve).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'company')
  expect(mocks.members).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'consultant')
  expect(mocks.navigation).toHaveBeenCalledExactlyOnceWith({ p_company_id: 'company', p_feature_codes: menuCodes }, { get: true })
  expect(mocks.nav.mock.calls[0][0]).toMatchObject({ companyName: 'Valt kundbolag', hasYearEndAccess: true })
})

it.each([
  ['transport', null], ['database', [clientContext]], ['null', null], ['duplicates', [clientContext, clientContext]],
  ['wrong actor', [{ ...clientContext, actor: { ...clientContext.actor, user_id: 'other' } }]],
  ['wrong workspace user', [{ ...clientContext, workspace: { ...workspace, user_id: 'other' } }]],
  ['same foreign user', [{ ...clientContext, workspace: { ...workspace, user_id: 'other' }, actor: { ...userRow, user_id: 'other' } }]],
  ['team mismatch', [{ ...clientContext, actor: { ...userRow, team_id: team.created_by } }]],
  ['wrong company', [{ ...clientContext, company: { ...clientContext.company, id: 'other' } }]],
  ['wrong selection', [{ ...clientContext, workspace: { ...workspace, active_company_id: 'other' } }]],
  ['missing company', [{ ...clientContext, company: null }]],
  ['unknown entity', [{ ...clientContext, company: { ...clientContext.company, entity_type: 'unknown' } }]],
  ['no access row', [{ ...clientContext, workspace: { ...workspace, company_access: null } }]],
  ...Object.entries({
    company_id: 'other', can_read: false, can_write: 'false', can_review: null, can_manage_company: 1,
    can_manage_agency: undefined, can_manage_platform: 'true', access_source: 'unknown', effective_role: 'unknown',
  }).map(([key, value]) => [key, [{ ...clientContext, workspace: {
    ...workspace, company_access: { ...companyAccess, [key]: value },
  } }]] as const),
  ['wrong menu company', [{ ...clientContext, navigation: { ...navigation, company_id: 'other' } }]],
  ['repeated feature', [{ ...clientContext, navigation: { ...navigation, features: [...features, features[0]] } }]],
  ['unrequested feature', [{ ...clientContext, navigation: { ...navigation, features: [{ feature_code: 'bank.automation', enabled: true }] } }]],
  ['invalid purchase', [{ ...clientContext, navigation: { ...navigation, purchases: [{ ...purchase, fiscal_period_id: 'wrong' }] } }]],
] as const)('F17 stops an invalid client context before using any separate company reads (%s)', async (reason, data) => {
  if (reason === 'transport') mocks.clientContext.mockRejectedValueOnce(new Error('fetch failed'))
  else mocks.clientContext.mockResolvedValueOnce({ data, error: reason === 'database' ? { code: '57014' } : null })
  expect(renderToStaticMarkup(await layout())).toContain('Inloggningstjänsten')
  expectOnlyClientContext()
  expect(mocks.context).not.toHaveBeenCalled()
  expect(mocks.nav).not.toHaveBeenCalled()
})

it('F17/F70 starts one user GET alongside the active company and skips the four user tables', async () => {
  mocks.pathname = '/platform'
  const selected = Promise.withResolvers<typeof company>()
  const account = Promise.withResolvers<{ data: typeof userRow[]; error: null }>()
  mocks.company.mockReturnValueOnce(selected.promise)
  mocks.rpc.mockReturnValueOnce(account.promise)
  const rendering = layout()
  await new Promise(resolve => setImmediate(resolve))
  const inParallel = mocks.company.mock.calls.length === 1 && mocks.rpc.mock.calls.length === 1
  selected.resolve(company)
  account.resolve({ data: [userRow], error: null })
  renderToStaticMarkup(await rendering)
  expect(inParallel).toBe(true)
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('dashboard_user_context', {}, { get: true })
  expect(contextReads()).toEqual([])
  expect(mocks.context).toHaveBeenCalledWith(expect.objectContaining({ team, isTeamMember: true, canManagePlatform: true }))
  expect(mocks.nav.mock.calls.at(-1)).toEqual([expect.objectContaining({ userName: 'Test Konsult' }), 'platform'])
})

it.each([null, team.id])('F17 preserves a nullable team for team_id %s and does not grant a platform menu', async teamId => {
  mocks.pathname = '/platform'
  mocks.rpc.mockResolvedValueOnce({ data: [{ ...userRow, full_name: null, team_id: teamId, team: null, can_manage_platform: false }], error: null })
  renderToStaticMarkup(await layout())
  expect(contextReads()).toEqual([])
  expect(mocks.context).toHaveBeenCalledWith(expect.objectContaining({ team: null, isTeamMember: teamId !== null, canManagePlatform: false }))
  expect(mocks.nav.mock.calls.at(-1)).toEqual([expect.objectContaining({ userName: null }), 'company'])
})

it.each([
  ['missing', []], ['duplicate', [userRow, userRow]], ['wrong user', [{ ...userRow, user_id: 'other' }]],
  ['invalid name', [{ ...userRow, full_name: 123 }]], ['invalid role flag', [{ ...userRow, can_manage_platform: 'false' }]],
  ['mismatched team', [{ ...userRow, team_id: team.created_by }]], ['team without membership', [{ ...userRow, team_id: null }]],
  ['invalid team id', [{ ...userRow, team_id: '', team: null }]], ['incomplete team', [{ ...userRow, team: { id: team.id } }]],
])('F17 rejects a malformed dashboard user response (%s) before showing account details', async (_case, data) => {
  mocks.pathname = '/platform'
  mocks.rpc.mockResolvedValueOnce({ data, error: null })
  expect(renderToStaticMarkup(await layout())).toContain('Inloggningstjänsten')
  expect(mocks.nav).not.toHaveBeenCalled()
  expect(mocks.context).not.toHaveBeenCalled()
  expect(contextReads()).toEqual([])
})

it.each(['PGRST202', '57014', 'transport'])('F70 retains the individual user reads on %s', async code => {
  mocks.pathname = '/platform'
  if (code === 'transport') mocks.rpc.mockRejectedValueOnce(new Error('fetch failed'))
  else mocks.rpc.mockResolvedValueOnce({ error: { code }, data: null })
  const original = mocks.from.getMockImplementation()!
  const order: string[] = []
  const rows = new Map<string, unknown>([
    ['team_members', { team_id: team.id, role: 'member' }], ['teams', team],
    ['profiles', { full_name: 'Äldre Profil' }], ['platform_roles', { role: 'platform_support' }],
  ])
  mocks.from.mockImplementation((table: string) => {
    const q = original(table)
    if (table === 'team_members') q.order = (field: string) => { order.push(field); return q }
    if (rows.has(table)) q.maybeSingle = q.single = () => ({ data: rows.get(table), error: null })
    return q
  })
  renderToStaticMarkup(await layout())
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('dashboard_user_context', {}, { get: true })
  expect(order).toEqual(['joined_at', 'team_id'])
  expect(contextReads().sort()).toEqual([...contextTables].sort())
  expect(mocks.context).toHaveBeenCalledWith(expect.objectContaining({ team, isTeamMember: true, canManagePlatform: true }))
  expect(mocks.nav.mock.calls.at(-1)).toEqual([expect.objectContaining({ userName: 'Äldre Profil' }), 'platform'])
})

it('F70 ignores an invalid platform role and an unrelated team on the legacy path', async () => {
  mocks.pathname = '/platform'
  mocks.rpc.mockResolvedValueOnce({ error: { code: 'PGRST202' }, data: [userRow] })
  const original = mocks.from.getMockImplementation()!
  mocks.from.mockImplementation((table: string) => {
    const q = original(table)
    if (table === 'team_members') q.maybeSingle = () => ({ data: { team_id: team.id } })
    if (table === 'teams') q.single = () => ({ data: { ...team, id: team.created_by } })
    if (table === 'platform_roles') q.maybeSingle = () => ({ data: { role: 'unknown' } })
    return q
  })
  renderToStaticMarkup(await layout())
  expect(mocks.context).toHaveBeenCalledWith(expect.objectContaining({ team: null, canManagePlatform: false }))
  expect(mocks.nav.mock.calls.at(-1)).toEqual([expect.objectContaining({ userName: null }), 'company'])
})

it.each([
  ['no purchase', [], false, false],
  ['paid', [purchase], false, true],
  ['paid but not assigned a fiscal period yet', [{ ...purchase, fiscal_period_id: null }], false, true],
  ['active with permanent access', [{ ...expired, status: 'active', permanent_access: true }], false, true],
  ['unpaid', [{ ...purchase, paid_at: null }], false, false],
  ['revoked', [{ ...purchase, access_revoked_at: '2025-02-01T00:00:00Z' }], false, false],
  ['expired', [expired], false, false],
  ['future', [{ ...purchase, access_starts_at: '2099-01-01T00:00:00Z' }], false, false],
  ['expired and fulfilled in another period', [expired, otherPeriod], false, true],
  ['subscription only', [], true, true],
  ['subscription with expired purchase', [expired], true, true],
] as const)('F17 reads one agency menu and preserves year-end access for %s', async (_name, purchases, subscription, expected) => {
  const codes = features.map(f => f.feature_code === 'year_end.projects' ? { ...f, enabled: subscription } : f)
  mocks.navigation.mockResolvedValueOnce({ data: [{ ...navigation, features: codes, purchases }], error: null })
  const shell = await layout()
  renderToStaticMarkup(shell)
  expect(mocks.resolve).toHaveBeenCalledBefore(mocks.navigation)
  expect(mocks.members).toHaveBeenCalledBefore(mocks.navigation)
  expect(mocks.navigation).toHaveBeenCalledExactlyOnceWith({ p_company_id: 'company', p_feature_codes: menuCodes }, { get: true })
  expect(mocks.summary).not.toHaveBeenCalled()
  expect(mocks.catalog).not.toHaveBeenCalled()
  expect(mocks.from).not.toHaveBeenCalledWith('one_time_purchases')
  expect(mocks.settings).not.toHaveBeenCalled()
  expect(mocks.nav.mock.calls.at(-1)?.[1]).toBe('agency')
  // The same shell can become a company menu after client-side navigation.
  mocks.pathname = '/transactions'
  renderToStaticMarkup(shell)
  expect(mocks.nav.mock.calls.at(-1)).toEqual([
    expect.objectContaining({
      companyName: 'Valt kundbolag', pendingOperationsCount: 12, uncategorizedTransactionCount: 23,
      enabledFeatures: subscription ? ['invoicing.core', 'year_end.projects'] : ['invoicing.core'], hasYearEndAccess: expected,
    }),
    'company',
  ])
})

it.each([
  ['transport', null], ['RPC error', [navigation]], ['null', null], ['empty', []], ['multiple rows', [navigation, navigation]],
  ['wrong company', [{ ...navigation, company_id: 'other' }]], ['negative count', [{ ...navigation, unbooked: -1 }]],
  ['missing settings field', [{ ...navigation, settings: { is_sandbox: true } }]],
  ['invalid agent', [{ ...navigation, agent: { ...summary.agent, verified_at: 'bad' } }]],
  ['null features', [{ ...navigation, features: null }]],
  ['nonboolean feature', [{ ...navigation, features: [{ ...features[0], enabled: 'false' }, ...features.slice(1)] }]],
  ['duplicate feature', [{ ...navigation, features: [...features, features[0]] }]],
  ['unrequested feature', [{ ...navigation, features: [...features, { feature_code: 'bank.automation', enabled: true }] }]],
  ['null purchases', [{ ...navigation, purchases: null }]],
  ...Object.entries({
    id: 'bad', fiscal_period_id: 'bad', status: 'refunded', permanent_access: 'true', paid_at: 'bad',
    access_starts_at: 'bad', access_expires_at: 'bad', access_revoked_at: 'bad',
  }).map(([key, value]) => [key, [{ ...navigation, purchases: [{ ...purchase, [key]: value }] }]] as const),
  ['missing purchase field', [{ ...navigation, purchases: [{ ...purchase, access_expires_at: undefined }] }]],
] as const)('F17 rejects a broken agency navigation snapshot (%s) and re-reads all three sources', async (reason, data) => {
  if (reason === 'transport') mocks.navigation.mockRejectedValueOnce(new Error('fetch failed'))
  else mocks.navigation.mockResolvedValueOnce({ data, error: reason === 'RPC error' ? { code: '57014' } : null })
  renderToStaticMarkup(await layout())
  expect(mocks.navigation).toHaveBeenCalledOnce()
  expect(mocks.navigation).toHaveBeenCalledBefore(mocks.summary)
  expect(mocks.summary).toHaveBeenCalledExactlyOnceWith({ p_company_id: 'company' }, { get: true })
  expect(mocks.catalog).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'company', menuCodes)
  expect(mocks.from.mock.calls.filter(([table]) => table === 'one_time_purchases')).toHaveLength(1)
  expect(mocks.nav.mock.calls[0][0]).toMatchObject({
    pendingOperationsCount: 7, uncategorizedTransactionCount: 11, enabledFeatures: ['bookkeeping.core'], hasYearEndAccess: true,
  })
})

it('F17 reads one confirmed company summary in parallel with commercial access and keeps the sandbox identity', async () => {
  const gate = Promise.withResolvers<unknown>()
  mocks.summary.mockReturnValueOnce(gate.promise)
  const rendering = layout()
  await new Promise(resolve => setImmediate(resolve))
  const concurrent = mocks.catalog.mock.calls.length === 1 && mocks.summary.mock.calls.length === 1 &&
    mocks.from.mock.calls.some(([table]) => table === 'one_time_purchases')
  gate.resolve({ data: [{ ...summary, settings: { ...summary.settings, is_sandbox: true }, pending: 21, unbooked: 42 }], error: null })
  expect(renderToStaticMarkup(await rendering)).toContain('Sandlåda')
  expect(concurrent).toBe(true)
  expect(mocks.navigation).toHaveBeenCalledBefore(mocks.summary)
  expect(mocks.resolve).toHaveBeenCalledBefore(mocks.summary)
  expect(mocks.members).toHaveBeenCalledBefore(mocks.summary)
  expect(mocks.summary).toHaveBeenCalledExactlyOnceWith({ p_company_id: 'company' }, { get: true })
  expect(mocks.settings).not.toHaveBeenCalled()
  expect(mocks.transactions).not.toHaveBeenCalled()
  expect(mocks.pending).not.toHaveBeenCalled()
  expect(mocks.from).not.toHaveBeenCalledWith('agent_profiles')
  expect(mocks.seedAgent).not.toHaveBeenCalled()
  expect(mocks.identity).toHaveBeenCalledWith({ displayName: 'Hjälp', avatarId: 'test', isVerified: true })
  expect(mocks.nav.mock.calls[0][0]).toMatchObject({
    companyName: 'Valt kundbolag', uncategorizedTransactionCount: 42, pendingOperationsCount: 21, isSandbox: true,
    enabledFeatures: ['bookkeeping.core'], hasYearEndAccess: true,
  })
})

it.each([
  { settings: null, agent: null },
  { settings: { company_name: null, is_sandbox: null, ore_rounding: null }, agent: { display_name: null, avatar_id: null, verified_at: null } },
])('F17 accepts missing rows and nullable fields without reading the company twice', async fields => {
  mocks.summary.mockResolvedValueOnce({ data: [{ ...summary, ...fields, pending: 0, unbooked: 0 }], error: null })
  renderToStaticMarkup(await layout())
  expect(mocks.nav.mock.calls[0][0]).toMatchObject({
    companyName: 'Kund', isSandbox: false, pendingOperationsCount: 0, uncategorizedTransactionCount: 0,
  })
  expect(mocks.settings).not.toHaveBeenCalled()
  expect(mocks.from).not.toHaveBeenCalledWith('agent_profiles')
})

it('F17 still provisions and reloads a missing sandbox agent after the summary', async () => {
  mocks.summary.mockResolvedValueOnce({ data: [{ ...summary, settings: { ...summary.settings, is_sandbox: true }, agent: null }], error: null })
  renderToStaticMarkup(await layout())
  expect(mocks.seedAgent).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'company')
  expect(mocks.from.mock.calls.filter(([table]) => table === 'agent_profiles')).toHaveLength(1)
})

it.each([
  ['empty', []], ['duplicate', [summary, summary]], ['wrong company', [{ ...summary, company_id: 'other' }]],
  ['negative', [{ ...summary, pending: -1 }]], ['fractional', [{ ...summary, unbooked: 1.5 }]],
  ['unsafe', [{ ...summary, pending: Number.MAX_SAFE_INTEGER + 1 }]], ['string', [{ ...summary, unbooked: '1' }]],
  ['settings', [{ ...summary, settings: { ...summary.settings, is_sandbox: 'true' } }]],
  ['partial agent', [{ ...summary, agent: { display_name: 'Hjälp' } }]],
  ['time', [{ ...summary, agent: { ...summary.agent, verified_at: 'bad date' } }]],
  ['RPC error', [summary]], ['transport', null],
])('F17 keeps all four company reads on a failed or invalid summary (%s)', async (reason, data) => {
  if (reason === 'transport') mocks.summary.mockRejectedValueOnce(new Error('fetch failed'))
  else mocks.summary.mockResolvedValueOnce({ data, error: reason === 'RPC error' ? { code: '57014' } : null })
  renderToStaticMarkup(await layout())
  expect(mocks.summary).toHaveBeenCalledOnce()
  for (const read of [mocks.settings, mocks.pending, mocks.transactions]) {
    expect(read).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'company')
  }
  expect(mocks.from.mock.calls.filter(([table]) => table === 'agent_profiles')).toHaveLength(1)
  expect(mocks.nav.mock.calls[0][0]).toMatchObject({ companyName: 'Kund', isSandbox: false })
  expect(mocks.identity).toHaveBeenCalledWith({ displayName: null, avatarId: null, isVerified: false })
})

it('F17 propagates a settings failure when the summary is not deployed', async () => {
  mocks.summary.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } })
  mocks.settings.mockRejectedValueOnce(new Error('Företagsinställningarna kunde inte läsas.'))
  await expect(layout()).rejects.toThrow('Företagsinställningarna kunde inte läsas.')
  expect(mocks.nav).not.toHaveBeenCalled()
})

it.each(['/agency', '/agency/team', '/app', '/agency/clients/switch'])('F17 keeps shared reads for %s', async pathname => {
  mocks.pathname = pathname
  await layout()
  expect(mocks.clientContext).not.toHaveBeenCalled()
  expect(mocks.navigation).not.toHaveBeenCalled()
  expect(mocks.summary).not.toHaveBeenCalled()
  expect(mocks.settings).toHaveBeenCalledOnce()
  expect(mocks.from).toHaveBeenCalledWith('agent_profiles')
})

it.each(['company', 'agency'])('F17 waits for confirmed %s access before using the summary', async scope => {
  const gate = Promise.withResolvers<unknown>()
  if (scope === 'company') mocks.resolve.mockReturnValueOnce(gate.promise)
  else mocks.members.mockReturnValueOnce(gate.promise)
  const rendering = layout()
  await new Promise(resolve => setImmediate(resolve))
  expect(mocks.navigation).not.toHaveBeenCalled()
  expect(mocks.summary).not.toHaveBeenCalled()
  gate.resolve(scope === 'company' ? { ...access, canRead: false } : [])
  await rendering
  expect(mocks.navigation).not.toHaveBeenCalled()
  expect(mocks.summary).not.toHaveBeenCalled()
})

it('F17 starts independent menu reads while directory settings are pending and keeps company navigation data', async () => {
  mocks.summary.mockResolvedValueOnce({ data: [], error: null })
  const started = Promise.withResolvers<void>()
  const gate = Promise.withResolvers<null>()
  mocks.settings.mockImplementationOnce(() => { started.resolve(); return gate.promise })
  const rendering = layout()
  await started.promise
  const startedTogether = mocks.catalog.mock.calls.length === 1 &&
    mocks.from.mock.calls.some(([table]) => table === 'one_time_purchases')
  gate.resolve(null)
  renderToStaticMarkup(await rendering)
  expect(mocks.resolve).toHaveBeenCalledWith(expect.anything(), 'company')
  expect(mocks.members).toHaveBeenCalledWith(expect.anything(), 'consultant')
  expect(mocks.directory).toHaveBeenCalledTimes(1)
  expect(mocks.catalog).toHaveBeenCalledTimes(1)
  expect(mocks.nav.mock.calls[0]?.[0]).toMatchObject({
    pendingOperationsCount: 7, uncategorizedTransactionCount: 11,
    enabledFeatures: ['bookkeeping.core'], hasYearEndAccess: true,
  })
  expect(startedTogether).toBe(true)
})

it('F17 preserves commercial checks on a shared destination reached from the agency menu', async () => {
  mocks.pathname = '/reports'
  await expect(layout()).rejects.toThrow('redirect:/settings/billing?feature=reports.core')
  expect(mocks.clientContext).not.toHaveBeenCalled()
  expect(mocks.navigation).not.toHaveBeenCalled()
  expect(mocks.catalog).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'company', menuCodes)
  expect(mocks.check).toHaveBeenCalledWith(expect.anything(), 'company', 'reports.core')
})

it.each([false, true])('F17 includes a route-only feature and rechecks degraded decisions (degraded=%s)', async degraded => {
  mocks.pathname = '/bank-automation'
  mocks.catalog.mockResolvedValueOnce([{ feature_code: 'bank.automation', enabled: true, degraded }])
  if (degraded) {
    await expect(layout()).rejects.toThrow('redirect:/settings/billing?feature=bank.automation')
    expect(mocks.check).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'company', 'bank.automation')
  } else {
    renderToStaticMarkup(await layout())
    expect(mocks.check).not.toHaveBeenCalled()
  }
  expect(mocks.catalog).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'company', [...menuCodes, 'bank.automation'])
})

it('F70 starts the app menu after access but before settings resolve, and uses the selected company name', async () => {
  mocks.pathname = '/app'
  const started = Promise.withResolvers<void>()
  const settings = Promise.withResolvers<{ company_name: string; is_sandbox: boolean }>()
  mocks.settings.mockImplementationOnce(() => { started.resolve(); return settings.promise })
  const rendering = layout()
  await started.promise
  const catalogReads = mocks.catalog.mock.calls.length
  const purchaseReads = mocks.from.mock.calls.filter(([table]) => table === 'one_time_purchases').length
  settings.resolve({ company_name: 'Valt kundbolag', is_sandbox: false })
  renderToStaticMarkup(await rendering)
  expect(mocks.resolve).toHaveBeenCalledBefore(mocks.catalog)
  expect(mocks.catalog).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'company', menuCodes)
  expect(mocks.nav.mock.calls.at(-1)).toEqual([
    expect.objectContaining({ companyName: 'Valt kundbolag', pendingOperationsCount: 7,
      uncategorizedTransactionCount: 11, enabledFeatures: ['bookkeeping.core'], hasYearEndAccess: true }),
    'company',
  ])
  expect([catalogReads, purchaseReads]).toEqual([1, 1])
})

it('F70 does not present a stale company name if settings fail on the app page', async () => {
  mocks.pathname = '/app'
  mocks.settings.mockRejectedValueOnce(new Error('Företagsinställningarna kunde inte läsas.'))
  await expect(layout()).rejects.toThrow('Företagsinställningarna kunde inte läsas.')
  expect(mocks.nav).not.toHaveBeenCalled()
})

it('F17 keeps the transaction badge and purchase state when the same layout becomes a company menu', async () => {
  const shell = await layout()
  renderToStaticMarkup(shell)
  expect(mocks.nav.mock.calls.at(-1)?.[1]).toBe('agency')
  mocks.pathname = '/transactions'
  renderToStaticMarkup(shell)
  expect(mocks.nav.mock.calls.at(-1)).toEqual([
    expect.objectContaining({ uncategorizedTransactionCount: 11,
      enabledFeatures: ['bookkeeping.core'], hasYearEndAccess: true }),
    'company',
  ])
  expect(mocks.members).toHaveBeenCalledOnce()
  expect(mocks.catalog).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'company', menuCodes)
})

it.each(['/agency', '/agency/team', '/agency/clients'])('F70 shares the agency layout membership lookup on %s', async pathname => {
  mocks.pathname = pathname
  await layout()
  expect(mocks.members).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'consultant')
  expect(mocks.from).not.toHaveBeenCalledWith('agency_members')
})

it.each(['/app', '/agency-other'])('F70 keeps the lightweight first membership read on %s', async pathname => {
  mocks.pathname = pathname
  await layout()
  expect(mocks.members).not.toHaveBeenCalled()
  expect(mocks.from).toHaveBeenCalledWith('agency_members')
})

it.each(['/agency', '/agency/team'])('F70 uses the shared membership lookup without an active company on %s', async pathname => {
  mocks.pathname = pathname
  mocks.company.mockResolvedValue({ companyId: null })
  await layout()
  expect(mocks.members).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'consultant')
  expect(mocks.from).not.toHaveBeenCalledWith('agency_members')
  expect(mocks.resolve).not.toHaveBeenCalled()
  mocks.members.mockResolvedValueOnce(null)
  expect(renderToStaticMarkup(await layout())).toContain('byråtillhörighet')
  mocks.members.mockResolvedValueOnce([])
  await expect(layout()).rejects.toThrow('redirect:/onboarding')
})

it.each(['agency_owner', 'accountant'])('F70 shares the team membership lookup but still loads staff as %s', async role => {
  mocks.members.mockResolvedValue([{ agency_id: 'a', role, agencies: [{ name: 'Byrå Ett' }] }])
  const filter = vi.fn()
  const staff = {
    select: () => staff, in: filter, eq: () => staff, order: () => staff,
    range: () => ({ data: [{ id: 'm', agency_id: 'a', user_id: 'consultant', role }] }),
  }
  filter.mockReturnValue(staff)
  mocks.from.mockReturnValueOnce(staff)
  const html = renderToStaticMarkup(await AgencyTeamPage())
  expect(html).toContain('Byrå Ett')
  expect(html).toContain('1 aktiva medarbetare')
  expect(html.includes('Bjud in')).toBe(role === 'agency_owner')
  expect(staff.in).toHaveBeenCalledWith('agency_id', ['a'])
  expect(mocks.members).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'consultant')
  expect(mocks.from.mock.calls).toEqual([['agency_members'], ['profiles']])
})

it('F70 does not query staff or redirect on a failed team membership lookup', async () => {
  mocks.members.mockResolvedValue(null)
  expect(renderToStaticMarkup(await AgencyTeamPage())).toContain('byråtillhörighet')
  expect(mocks.from).not.toHaveBeenCalled()
  mocks.members.mockResolvedValue([])
  await expect(AgencyTeamPage()).rejects.toThrow('redirect:/app')
})

it.each(['/agency', '/agency/team', '/agency/clients'])('F17 keeps a membership outage distinct from an empty directory on %s', async pathname => {
  mocks.pathname = pathname
  mocks.members.mockResolvedValue(null)
  expect(renderToStaticMarkup(await layout())).toContain('byråtillhörighet')
  expect(mocks.nav).not.toHaveBeenCalled()
  expect(mocks.navigation).not.toHaveBeenCalled()
  expect(mocks.summary).not.toHaveBeenCalled()
  expect(mocks.catalog).not.toHaveBeenCalled()
  expect(mocks.from).not.toHaveBeenCalledWith('one_time_purchases')
})

it.each(['/agency/clients', '/app'])('F17/F70 does not load products or counters after denied access to %s', async pathname => {
  mocks.pathname = pathname
  mocks.resolve.mockResolvedValue(null)
  await layout()
  expect(mocks.resolve).toHaveBeenCalledOnce()
  expect(mocks.catalog).not.toHaveBeenCalled()
  expect(mocks.from).not.toHaveBeenCalledWith('one_time_purchases')
  expect(mocks.transactions).not.toHaveBeenCalled()
  expect(mocks.summary).not.toHaveBeenCalled()
  expect(mocks.navigation).not.toHaveBeenCalled()
})

it.each(['/app', '/agency/clients'])('F70 starts the verified menu before a slow directory on %s', async pathname => {
  mocks.pathname = pathname
  const started = Promise.withResolvers<void>()
  const directory = Promise.withResolvers<never[]>()
  mocks.directory.mockImplementationOnce(() => { started.resolve(); return directory.promise })
  const rendering = layout()
  await started.promise
  await new Promise(resolve => setImmediate(resolve))
  const menuStarted = mocks.catalog.mock.calls.length
  directory.resolve([])
  renderToStaticMarkup(await rendering)
  expect(menuStarted).toBe(1)
  expect(mocks.directory).toHaveBeenCalledTimes(1)
})

it('F70 propagates a failed company directory instead of rendering a partial menu', async () => {
  mocks.pathname = '/app'
  mocks.directory.mockRejectedValueOnce(new Error('directory unavailable'))
  await expect(layout()).rejects.toThrow('directory unavailable')
})

it.each([
  { pathname: '/agency/clients', active: true },
  { pathname: '/app', active: true },
  { pathname: '/app', active: false },
])('F70 sends only switcher fields for 100 companies on $pathname (active: $active)', async ({ pathname, active }) => {
  mocks.pathname = pathname
  const directory = Array.from({ length: 100 }, (_, i) => ({
    companyId: i === 56 ? 'company' : '00000000-0000-4000-8000-' + String(i).padStart(12, '0'),
    name: 'Testkund ' + i, orgNumber: '5560000001', entityType: 'aktiebolag', archivedAt: null,
    effectiveRole: ['company_owner', 'company_admin', 'accountant', 'read_only'][i % 4],
  }))
  mocks.directory.mockResolvedValueOnce(directory)
  mocks.settings.mockResolvedValue({ company_name: 'Valt kundbolag', is_sandbox: false })
  if (!active) mocks.resolve.mockResolvedValueOnce(null)
  renderToStaticMarkup(await layout())
  const context = mocks.context.mock.calls[0][0]
  expect(mocks.directory).toHaveBeenCalledOnce()
  expect(context.canWrite).toBe(false)
  if (active) {
    expect(context.company).toMatchObject({
      id: 'company', name: 'Valt kundbolag', entity_type: 'aktiebolag', accounting_framework: 'k3',
    })
  } else {
    expect(context.company).toBeNull()
  }
  expect(Buffer.byteLength(JSON.stringify(context.companies))).toBeLessThan(11_000)
  expect(context.companies).toStrictEqual(directory.map((row, i) => ({
    company: { id: row.companyId, name: active && row.companyId === 'company' ? 'Valt kundbolag' : row.name },
    role: ['owner', 'admin', 'member', 'viewer'][i % 4],
  })))
})
