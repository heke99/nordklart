import { beforeEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import DashboardLayout from '@/app/(dashboard)/layout'
import AgencyTeamPage from '@/app/(dashboard)/agency/team/page'

const mocks = vi.hoisted(() => ({
  pathname: '/agency/clients', from: vi.fn(), company: vi.fn(), directory: vi.fn(), resolve: vi.fn(),
  settings: vi.fn(), pending: vi.fn(), transactions: vi.fn(), catalog: vi.fn(), check: vi.fn(),
  nav: vi.fn((_props: unknown, _workspace: string) => 'menu'), members: vi.fn(), context: vi.fn(),
}))
vi.mock('next/headers', () => ({ headers: async () => ({ get: () => mocks.pathname }) }))
vi.mock('next/navigation', () => ({
  redirect: (href: string) => { throw new Error('redirect:' + href) },
  usePathname: () => mocks.pathname,
}))
vi.mock('@/lib/supabase/dashboard-session', () => ({
  dashboardSession: async () => ({ supabase: { from: mocks.from }, user: { id: 'consultant' } }),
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
vi.mock('@/components/agent/AgentSheetProvider', () => ({ AgentSheetProvider: ({ children }: { children: unknown }) => children }))
vi.mock('@/components/dashboard/MainContainer', () => ({ MainContainer: () => null }))
vi.mock('@/components/common/CommandPalette', () => ({ default: () => null }))
vi.mock('@/components/settings/SettingsHotkey', () => ({ SettingsHotkey: () => null }))
vi.mock('@/components/RecaptIdentify', () => ({ RecaptIdentify: () => null }))

const access = { effectiveRole: 'reviewer', canRead: true, canWrite: false }
const company = { companyId: 'company', access: null, workspacePrefs: { active_workspace_type: 'agency' } }
const purchase = { status: 'paid', paid_at: '2025-01-01', access_revoked_at: null, permanent_access: true, access_starts_at: null }
const layout = () => DashboardLayout({ children: 'content', settingsModal: null })
const menuCodes = [
  'bookkeeping.core', 'invoicing.core', 'reports.core', 'skatteverket.submissions',
  'year_end.projects', 'bankgiro.application', 'bookkeeping.automation', 'ai.assistant',
]
beforeEach(() => {
  vi.clearAllMocks()
  mocks.pathname = '/agency/clients'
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

it('F17 starts independent menu reads while directory settings are pending and keeps company navigation data', async () => {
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
  mocks.settings.mockResolvedValueOnce({ company_name: 'Valt kundbolag', is_sandbox: false })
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
