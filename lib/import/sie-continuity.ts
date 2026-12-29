import type { SupabaseClient } from '@supabase/supabase-js'
import { roundOre } from '@/lib/money'
import type { ParsedSIEFile } from './types'

export function closingDifference(parsed: ParsedSIEFile): number {
  return roundOre(parsed.closingBalances.reduce((sum, b) => b.yearIndex === 0 ? sum + b.amount : sum, 0))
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
