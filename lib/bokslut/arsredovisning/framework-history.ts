import type { SupabaseClient } from '@supabase/supabase-js'
import type { FrameworkAssessmentInput } from './framework-assessment'

/** Imports can lack previous_period_id. Existing years disprove an answer,
 * but an incomplete ledger can never prove a company's actual age. */
export async function frameworkHistoryProblem(
  db: SupabaseClient,
  companyId: string,
  answers: FrameworkAssessmentInput,
) {
  const { history, periodStart } = answers
  if (history !== 'first' && history !== 'second') return null
  const limit = history === 'first' ? 1 : 2
  const { count, error } = await db.from('fiscal_periods')
    .select('id', { head: true, count: 'exact' }).eq('company_id', companyId).lt('period_end', periodStart)
  if (error || count == null || !Number.isSafeInteger(count) || count < 0) {
    return { status: 503, reason: 'Tidigare räkenskapsår kunde inte kontrolleras. Försök igen senare.' }
  }
  if (count < limit) return null
  return { status: 422, reason: history === 'first'
    ? 'Bolaget har ett tidigare räkenskapsår. Kontrollera svaret om första året i regelprövningen.'
    : 'Bolaget har minst två tidigare räkenskapsår. Kontrollera svaret om andra året i regelprövningen.' }
}
