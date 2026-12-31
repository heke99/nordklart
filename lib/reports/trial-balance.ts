import { roundOre } from '@/lib/money'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import { fetchAccountSums } from './account-sums'
import { YEAR_END_CLOSING_SOURCE_TYPES } from './period-account-nets'
import { getOpeningBalances } from './opening-balances'
import type { TrialBalanceRow } from '@/types'

function readChart(supabase: SupabaseClient, companyId: string) {
  return fetchAllRows<{
    account_number: string
    account_name: string
    account_class: number
  }>(({ from, to }) =>
    supabase
      .from('chart_of_accounts')
      .select('account_number, account_name, account_class')
      .eq('company_id', companyId)
      .order('id', { ascending: true }).range(from, to)
  )
}

// Created per render. Both bounded windows use the same opening voucher,
// dates and account classifications. Empty reports never load the chart.
export function createResultKpiContext(supabase: SupabaseClient, period: {
  id: string
  company_id: string
  period_start: string
  period_end: string
  opening_balance_entry_id: string | null
}) {
  let chart: ReturnType<typeof readChart> | undefined
  return {
    period,
    supabase,
    accounts: () => chart ??= readChart(supabase, period.company_id),
  }
}

export type ResultKpiContext = ReturnType<typeof createResultKpiContext>

export function checkedKpiPeriod(
  kpi: ResultKpiContext, supabase: SupabaseClient, companyId: string, periodId: string,
) {
  const { period } = kpi
  if (kpi.supabase !== supabase || period.company_id !== companyId || period.id !== periodId ||
    period.opening_balance_entry_id === undefined) {
    throw new Error('Räkenskapsåret kunde inte läsas.')
  }
  return period
}

/**
 * Generate trial balance (Saldobalans) for a fiscal period or a date range
 * inside one.
 *
 * Computes IB (ingående balans), period movements, and UB (utgående balans)
 * per BFNAR 2013:2 requirements. Uses the opening_balance_entry set by
 * year-end closing when available; falls back to summing prior-period entries.
 *
 * When `fromDate`/`toDate` are passed, they must lie inside the fiscal
 * period. The function rolls the IB forward from `period_start` to
 * `fromDate − 1` (so "opening" reflects the state at `fromDate`) and limits
 * period activity to `[fromDate, toDate]`. Defaults equal `period_start` and
 * `period_end` — identical to the no-options behaviour.
 *
 * Uses joined queries with pagination to handle any number of entries.
 * Avoids the broken .in(entryIds) pattern that silently truncated at 1000 rows.
 */
