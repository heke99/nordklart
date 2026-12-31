import type { SupabaseClient } from '@supabase/supabase-js'
import { countedRows } from '@/lib/supabase/counted-rows'

/**
 * Get opening balances (ingående balans) for a fiscal period.
 *
 * Uses the opening_balance_entry set by year-end closing when available
 * (O(accounts) — typically ~50 rows). Falls back to a server-side
 * aggregate via the compute_prior_opening_balances_snapshot RPC when no OB entry
 * is set, which returns one row per balance-sheet account (class 1-2)
 * regardless of how many prior journal lines there are.
 *
 * Returns per-account debit/credit opening balances and the OB entry ID
 * (if any) so the caller can exclude it from period queries to prevent
 * double-counting.
 *
 * NOTE: The account range filter (accountFrom/accountTo in the GL) is
 * applied post-hoc by the caller, not here. This is consistent with the
 * existing behavior and avoids complicating the queries for the common
 * unfiltered case.
 */
export async function getOpeningBalances(
  supabase: SupabaseClient,
  companyId: string,
  period: { period_start: string; opening_balance_entry_id: string | null; require_complete?: boolean } | null
): Promise<{
  balances: Map<string, { debit: number; credit: number }>
  obEntryId: string | null
}> {
  const balances = new Map<string, { debit: number; credit: number }>()

  if (!period) {
    return { balances, obEntryId: null }
  }

  const obEntryId = period.opening_balance_entry_id

  if (obEntryId) {
    // Use the explicit opening balance entry (set by year-end closing).
    // Every report must check the count even for a short first page.
    const readLines = async ({ from, to }: { from: number; to: number }) => {
      const page = await supabase
        .from('journal_entry_lines')
        .select('id, account_number, debit_amount, credit_amount, journal_entries!inner(company_id)',
          { count: 'exact' })
        .eq('journal_entry_id', obEntryId)
        .eq('journal_entries.company_id', companyId)
        .order('id', { ascending: true }).range(from, to)
      if (!page.error && !Array.isArray(page.data)) throw new Error('Svar saknas för ingående balans.')
      return page
    }
    const obLines = await countedRows(readLines)
    if (period.require_complete && !obLines.length) throw new Error('Ingående balans saknar verifikationsrader.')

    for (const line of obLines) {
      const existing = balances.get(line.account_number) || { debit: 0, credit: 0 }
      existing.debit += Number(line.debit_amount) || 0
      existing.credit += Number(line.credit_amount) || 0
      balances.set(line.account_number, existing)
    }
  } else {
    // Fallback: server-side aggregate of all prior posted/reversed lines.
    // The RPC filters to balance-sheet accounts (class 1-2) and returns
    // one row per account. P&L accounts (class 3-8) reset to zero at each
    // year transition — their balances are absorbed into årets resultat
    // (2099) and rolled into equity, so carrying them forward as IB would
    // violate BFNAR 2013:2. Filtering them in SQL keeps the payload small
    // and the round-trip count at one regardless of history size.
    const args = { p_company_id: companyId, p_period_start: period.period_start }
    type PriorRow = { account_number: string; debit: number | string; credit: number | string }
    const readPrior = async ({ from, to }: { from: number; to: number }) => {
      const page = await supabase.rpc('compute_prior_opening_balances', args,
        { count: 'exact' })
        .order('account_number').range(from, to)
      if (!page.error && !Array.isArray(page.data)) throw new Error('Svar saknas för ingående balans.')
      return page
    }
    const snapshot = await supabase.rpc('compute_prior_opening_balances_snapshot', args)
    let allRows: PriorRow[]
    if (snapshot.error?.code === 'PGRST202' || snapshot.error?.code === '42883') {
      // Older database during rollout. Short pages are not proof of completeness.
      allRows = await countedRows<PriorRow>(readPrior, row => row.account_number)
    } else {
      if (snapshot.error) throw new Error(snapshot.error.message)
      if (!Array.isArray(snapshot.data)) throw new Error('Svar saknas för ingående balans.')
      allRows = snapshot.data
    }

    for (const row of allRows) {
      if (!row?.account_number || balances.has(row.account_number)) {
        throw new Error('Ingående balans saknar kontonummer eller innehåller samma konto flera gånger.')
      }
      if (![row.debit, row.credit].every(value =>
        (typeof value === 'number' || (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value))) &&
        Number.isFinite(Number(value)))) {
        throw new Error('Ingående balans innehåller ett ogiltigt belopp.')
      }
      balances.set(row.account_number, { debit: Number(row.debit), credit: Number(row.credit) })
    }
  }

  return { balances, obEntryId }
}

/** One request only. Month-to-date rolls the map forward and must not mutate year-to-date. */
export function createOpeningBalanceReader(): typeof getOpeningBalances {
  const reads = new Map<string, ReturnType<typeof getOpeningBalances>>()
  return async (client, companyId, period) => {
    const key = JSON.stringify([companyId, period?.period_start, period?.opening_balance_entry_id, period?.require_complete])
    let pending = reads.get(key)
    if (!pending) {
      pending = getOpeningBalances(client, companyId, period)
      reads.set(key, pending)
    }
    const { balances, obEntryId } = await pending
    return {
      balances: new Map([...balances].map(([account, line]) => [account, { ...line }] as const)),
      obEntryId,
    }
  }
}
