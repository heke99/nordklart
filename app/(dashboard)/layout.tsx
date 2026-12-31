import { agencyMemberships } from '@/lib/agency/memberships'
import { AgencyUnavailable } from '@/components/agency/AgencyUnavailable'
import { companyEntityTypeFromRow } from '@/lib/company/entity-type'
import { dashboardCompanies, dashboardCompany, dashboardSession, dashboardSettings } from '@/lib/supabase/dashboard-session'
import { SessionUnavailable } from '@/components/dashboard/SessionUnavailable'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import DashboardNav from '@/components/dashboard/DashboardNav'
import { MainContainer } from '@/components/dashboard/MainContainer'
import CompanyTabSync from '@/components/dashboard/CompanyTabSync'
import { RecaptIdentify } from '@/components/RecaptIdentify'
import { AgentSheetProvider } from '@/components/agent/AgentSheetProvider'
import AgentTrigger from '@/components/agent/AgentTrigger'
import CommandPalette from '@/components/common/CommandPalette'
import { SettingsHotkey } from '@/components/settings/SettingsHotkey'
import { SandboxBanner } from '@/components/dashboard/SandboxBanner'
import { MaintenanceBanner } from '@/components/dashboard/MaintenanceBanner'
import { getMaintenanceMode, getMaintenanceMessage } from '@/lib/ops/maintenance'
import { getExtensionNavItems } from '@/lib/extensions/sectors'
import { CompanyProvider } from '@/contexts/CompanyContext'
import { legacyRoleFromEffectiveRole, normalizeAccess, resolveCompanyAccess, type AccessibleCompany } from '@/lib/access/company'
import { getBranding } from '@/lib/branding/service'
import { dashboardAgentIdentity, resolveDashboardAgentIdentity } from '@/lib/dashboard/agent-identity'
import { countPendingOperations, countUnbookedTransactions } from '@/lib/worklist'
import { PLATFORM_ROLES } from '@/lib/auth/platform'
import { checkFeatureAccess, listCompanyFeatureAccess } from '@/lib/platform/entitlements'
import { hasActiveOneTimePurchase, type OneTimePurchaseRow } from '@/lib/year-end/period-access'
import { featureForDashboardPath, purchaseHrefForFeature } from '@/lib/navigation/feature-access-routing'
import { buildNavGroups } from '@/lib/navigation/nav-builder'
import { resolveWorkspaceType } from '@/lib/workspace/resolve'
import { isAiConfigured } from '@/lib/agent/availability'
import type { Company, CompanyRole } from '@/types'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

/**
 * Routes inside the dashboard group that must remain reachable when the
 * user has no active company. Keep in sync with the middleware's
 * no-company allowlist.
 */
const NO_COMPANY_ALLOWED_PATHS = ['/settings/account']

// The same layout can become a company menu after client-side navigation.
// Derive the possible locks once from the menus, without any user data.
const menuFeatureCodes = new Set<string>()
for (const workspaceType of ['company', 'agency', 'platform'] as const) {
  const groups = buildNavGroups({
    workspaceType, hasCompany: true, canManageAgency: true, canManagePlatform: true, enabledFeatures: null,
  })
  for (const { items } of groups) {
    for (const { feature } of items) if (feature) menuFeatureCodes.add(feature)
  }
}

// Only the selected company has a full record. The switcher needs a label
// and a role for each choice, even when a consultant has hundreds of clients.
function switcherCompanies(directory: AccessibleCompany[], active?: Pick<Company, 'id' | 'name'>) {
  return directory.map(item => ({
    company: { id: item.companyId, name: active?.id === item.companyId ? active.name : item.name },
    role: legacyRoleFromEffectiveRole(item.effectiveRole),
  }))
}

const teamRow = z.object({
  id: z.guid(), name: z.string(), created_by: z.guid(),
  created_at: z.iso.datetime({ offset: true }), updated_at: z.iso.datetime({ offset: true }),
})
const actorRow = z.object({
  user_id: z.string().min(1), full_name: z.string().nullable(), can_manage_platform: z.boolean(),
  team_id: z.guid().nullable(), team: teamRow.nullable(),
})
const userRows = z.tuple([actorRow])

