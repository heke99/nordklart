import type { SupabaseClient } from '@supabase/supabase-js'
import { roundOre } from '@/lib/money'
import { getEffectiveOpeningBalances } from './sie-parser'
import { balanceAccountTest } from './sie-reconciliation'
import type { ParsedSIEFile, SIEBalance } from './types'

// SIE4 may omit #UB. Compute each balance from IB and the signed
// movements. The finalize RPC still compares these to the posted ledger.
export function currentYearClosingBalances(parsed: ParsedSIEFile): SIEBalance[] {
  const closing = parsed.closingBalances.filter(b => b.yearIndex === 0)
  if (closing.length || !parsed.vouchers.length) return closing

  const isBalanceSheetAccount = balanceAccountTest(parsed)
  const totals = new Map<string, number>()
  function add({ account, amount }: { account: string; amount: number }) {
    if (isBalanceSheetAccount(account)) totals.set(account, (totals.get(account) ?? 0) + amount)
  }
  for (const balance of getEffectiveOpeningBalances(parsed).balances) add(balance)
  for (const voucher of parsed.vouchers) {
    for (const line of voucher.lines) add(line)
  }
  return Array.from(totals, ([account, amount]) => ({ yearIndex: 0, account, amount: roundOre(amount) }))
}

export function closingDifference(parsed: ParsedSIEFile, balances = currentYearClosingBalances(parsed)): number {
  if (balances.length) return roundOre(balances.reduce((sum, b) => sum + b.amount, 0))
  return roundOre(parsed.resultBalances.reduce((sum, b) => b.yearIndex === 0 ? sum - b.amount : sum, 0))
}

/** An unclosed result is not a rounding line on 2099. If a later period
 * exists, stop before creating the import year or modifying accounts. */
export async function checkSieCarryForward(db: SupabaseClient, companyId: string, parsed: ParsedSIEFile) {
  const end = parsed.stats.fiscalYearEnd
  if (!end || !closingDifference(parsed)) return null
  const { data, error } = await db.from('fiscal_periods').select('id')
    .eq('company_id', companyId).gt('period_start', end).order('period_start').limit(1).maybeSingle()
  if (error) throw error
  return data ? 'SIE_CONTINUITY: Utgående balans är inte avslutad. Kontrollera årets resultat innan nästa års ingående balans förs över.' : null
}

export function sieFailureCode(errors: string[]) {
  if (errors.some(error => error.includes('SIE_NEXT_PERIOD_LOCKED:'))) return 'SIE_NEXT_PERIOD_LOCKED'
  if (errors.some(error => error.includes('SIE_CONTINUITY:'))) return 'SIE_CONTINUITY'
  return 'SIE_IMPORT_FAILED'
}
