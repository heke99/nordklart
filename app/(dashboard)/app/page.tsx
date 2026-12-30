import { dashboardCompany, dashboardSession, dashboardSettings } from '@/lib/supabase/dashboard-session'
import { SessionUnavailable } from '@/components/dashboard/SessionUnavailable'
import { redirect } from 'next/navigation'
import DashboardContent from '@/components/dashboard/DashboardContent'
import { roundOre, sumOre } from '@/lib/money'
import { sumReceivablesSek } from '@/lib/invoices/outstanding'
import { ensureSandboxAgentProfile } from '@/lib/sandbox/ensure-agent'
import { getWorklistCounts, listSuggestedMatches } from '@/lib/worklist'
import { resolveDashboardWorkspaceState } from '@/lib/dashboard/workspace-state'
import { generateResultatrapport, readOpeningForResultKpis } from '@/lib/reports/resultatrapport'
import { stockholmToday, stockholmStartOfMonth } from '@/lib/dates/stockholm'
import type { Deadline } from '@/types'

export const dynamic = 'force-dynamic'

// Home route = Översikt. A provisioned company can always reach the dashboard;
// optional onboarding is shown as inline next steps and never blocks accounting.

export default async function DashboardPage() {
  const { supabase, user, unavailable } = await dashboardSession()
  if (unavailable) return <SessionUnavailable />
  if (!user) {
    redirect('/login')
  }

  // user_preferences + resolveCompanyAccess is the single access source for
  // direct members, agency staff and platform admins.
  const { companyId } = await dashboardCompany(supabase, user.id)
  if (!companyId) redirect('/onboarding')

  // Date boundaries in Europe/Stockholm (R21) — never raw UTC days.
  const now = new Date()
  const today = stockholmToday(now)
  const startOfMonthStr = stockholmStartOfMonth(now)
  const nextWeek = stockholmToday(new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000))

  // Only the result reports depend on the fiscal period. Start the rest
  // immediately and allow the reports to finish while slower reads wait.
  const [
    { ytd, mtd, fiscalYearStart, resultError },
    settings,
    { data: customerActivity },
    { data: invoiceActivity },
    { data: receiptActivity },
    { data: transactionActivity },
    unpaidInvoicesResult,
    bankConnectionsResult,
    { data: deadlines },
    { data: sieImportActivity },
    { count: staleUncategorizedCount },
    { data: skatteverketTokenActivity },
    { data: agentProfile },
    { data: postedActivity },
    worklist,
    suggestedMatches,
  ] = await Promise.all([
    dashboardResults(supabase, companyId, today, startOfMonthStr),
    dashboardSettings(supabase, companyId),
    // Workspace progress needs presence only. Stop at one matching row,
    // keeping the exact count below for the visible stale transaction badge.
    supabase.from('customers').select('company_id').eq('company_id', companyId).limit(1),
    supabase.from('invoices').select('company_id').eq('company_id', companyId).limit(1),
    supabase.from('receipts').select('company_id').eq('company_id', companyId).limit(1),
    supabase.from('transactions').select('company_id').eq('company_id', companyId).limit(1),
    // Unpaid AR (R18): every open status, remaining_amount not invoice total.
    supabase
      .from('invoices')
      .select('total, total_sek, paid_amount, remaining_amount, currency, exchange_rate, vat_amount, vat_amount_sek, status, ore_rounding')
      .eq('company_id', companyId)
      .in('status', ['sent', 'overdue', 'partially_paid', 'disputed', 'collection_ready'])
      .is('credited_invoice_id', null).eq('document_type', 'invoice'),
    supabase.from('bank_connections').select('id, accounts_data, status, consent_expires, bank_name, last_synced_at').eq('company_id', companyId).eq('status', 'active'),
    supabase.from('deadlines').select('*, customer:customers(id, name)').eq('company_id', companyId).eq('is_completed', false)
      .or(`due_date.lt.${today},due_date.lte.${nextWeek}`).order('due_date', { ascending: true }),
    supabase.from('sie_imports').select('company_id').eq('company_id', companyId).eq('status', 'completed').limit(1),
    supabase.from('transactions').select('*', { count: 'exact', head: true }).eq('company_id', companyId).is('journal_entry_id', null).eq('is_ignored', false).is('is_business', null).lt('date', new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]),
    // Skatteverket connection status is COMPANY-scoped: the token authorizes
    // filings for this company's org number (unique per company_id since the
    // multi-tenant refactor). Filtering by user_id showed "connected" for the
    // wrong company when a user works across multiple companies. Reads go
    // through the metadata view — the token table itself is service-role only.
    supabase.from('skatteverket_connections_v').select('company_id').eq('company_id', companyId).limit(1),
    supabase.from('agent_profiles').select('verified_at').eq('company_id', companyId).maybeSingle(),
    // Workspace state only needs to know whether any posted entry exists.
    supabase.from('journal_entries').select('id').eq('company_id', companyId).eq('status', 'posted').limit(1),
    // Pending-work counts + suggested matches come from lib/worklist — the
    // same source as the sidebar badges, so the numbers can never diverge.
    getWorklistCounts(supabase, companyId),
    listSuggestedMatches(supabase, companyId, 5),
  ])

  // Sandbox sessions that pre-date the agent_profile seeding step would
  // otherwise still see the optional "Bygg din bokföringsassistent" hero.
  // Backfill here so the next render sees a verified profile and treats the
  // sandbox as fully set up.
  let effectiveAgentVerified = agentProfile?.verified_at ?? null
  if (settings?.is_sandbox === true && !effectiveAgentVerified) {
    await ensureSandboxAgentProfile(supabase, companyId)
    const { data: refreshed } = await supabase
      .from('agent_profiles')
      .select('verified_at')
      .eq('company_id', companyId)
      .maybeSingle()
    effectiveAgentVerified = refreshed?.verified_at ?? null
  }

  const agentBuilt = Boolean(effectiveAgentVerified)

  // A provisioned company should always land on /app. Bank, SIE,
  // Skatteverket and assistant setup are optional dashboard actions, not
  // routing gates. Keep the state in one helper so UI and progress cards do
  // not drift apart.
  const workspaceState = resolveDashboardWorkspaceState({
    customerCount: customerActivity?.length ?? null,
    invoiceCount: invoiceActivity?.length ?? null,
    receiptCount: receiptActivity?.length ?? null,
    transactionCount: transactionActivity?.length ?? null,
    postedEntriesCount: postedActivity?.length ?? null,
    sieImportCount: sieImportActivity?.length ?? null,
    bankConnectionCount: bankConnectionsResult.data?.length ?? 0,
    skatteverketTokenCount: skatteverketTokenActivity?.length ?? null,
  })

  // Load errors are surfaced as errors, never silently rendered as 0 kr (R20).
  const dataErrors: { result?: string; invoices?: string; bank?: string } = {}

  if (resultError) dataErrors.result = resultError

  // Unpaid AR (R18): remaining_amount per open invoice, converted to SEK.
  const unpaidInvoices = unpaidInvoicesResult.data
  if (unpaidInvoicesResult.error) {
    dataErrors.invoices = 'Kundfordringarna kunde inte laddas'
  }
  const unpaidTotal = sumReceivablesSek(unpaidInvoices ?? [], settings)
  if (unpaidTotal === null) dataErrors.invoices = 'Kontrollera valutakursen för obetalda fakturor.'

  const unpaidVatTotal = (unpaidInvoices || []).reduce(
    (sum, inv) => sum + Number(inv.vat_amount_sek || inv.vat_amount || 0),
    0
  )

  const overdueCount = (unpaidInvoices || []).filter(
    (inv) => inv.status === 'overdue'
  ).length

  // Bank liquidity (R19): dedupe accounts across (re)connected connections by
  // IBAN/uid so a reconnect never double-counts, and surface freshness.
  const bankConnections = bankConnectionsResult.data
  if (bankConnectionsResult.error) {
    dataErrors.bank = 'Banksaldot kunde inte laddas'
  }
  const nowMs = new Date().getTime()
  let bankBalance: number | null = null
  let bankBalanceStale = false
  let bankBalanceAsOf: string | null = null
  if (bankConnections && bankConnections.length > 0) {
    type AccountData = {
      uid?: string
      iban?: string
      balance?: number
      currency?: string
      balance_updated_at?: string
      enabled?: boolean
    }
    const seen = new Map<string, AccountData & { last_synced_at: string | null }>()
    for (const conn of bankConnections) {
      const accounts = (conn.accounts_data as AccountData[] | null) || []
      for (const acc of accounts) {
        if (acc.enabled === false) continue
        const key = (acc.iban?.replace(/\s+/g, '').toUpperCase() || acc.uid || '') as string
        if (!key) continue
        const existing = seen.get(key)
        const candidate = { ...acc, last_synced_at: (conn.last_synced_at as string | null) ?? null }
        if (
          !existing ||
          (candidate.balance_updated_at ?? '') > (existing.balance_updated_at ?? '')
        ) {
          seen.set(key, candidate)
        }
      }
    }
    if (seen.size > 0) {
      bankBalance = [...seen.values()].reduce((sum, acc) => sum + (acc.balance || 0), 0)
      const updatedDates = [...seen.values()]
        .map((a) => a.balance_updated_at ?? a.last_synced_at)
        .filter((d): d is string => Boolean(d))
      bankBalanceAsOf = updatedDates.length > 0 ? updatedDates.reduce((a, b) => (a < b ? a : b)) : null
      // Cached balance older than 48h is flagged stale.
      bankBalanceStale =
        bankBalanceAsOf !== null &&
        nowMs - new Date(bankBalanceAsOf).getTime() > 48 * 60 * 60 * 1000
    }
  }

  const expiringBankConnections = (bankConnections || [])
    .filter(conn => {
      if (!conn.consent_expires) return false
      const daysLeft = Math.ceil(
        (new Date(conn.consent_expires).getTime() - nowMs) / (1000 * 60 * 60 * 24)
      )
      return daysLeft > 0 && daysLeft <= 14
    })
    .map(conn => ({
      id: conn.id as string,
      bank_name: conn.bank_name as string,
      days_left: Math.ceil(
        (new Date(conn.consent_expires!).getTime() - nowMs) / (1000 * 60 * 60 * 24)
      ),
    }))

  return (
    <DashboardContent
      companyId={companyId}
      agentBuilt={agentBuilt}
      summary={{
        ytd,
        mtd,
        fiscalYearStart,
        dataErrors,
        unpaidInvoicesCount: (unpaidInvoices || []).length,
        unpaidInvoicesTotal: unpaidTotal ?? 0,
        unpaidVatTotal,
        overdueInvoicesCount: overdueCount,
        bankBalance,
        bankBalanceStale,
        bankBalanceAsOf,
        expiringBankConnections,
        deadlines: (deadlines || []) as Deadline[],
        staleUncategorizedCount: staleUncategorizedCount || 0,
      }}
      worklist={worklist}
      suggestedMatches={suggestedMatches}
      onboardingProgress={workspaceState.onboardingProgress}
      isEmptyWorkspace={workspaceState.isEmptyWorkspace}
    />
  )
}