function dashboardActor(row: z.infer<typeof actorRow>, userId: string) {
  if (row.user_id !== userId || (row.team && row.team.id !== row.team_id)) return null
  return {
    isTeamMember: row.team_id !== null,
    team: row.team,
    profile: { fullName: row.full_name, canManagePlatform: row.can_manage_platform },
  }
}

async function readDashboardUser(supabase: SupabaseClient, userId: string) {
  const read = async () => supabase.rpc('dashboard_user_context', {}, { get: true })
  const response = await read().catch(() => ({ error: true, data: null }))
  if (!response?.error) {
    const parsed = userRows.safeParse(response?.data)
    if (!parsed.success) return null
    return dashboardActor(parsed.data[0], userId)
  }

  // Keep the old reads for deployments without the RPC and for transport
  // errors. The profile and role still wait for a verified company below.
  const { data: membership } = await supabase.from('team_members').select('team_id')
    .eq('user_id', userId).order('joined_at').order('team_id').limit(1).maybeSingle()
  const teamId = membership?.team_id
  const team = teamId
    ? teamRow.safeParse((await supabase.from('teams').select('*').eq('id', teamId).single()).data)
    : null
  return { isTeamMember: Boolean(teamId), team: team?.success && team.data.id === teamId ? team.data : null, profile: null }
}

async function readLegacyProfile(supabase: SupabaseClient, userId: string) {
  const [profile, platform] = await Promise.all([
    supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
    supabase.from('platform_roles').select('role').eq('user_id', userId).in('role', PLATFORM_ROLES)
      .is('revoked_at', null).limit(1).maybeSingle(),
  ])
  return {
    fullName: typeof profile.data?.full_name === 'string' ? profile.data.full_name : null,
    canManagePlatform: !platform.error && PLATFORM_ROLES.includes(platform.data?.role),
  }
}

const agencySummary = z.object({
  company_id: z.string(),
  settings: z.object({
    company_name: z.string().nullable(),
    is_sandbox: z.boolean().nullable(),
    ore_rounding: z.boolean().nullable(),
  }).nullable(),
  agent: z.object({
    display_name: z.string().nullable(),
    avatar_id: z.string().nullable(),
    verified_at: z.iso.datetime({ offset: true }).nullable(),
  }).nullable(),
  unbooked: z.int().nonnegative(),
  pending: z.int().nonnegative(),
})
const agencySummaryRows = z.tuple([agencySummary])
const purchaseTime = z.iso.datetime({ offset: true }).nullable()
const navigationRow = agencySummary.extend({
  features: z.array(z.object({ feature_code: z.string(), enabled: z.boolean() })),
  purchases: z.array(z.object({
    id: z.uuid(),
    fiscal_period_id: z.uuid().nullable(),
    status: z.enum(['paid', 'active', 'fulfilled']),
    permanent_access: z.boolean().nullable(),
    paid_at: purchaseTime,
    access_starts_at: purchaseTime,
    access_expires_at: purchaseTime,
    access_revoked_at: purchaseTime,
  })),
})
const navigationRows = z.tuple([navigationRow])

function checkedNavigation(row: z.infer<typeof navigationRow>, companyId: string, codes: string[]) {
  const remaining = new Set(codes)
  if (row.company_id !== companyId || row.features.some(f => !remaining.delete(f.feature_code))) return null
  return row
}

const clientContextRows = z.tuple([z.object({
  workspace: z.object({
    user_id: z.string(),
    active_company_id: z.string().min(1),
    active_workspace_type: z.enum(['company', 'agency', 'platform']),
    active_agency_id: z.string().nullable(),
    company_access: z.object({
      company_id: z.string(),
      access_source: z.enum(['direct', 'agency', 'platform']),
      agency_id: z.string().nullable(),
      effective_role: z.enum(['platform_admin', 'company_owner', 'company_admin', 'accountant',
        'reviewer', 'client_user', 'read_only', 'auditor']),
      can_read: z.literal(true), can_write: z.boolean(), can_review: z.boolean(),
      can_manage_company: z.boolean(), can_manage_agency: z.boolean(), can_manage_platform: z.boolean(),
    }),
  }),
  actor: actorRow,
  company: z.looseObject({ id: z.string(), name: z.string(), entity_type: z.enum(['aktiebolag', 'enskild_firma']) }),
  navigation: navigationRow,
})])

