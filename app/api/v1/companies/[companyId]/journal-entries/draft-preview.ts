import type { SupabaseClient } from '@supabase/supabase-js'
import type { z } from 'zod'
import type { CreateJournalEntrySchema } from '@/lib/api/schemas'
import { prepareDraftEntry } from '@/lib/bookkeeping/engine'
import { roundOre } from '@/lib/money'

/** One preview for single and batch drafts, validated by the insertion engine. */
export async function previewDraft(
  supabase: SupabaseClient,
  companyId: string,
  input: z.infer<typeof CreateJournalEntrySchema>,
) {
  const { balance, resolvedSeries } = await prepareDraftEntry(supabase, companyId, input)
  return {
    status: 'draft' as const,
    voucher_series: resolvedSeries,
    voucher_number: 0,
    fiscal_period_id: input.fiscal_period_id,
    entry_date: input.entry_date,
    description: input.description,
    source_type: input.source_type ?? 'manual',
    source_id: input.source_id || null,
    notes: input.notes || null,
    lines: input.lines.map((l, i) => ({
      sort_order: i,
      account_number: l.account_number,
      debit_amount: roundOre(l.debit_amount),
      credit_amount: roundOre(l.credit_amount),
      line_description: l.line_description || null,
      currency: l.currency || 'SEK',
      amount_in_currency: l.amount_in_currency == null ? null : roundOre(l.amount_in_currency),
      exchange_rate: l.exchange_rate ?? null,
      tax_code: l.tax_code || null,
      cost_center: l.cost_center || null,
      project: l.project || null,
    })),
    totals: { debit: balance.totalDebit, credit: balance.totalCredit },
  }
}
