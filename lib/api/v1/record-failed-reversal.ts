import type { SupabaseClient } from '@supabase/supabase-js'

/** Document the actual voucher affected. Never substitute another series. */
export async function recordFailedReversal(
  db: SupabaseClient, companyId: string, userId: string, journalEntryId: string,
) {
  const { data: entry, error } = await db.from('journal_entries')
    .select('fiscal_period_id, voucher_series, voucher_number')
    .eq('company_id', companyId).eq('id', journalEntryId).single()
  if (error) throw error
  if (!entry?.voucher_series || !entry.voucher_number) throw new Error('Verifikationsserie eller nummer saknas.')
  // The number exists and is still posted. A gap explanation for that
  // number is both incorrect and rejected by the gap validation trigger.
  const { error: writeError, count } = await db.from('audit_log').insert({
    company_id: companyId,
    user_id: userId,
    actor_id: userId,
    action: 'INTEGRITY_FAILURE',
    table_name: 'journal_entries',
    record_id: journalEntryId,
    new_state: {
      reason: 'TX_CATEGORIZE_REVERSAL_FAILED',
      fiscal_period_id: entry.fiscal_period_id,
      voucher_series: entry.voucher_series,
      voucher_number: entry.voucher_number,
    },
    description: `Automatisk återföring misslyckades för verifikation ${journalEntryId}. Stäm av manuellt.`,
  }, { count: 'exact' })
  if (writeError) throw writeError
  if (count !== 1) throw new Error('Revisionsposten kunde inte sparas.')
}