// A missing selection can legitimately require the default-company flow.
// Inconsistent responses must never choose another company.
async function readClientContext(supabase: SupabaseClient, userId: string) {
  const codes = [...menuFeatureCodes]
  const read = async () => supabase.rpc('agency_client_context', { p_feature_codes: codes }, { get: true })
  const response = await read().catch(() => null)
  if (!response) return null
  if (response.error) return ['PGRST202', '42883'].includes(response.error.code) ? undefined : null
  if (Array.isArray(response.data) && response.data.length === 0) return undefined

  const result = clientContextRows.safeParse(response.data)
  if (!result.success) return null
  const [{ workspace, actor, company, navigation }] = result.data
  const companyId = workspace.active_company_id
  const access = normalizeAccess(workspace.company_access)
  const dashboardUser = dashboardActor(actor, userId)
  const menu = checkedNavigation(navigation, companyId, codes)
  if (!dashboardUser || !menu || workspace.user_id !== userId ||
      company.id !== companyId || access.companyId !== companyId) return null
  return { selected: { companyId, access, workspacePrefs: workspace }, dashboardUser, company, menu }
}

async function readAgencyNavigation(supabase: SupabaseClient, companyId: string, codes: string[]) {
  const read = async () => supabase.rpc('agency_navigation', {
    p_company_id: companyId, p_feature_codes: codes,
  }, { get: true })
  const response = await read().catch(() => null)
  if (!response || response.error) return null
  const rows = navigationRows.safeParse(response.data)
  if (!rows.success) return null
  return checkedNavigation(rows.data[0], companyId, codes)
}

async function readDashboardSummary(supabase: SupabaseClient, companyId: string, useAgencySummary: boolean) {
  if (useAgencySummary) {
    const read = async () => supabase.rpc('agency_dashboard_summary', { p_company_id: companyId }, { get: true })
    const response = await read().catch(() => null)
    if (response && !response.error) {
      const rows = agencySummaryRows.safeParse(response.data)
      if (rows.success && rows.data[0].company_id === companyId) return rows.data[0]
    }
  }

  // Other pages share these reads with the layout. Keep their individual
  // error handling if the directory's combined query is unavailable.
  const [settings, unbooked, pending, agent] = await Promise.all([
    dashboardSettings(supabase, companyId),
    countUnbookedTransactions(supabase, companyId),
    countPendingOperations(supabase, companyId),
    dashboardAgentIdentity(supabase, companyId),
  ])
  return { settings, unbooked, pending, agent }
}