export async function generateTrialBalance(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
  options?: {
    kpi?: ResultKpiContext
    readOpening?: typeof getOpeningBalances
    excludeYearEndClosing?: boolean
    fromDate?: string
    toDate?: string
  }
): Promise<{
  rows: TrialBalanceRow[]
  totalDebit: number
  totalCredit: number
  isBalanced: boolean
}> {

  // Fetch period for opening balance computation
  const kpi = options?.kpi
  const period = kpi ? checkedKpiPeriod(kpi, supabase, companyId, fiscalPeriodId) : (await supabase
    .from('fiscal_periods')
    .select('period_start, period_end, opening_balance_entry_id')
    .eq('id', fiscalPeriodId)
    .eq('company_id', companyId)
    .single()).data

  // ── Opening balances (IB) at period_start ──────────────────────
  const { balances: openingBalances, obEntryId } = kpi
    ? { balances: new Map<string, { debit: number; credit: number }>(), obEntryId: kpi.period.opening_balance_entry_id }
    : await (options?.readOpening ?? getOpeningBalances)(supabase, companyId, period)

  // Report only. An explicit opening voucher always takes precedence.
  let unclosed = 0
  if (period && !obEntryId && roundOre([...openingBalances.values()].reduce(
    (sum, line) => sum + line.debit - line.credit, 0)) !== 0) {
    const { data, error } = await supabase.rpc('unclosed_prior_result', {
      p_company_id: companyId, p_period_start: period.period_start,
    })
    if (error) throw new Error(error.message)
    unclosed = roundOre(Number(data))
  }

  // ── Roll IB forward from period_start up to fromDate ───────────
  // When the caller requests a sub-range starting after period_start, the
  // "opening" of that window must include all activity since the period
  // started. We additively fold those lines into openingBalances so the
  // downstream IB/period split stays correct without changing call sites.
  // The dashboard's movement-only reader deliberately omits opening
  // balances. Fetching earlier months to rebuild them is unnecessary.
  if (
    options?.fromDate &&
    !kpi &&
    period?.period_start &&
    options.fromDate > period.period_start
  ) {
    const dayBefore = new Date(Date.parse(`${options.fromDate}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
    const priorSums = await fetchAccountSums(
      supabase,
      {
        companyId,
        fiscalPeriodId,
        fromDate: period.period_start,
        toDate: dayBefore,
        excludeEntryId: obEntryId ?? null,
        excludeSourceTypes: options?.excludeYearEndClosing ? YEAR_END_CLOSING_SOURCE_TYPES : null,
      },
      () => fetchAllRows<{
      account_number: string
      debit_amount: number
      credit_amount: number
    }>(({ from, to }) => {
      let query = supabase
        .from('journal_entry_lines')
        .select('account_number, debit_amount, credit_amount, journal_entries!inner(company_id, fiscal_period_id, status, reverses_id, source_type, entry_date)')
        .eq('journal_entries.company_id', companyId)
        .eq('journal_entries.fiscal_period_id', fiscalPeriodId)
        .in('journal_entries.status', ['posted', 'reversed'])
        .gte('journal_entries.entry_date', period.period_start)
        .lt('journal_entries.entry_date', options.fromDate)

      if (obEntryId) {
        query = query.neq('journal_entry_id', obEntryId)
      }

      if (options?.excludeYearEndClosing) {
        query = query
          .neq('journal_entries.source_type', 'year_end')
          .neq('journal_entries.source_type', 'year_end_closing')
      }

      return query.order('id', { ascending: true }).range(from, to)
    }),
    )

    for (const [accountNumber, sums] of priorSums) {
      const existing = openingBalances.get(accountNumber) || { debit: 0, credit: 0 }
      existing.debit += sums.debit
      existing.credit += sums.credit
      openingBalances.set(accountNumber, existing)
    }
  }

  // ── Period lines (excluding opening balance entry) ─────────────
  // If year-end closing set an OB entry, exclude it from period lines so
  // its values aren't double-counted (they're already captured as IB).
  // Race condition note: if year-end closing runs concurrently and sets
  // obEntryId between the period query and this query, the OB entry could
  // be missed from both IB and period. The window is sub-second and the
  // consequence is a single stale report — acceptable.
  const periodBalances = await fetchAccountSums(
    supabase,
    {
      companyId,
      fiscalPeriodId,
      fromDate: options?.fromDate ?? null,
      toDate: options?.toDate ?? null,
      excludeEntryId: obEntryId ?? null,
      excludeSourceTypes: options?.excludeYearEndClosing ? YEAR_END_CLOSING_SOURCE_TYPES : null,
    },
    () => fetchAllRows<{
    account_number: string
    debit_amount: number
    credit_amount: number
  }>(({ from, to }) => {
    let query = supabase
      .from('journal_entry_lines')
      .select('account_number, debit_amount, credit_amount, journal_entries!inner(company_id, fiscal_period_id, status, reverses_id, source_type, entry_date)')
      .eq('journal_entries.company_id', companyId)
      .eq('journal_entries.fiscal_period_id', fiscalPeriodId)
      .in('journal_entries.status', ['posted', 'reversed'])

    // Date filters are only applied when the caller explicitly asks. The
    // period itself is already enforced via the fiscal_period_id join, so
    // adding redundant entry_date bounds for the default case would just
    // increase query complexity (and break older mocks that don't stub gte
    // /lte). The fiscal_period_id constraint plus a CHECK on entry_date in
    // the engine keep activity inside the period.
    if (options?.fromDate) {
      query = query.gte('journal_entries.entry_date', options.fromDate)
    }
    if (options?.toDate) {
      query = query.lte('journal_entries.entry_date', options.toDate)
    }

    if (obEntryId) {
      query = query.neq('journal_entry_id', obEntryId)
    }

    if (options?.excludeYearEndClosing) {
      query = query
        .neq('journal_entries.source_type', 'year_end')
        .neq('journal_entries.source_type', 'year_end_closing')
    }

    return query.order('id', { ascending: true }).range(from, to)
  }),
  )

  if (periodBalances.size === 0 && openingBalances.size === 0) {
    return { rows: [], totalDebit: 0, totalCredit: 0, isBalanced: true }
  }

  // Get account names
  const accounts = kpi ? await kpi.accounts() : await readChart(supabase, companyId)

  const accountMap = new Map<string, { name: string; class: number }>()
  for (const acc of accounts) {
    accountMap.set(acc.account_number, {
      name: acc.account_name,
      class: acc.account_class,
    })
  }

  // Merge account numbers from both opening and period
  const allAccountNumbers = new Set([...openingBalances.keys(), ...periodBalances.keys()])

  // Build rows: IB + period = UB
  const rows: TrialBalanceRow[] = []
  for (const accountNumber of allAccountNumbers) {
    const opening = openingBalances.get(accountNumber) || { debit: 0, credit: 0 }
    const periodActivity = periodBalances.get(accountNumber) || { debit: 0, credit: 0 }
    const accountInfo = accountMap.get(accountNumber) || {
      name: `Konto ${accountNumber}`,
      class: parseInt(accountNumber[0]) || 0,
    }

    rows.push({
      account_number: accountNumber,
      account_name: accountInfo.name,
      account_class: accountInfo.class,
      opening_debit: Math.round(opening.debit * 100) / 100,
      opening_credit: Math.round(opening.credit * 100) / 100,
      period_debit: Math.round(periodActivity.debit * 100) / 100,
      period_credit: Math.round(periodActivity.credit * 100) / 100,
      closing_debit: Math.round((opening.debit + periodActivity.debit) * 100) / 100,
      closing_credit: Math.round((opening.credit + periodActivity.credit) * 100) / 100,
    })
  }

  rows.sort((a, b) => a.account_number.localeCompare(b.account_number))

  if (unclosed) {
    const debit = Math.max(0, -unclosed)
    const credit = Math.max(0, unclosed)
    rows.push({
      account_number: '', account_class: 2, account_name: 'Preliminärt resultat från tidigare låsta år',
      opening_debit: debit, opening_credit: credit, period_debit: 0, period_credit: 0,
      closing_debit: debit, closing_credit: credit,
    })
  }
  const totalDebit = Math.round(rows.reduce((sum, r) => sum + r.closing_debit, 0) * 100) / 100
  const totalCredit = Math.round(rows.reduce((sum, r) => sum + r.closing_credit, 0) * 100) / 100

  return {
    rows,
    totalDebit,
    totalCredit,
    isBalanced: roundOre(totalDebit - totalCredit) === 0,
  }
}
