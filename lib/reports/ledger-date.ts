import { stockholmToday } from '@/lib/dates/stockholm'
import type { SupabaseClient } from '@supabase/supabase-js'

export function validBalanceDate(date: string) {
  const value = new Date(date)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(value.getTime()) &&
    value.toISOString().slice(0, 10) === date && date <= stockholmToday()
}

export class InvalidBalanceDate extends Error {}

export async function ledgerBalanceDate(
  supabase: SupabaseClient, companyId: string, periodId: string, asOfDate?: string,
) {
  const { data: period, error: periodError } = await supabase
    .from('fiscal_periods')
    .select('period_start, period_end')
    .eq('id', periodId)
    .eq('company_id', companyId)
    .single()
  if (periodError || !period) {
    throw new Error(`Räkenskapsperioden kunde inte läsas: ${periodError?.message ?? 'saknas'}`)
  }

  const today = stockholmToday()
  const effectiveAsOf =
    asOfDate ?? (period.period_end < today ? (period.period_end as string) : today)

  if (!validBalanceDate(effectiveAsOf) || effectiveAsOf < period.period_start || effectiveAsOf > period.period_end) {
    throw new InvalidBalanceDate('Avstämningsdatumet måste ligga inom räkenskapsåret.')
  }
  return effectiveAsOf
}