export default async function DashboardLayout({
  children,
  settingsModal,
}: {
  children: React.ReactNode
  // `@settingsModal` parallel slot — renders the routed settings modal over the
  // current page on in-app navigation to /settings/*; null otherwise.
  settingsModal: React.ReactNode
}) {
  const headerStore = await headers()
  const pathname = headerStore.get('x-pathname') ?? ''

  const { supabase, user, unavailable } = await dashboardSession()
  if (unavailable) return <SessionUnavailable />
  if (!user) {
    redirect('/login')
  }

  // All agency routes render AgencyLayout, which needs the full list too.
  // Other routes only need the first active agency.
  const isAgencyRoute = pathname === '/agency' || pathname.startsWith('/agency/')
  const readAgency = async () => {
    if (isAgencyRoute) {
      const memberships = await agencyMemberships(supabase, user.id)
      return { data: memberships?.[0], error: memberships === null }
    }
    return supabase.from('agency_members').select('agency_id')
      .eq('user_id', user.id).eq('status', 'active').order('agency_id').limit(1).maybeSingle()
  }

  const requiredRouteFeature = featureForDashboardPath(pathname)
  const useClientContext = pathname === '/agency/clients' && !requiredRouteFeature
  // The switcher is user-scoped. It does not depend on the selected
  // company. Observe its failure even if the context prevents rendering.
  const earlyDirectory = useClientContext ? Promise.allSettled([dashboardCompanies(supabase)]) : null
  const [context, membership] = useClientContext
    ? await Promise.all([readClientContext(supabase, user.id), readAgency()])
    : [undefined, null] as const
  if (context === null) return <SessionUnavailable />
  if (membership?.error || (context && !membership?.data)) return <AgencyUnavailable />

  // The user context and the active company are independent reads.
  const [
    { companyId, access, workspacePrefs },
    dashboardUser,
  ] = await Promise.all([
    context?.selected ?? dashboardCompany(supabase, user.id),
    context?.dashboardUser ?? readDashboardUser(supabase, user.id),
  ])
  if (!dashboardUser) return <SessionUnavailable />
  const { isTeamMember, team } = dashboardUser

  // Read the pathname forwarded by middleware so we can branch on it.
  const isNoCompanyAllowed = NO_COMPANY_ALLOWED_PATHS.some((p) =>
    pathname.startsWith(p)
  )

  // No companies — redirect to onboarding, except for allowed escape-hatch
  // routes (so the user can still reach /settings/account to delete their
  // account after archiving their last company).
  if (!companyId) {
    const { data: agencyMembership, error: membershipError } = membership ?? await readAgency()
    if (membershipError && !isNoCompanyAllowed) return <AgencyUnavailable />
    if (!isNoCompanyAllowed) {
      if (!agencyMembership) redirect('/onboarding')
      if (!isAgencyRoute) redirect('/agency')
    }

    return (
      <CompanyProvider
        value={{
          company: null,
          role: null,
          canWrite: false,
          companies: [],
          isTeamMember,
          team,
          isSandbox: false,
          workspaceType: agencyMembership ? 'agency' : 'company',
          agencyId: agencyMembership?.agency_id ?? null,
          canManageAgency: Boolean(agencyMembership),
          canManagePlatform: false,
        }}
      >
        <AgentSheetProvider>
          <CompanyTabSync />
          <div className="min-h-screen bg-background">
            <DashboardNav
              companyName={getBranding().appName.toLowerCase()}
              entityType="enskild_firma"
              uncategorizedTransactionCount={0}
              pendingOperationsCount={0}
              isSandbox={false}
              extensionNavItems={getExtensionNavItems()}
            />
            <main
              id="main-content"
              className="safe-area-main-padding md:!pb-0 md:pl-64"
              role="main"
            >
              <div className="max-w-5xl mx-auto px-5 py-8 md:px-8 md:py-10">
                {children}
              </div>
            </main>
            {settingsModal}
            <SettingsHotkey />
          </div>
        </AgentSheetProvider>
      </CompanyProvider>
    )
  }

  // The directory can span several pages. Start it with the company check
  // but don't hold up the verified company's menu. Observe early failures
  // even when an access error prevents us from rendering the directory.
  const directory = earlyDirectory ?? Promise.allSettled([dashboardCompanies(supabase)])
  async function readDirectory() {
    const [result] = await directory
    if (result.status === 'rejected') throw result.reason
    return result.value
  }

  // Resolve company access centrally. Agency staff and platform admins are
  // legitimate company contexts even when they do not have a direct
  // company_members row.
  const [
    { data: companyRow },
    activeAccess,
    routeMembership,
  ] = await Promise.all([
    context ? { data: context.company } : supabase.from('companies').select('*').eq('id', companyId).single(),
    access ?? resolveCompanyAccess(supabase, companyId),
    isAgencyRoute ? membership ?? readAgency() : null,
  ])

  if (!companyRow || !activeAccess) {
    const accessibleCompanies = await readDirectory()
    const companyContextValue = {
      company: null,
      role: null,
      canWrite: false,
      companies: switcherCompanies(accessibleCompanies),
      isTeamMember,
      team,
      isSandbox: false,
      workspaceType: 'company' as const,
      agencyId: null,
      canManageAgency: false,
      canManagePlatform: false,
    }

    return (
      <CompanyProvider value={companyContextValue}>
        <AgentSheetProvider>
          <CompanyTabSync />
          <div className="min-h-screen bg-background">
            <DashboardNav
              companyName={getBranding().appName.toLowerCase()}
              entityType="enskild_firma"
              uncategorizedTransactionCount={0}
              pendingOperationsCount={0}
              isSandbox={false}
              extensionNavItems={getExtensionNavItems()}
            />
            <main id="main-content" className="safe-area-main-padding md:!pb-0 md:pl-64" role="main">
              <div className="max-w-5xl mx-auto px-5 py-8 md:px-8 md:py-10">{children}</div>
            </main>
            {settingsModal}
            <SettingsHotkey />
          </div>
        </AgentSheetProvider>
      </CompanyProvider>
    )
  }

  if (routeMembership?.error) return <AgencyUnavailable />

  // Feature-aware navigation: enabled feature codes drive which sidebar items
  // render locked (with an upgrade CTA). Year-end additionally honours
  // fiscal-period-bound one-time purchases, which the feature view cannot see.
  const featureCodes = [...menuFeatureCodes]
  if (requiredRouteFeature && !menuFeatureCodes.has(requiredRouteFeature)) featureCodes.push(requiredRouteFeature)
  const loadMenuAccess = () => Promise.all([
    listCompanyFeatureAccess(supabase, companyId, featureCodes),
    supabase
      .from('one_time_purchases')
      .select('id, fiscal_period_id, permanent_access, access_starts_at, access_expires_at, paid_at, access_revoked_at, status')
      .eq('company_id', companyId)
      .eq('purchase_type', 'year_end')
      .in('status', ['paid', 'active', 'fulfilled']),
  ])

  const useAgencySummary = pathname === '/agency/clients' && activeAccess.canRead && Boolean(routeMembership?.data)
  // The compact flags are for navigation only. A gated destination still
  // needs the complete resolver result, including its degradation state.
  const navigation = async () => {
    if (useAgencySummary && !requiredRouteFeature) {
      const row = context?.menu ?? await readAgencyNavigation(supabase, companyId, featureCodes)
      if (row) return {
        summary: row,
        menu: [row.features.map(f => ({ ...f, degraded: false })), { data: row.purchases }] as const,
      }
    }
    const [summary, menu] = await Promise.all([
      readDashboardSummary(supabase, companyId, useAgencySummary),
      routeMembership?.data || pathname === '/app' ? loadMenuAccess() : null,
    ])
    return { summary, menu }
  }
  const [
    { summary, menu },
    { fullName, canManagePlatform },
    { data: agencyMembership },
    accessibleCompanies,
  ] = await Promise.all([
    navigation(),
    dashboardUser.profile ?? readLegacyProfile(supabase, user.id),
    routeMembership ?? readAgency(),
    readDirectory(),
  ])

  const { settings, unbooked: uncategorizedCount, pending: pendingOpsCount, agent: agentProfileIdentity } = summary
  const isSandbox = settings?.is_sandbox === true
  const [featureAccessList, { data: yearEndPurchaseRows }] = menu ?? await loadMenuAccess()
  const enabledFeatures = featureAccessList.length > 0
    ? featureAccessList.filter((f) => f.enabled).map((f) => f.feature_code)
    : null
  // Resolved with the same predicate the API uses (isPurchaseActive), not a
  // bare status count — a count ignores access_starts_at / access_expires_at /
  // permanent_access, so the sidebar and the routes disagreed about whether an
  // expired purchase still granted year-end.
  const hasYearEndAccess = Boolean(
    hasActiveOneTimePurchase(yearEndPurchaseRows as OneTimePurchaseRow[] | null)
      || enabledFeatures?.includes('year_end.projects'),
  )

  // Direct URL access follows the same commercial matrix as the sidebar. A
  // missing feature is routed to a purchase surface that knows which exact
  // plan, add-on or one-time product contains the requested feature. Full
  // Access is resolved by company_feature_access(), so it never needs a plan.
  if (!isSandbox && requiredRouteFeature) {
    const periodBoundYearEndRoute = requiredRouteFeature === 'year_end.projects'
      || pathname === '/import'
      || pathname.startsWith('/import/')
    let hasRouteAccess = periodBoundYearEndRoute && hasYearEndAccess
    if (!hasRouteAccess) {
      const catalogFeature = featureAccessList.find((feature) => feature.feature_code === requiredRouteFeature)
      // Only a catalogue row that is BOTH enabled and non-degraded may grant
      // access outright. Anything else — feature absent, disabled, or a row
      // from the view fallback that cannot say why — is re-resolved through
      // the canonical RPC, because that is the only path that separates "this
      // company does not have the product" from "the resolver was down".
      // Trusting a bare `enabled === false` here is what turned a transient
      // resolver failure into a paywall for Full Access customers.
      if (catalogFeature?.enabled && !catalogFeature.degraded) {
        hasRouteAccess = true
      } else {
        const routeAccess = await checkFeatureAccess(supabase, companyId, requiredRouteFeature)
        if (routeAccess.reason === 'database_error') {
          throw new Error(`FEATURE_ACCESS_UNAVAILABLE:${requiredRouteFeature}`)
        }
        hasRouteAccess = routeAccess.allowed
      }
    }

    if (!hasRouteAccess) {
      redirect(purchaseHrefForFeature(requiredRouteFeature, pathname))
    }
  }

  // If onboarding incomplete, still render the dashboard — the page component
  // will show the inline onboarding card instead of the normal dashboard content.

  // Use company_name from settings as the display name (companies.name may be stale)
  const displayName = settings?.company_name || companyRow.name
  const companyWithName = { ...companyRow, name: displayName }

  const entityType = companyEntityTypeFromRow(companyId, companyRow.entity_type)

  const resolvedAgentIdentity = await resolveDashboardAgentIdentity(
    supabase, companyId, isSandbox, agentProfileIdentity,
  )

  const canManageAgency = Boolean(agencyMembership)
  // URL wins over the saved preference: company-only routes always render the
  // company sidebar (see lib/workspace/resolve.ts for the full rule).
  const workspaceType = resolveWorkspaceType({
    pathname,
    preferredWorkspaceType: workspacePrefs?.active_workspace_type,
    canManagePlatform,
    canManageAgency,
  })

  const companyContextValue = {
    company: companyWithName,
    role: legacyRoleFromEffectiveRole(activeAccess.effectiveRole) as CompanyRole,
    canWrite: activeAccess.canWrite,
    companies: switcherCompanies(accessibleCompanies, { id: companyId, name: displayName }),
    isTeamMember,
    team,
    isSandbox,
    aiAvailable: isAiConfigured(),
    workspaceType,
    agencyId: agencyMembership?.agency_id ?? workspacePrefs?.active_agency_id ?? null,
    canManageAgency,
    canManagePlatform,
  }

  return (
    <CompanyProvider value={companyContextValue}>
      <AgentSheetProvider
        identity={{
          displayName: resolvedAgentIdentity?.display_name ?? null,
          avatarId: resolvedAgentIdentity?.avatar_id ?? null,
          // Without an AI provider the assistant cannot answer: report it as
          // not set up so every trigger and sparkle button hides itself.
          isVerified: Boolean(resolvedAgentIdentity?.verified_at) && (isAiConfigured() || isSandbox),
        }}
      >
        <CompanyTabSync />
        <div className="min-h-screen bg-background">
          {/* Skip to content link for keyboard/screen reader users */}
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-lg focus:text-sm focus:font-medium"
          >
            Hoppa till innehåll
          </a>
          {getMaintenanceMode() !== 'off' && (
            <MaintenanceBanner
              message={getMaintenanceMessage()}
              readOnly={getMaintenanceMode() === 'read_only'}
            />
          )}
          {isSandbox && <SandboxBanner />}
          <DashboardNav
            companyName={displayName}
            entityType={entityType}
            uncategorizedTransactionCount={uncategorizedCount}
            pendingOperationsCount={pendingOpsCount}
            isSandbox={isSandbox}
            extensionNavItems={getExtensionNavItems()}
            userName={fullName}
            userEmail={user.email ?? null}
            enabledFeatures={enabledFeatures}
            hasYearEndAccess={hasYearEndAccess}
            aiAvailable={isAiConfigured()}
          />
          <main id="main-content" className="safe-area-main-padding md:!pb-0 md:pl-64" role="main">
            <MainContainer companyId={companyId}>{children}</MainContainer>
          </main>
          <AgentTrigger />
          <CommandPalette />
          <SettingsHotkey />
          {settingsModal}
        </div>
        {!isSandbox && (
          <RecaptIdentify
            userId={user.id}
            email={user.email}
            displayName={settings?.company_name || undefined}
          />
        )}
      </AgentSheetProvider>
    </CompanyProvider>
  )
}