type ResultReport = Awaited<ReturnType<typeof generateResultatrapport>>

// Include financial items, dispositions and taxes. The report engine
// excludes closing entries and 8999, just as on the formal report.
function resultTotals(report: ResultReport) {
  const sumClasses = (classes: number[]) =>
    sumOre(
      report.groups
        .filter(group => classes.includes(group.class))
        .map(group => group.subtotal_current),
    )
  return {
    income: sumClasses([3]),
    expenses: roundOre(-sumClasses([4, 5, 6, 7, 8])),
    net: report.net_result_current,
  }
}

async function dashboardResults(
  supabase: Parameters<typeof generateResultatrapport>[0],
  companyId: string,
  today: string,
  startOfMonth: string,
) {
  // Active fiscal period (R15): YTD follows the company's räkenskapsår —
  // which may be broken (brutet) — not the calendar year.
  const { data: activePeriod, error: activePeriodError } = await supabase
    .from('fiscal_periods')
    .select('id, period_start, period_end')
    .eq('company_id', companyId)
    .lte('period_start', today)
    .order('period_start', { ascending: false })
    .limit(1)
    .maybeSingle()

  const zero = { income: 0, expenses: 0, net: 0 }
  if (activePeriodError) {
    return { ytd: zero, mtd: zero, fiscalYearStart: null, resultError: 'Räkenskapsåret kunde inte läsas' }
  }
  if (!activePeriod) return { ytd: zero, mtd: zero, fiscalYearStart: null }

  const fiscalYearStart = activePeriod.period_start as string
  const toDate = today <= activePeriod.period_end ? today : activePeriod.period_end as string
  const options = { readOpening: readOpeningForResultKpis, toDate }
  try {
    const year = generateResultatrapport(supabase, companyId, activePeriod.id, options)
    // In the first month of a fiscal year both windows start on the same
    // date. Reuse the same result, including for a mid-month incorporation.
    const month = startOfMonth <= fiscalYearStart
      ? year
      : generateResultatrapport(supabase, companyId, activePeriod.id, { ...options, fromDate: startOfMonth })
    const [yearReport, monthReport] = await Promise.all([year, month])
    return { ytd: resultTotals(yearReport), mtd: resultTotals(monthReport), fiscalYearStart }
  } catch {
    return { ytd: zero, mtd: zero, fiscalYearStart, resultError: 'Resultatet kunde inte laddas' }
  }
}
