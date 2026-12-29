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
  const { error: writeError, count } = await db.from('voucher_gap_explanations').insert({
    company_id: companyId,
    user_id: userId,
    fiscal_period_id: entry.fiscal_period_id,
    voucher_series: entry.voucher_series,
    gap_start: entry.voucher_number,
    gap_end: entry.voucher_number,
    explanation: `Automatisk återföring misslyckades för verifikation ${journalEntryId}. Stäm av manuellt.`,
  }, { count: 'exact' })
  if (writeError) throw writeError
  if (count !== 1) throw new Error('Förklaringen kunde inte sparas.')
}
