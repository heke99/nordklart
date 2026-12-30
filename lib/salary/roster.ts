import type { SupabaseClient } from '@supabase/supabase-js'

type RosterRow = {
  line_items: unknown[] | null
  line_count: { count: number }[] | null
}

// PostgREST can cap the outer result and each embedded relation separately.
// Compare both counts in the same statement before computing a payment or voucher.
export function completeRoster(rows: RosterRow[] | null, count: number | null) {
  return rows !== null && rows.length === count && rows.every(row =>
    Array.isArray(row.line_items) && row.line_items.length === row.line_count?.[0]?.count
  )
}

export async function bookingRoster(db: SupabaseClient, companyId: string, runId: string) {
  const { data, error, count } = await db
    .from('salary_run_employees')
    .select('*, employee:employees(employment_type), line_items:salary_line_items(*), line_count:salary_line_items(count)', { count: 'exact' })
    .eq('company_id', companyId)
    .eq('salary_run_id', runId)
  return error || !completeRoster(data, count) ? null : data
}
