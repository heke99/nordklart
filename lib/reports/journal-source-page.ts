import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { roundOre } from '@/lib/money'
import { VAT_MOVEMENT_FILTER } from './vat-declaration'

export const journalCursor = z.string().uuid().nullable()
const PAGE_LIMIT = 500

type SourceFilter =
  | { accountNumber: string; fiscalPeriodId: string }
  | { accounts: string[]; start: string; end: string }

type SourceRow = {
  id: string
  debit_amount: number | string | null
  credit_amount: number | string | null
  journal_entries: {
    id: string
    voucher_number: number
    voucher_series: string | null
    entry_date: string
    description: string | null
  }
}

/** Order and resume on the line itself. Multiple lines can share one voucher. */
export async function journalSourcePage(
  supabase: SupabaseClient,
  companyId: string,
  filter: SourceFilter,
  cursor: string | null,
) {
  let query = supabase
    .from('journal_entry_lines')
    .select(`
      id, debit_amount, credit_amount,
      journal_entries!inner(id, voucher_number, voucher_series, entry_date, description)
    `, { count: 'exact' })
    .eq('journal_entries.company_id', companyId)
    .in('journal_entries.status', ['posted', 'reversed'])
    .order('id', { ascending: true })
    .limit(PAGE_LIMIT)

  if ('fiscalPeriodId' in filter) {
    query = query.eq('account_number', filter.accountNumber)
      .eq('journal_entries.fiscal_period_id', filter.fiscalPeriodId)
  } else {
    query = query.in('account_number', filter.accounts)
      .or(VAT_MOVEMENT_FILTER, { referencedTable: 'journal_entries' })
      .gte('journal_entries.entry_date', filter.start)
      .lte('journal_entries.entry_date', filter.end)
  }
  if (cursor) query = query.gt('id', cursor)

  const { data, error, count } = await query
  if (error || !data || count == null || count < data.length || (count > 0 && !data.length)) {
    throw new Error('Kunde inte hämta alla verifikationsrader.')
  }
  const lines = (data as unknown as SourceRow[]).map(row => ({
    journal_entry_line_id: row.id,
    journal_entry_id: row.journal_entries.id,
    voucher_number: row.journal_entries.voucher_number,
    voucher_series: row.journal_entries.voucher_series || 'A',
    date: row.journal_entries.entry_date,
    description: row.journal_entries.description || '',
    debit: roundOre(Number(row.debit_amount) || 0),
    credit: roundOre(Number(row.credit_amount) || 0),
  }))

  // PostgREST can cap the response below PAGE_LIMIT. Its exact count applies
  // after the cursor filter, so the client can also detect inconsistent pages.
  const remaining = count - lines.length
  return { lines, remaining, next_cursor: remaining > 0 ? lines[lines.length - 1].journal_entry_line_id : null }
}
