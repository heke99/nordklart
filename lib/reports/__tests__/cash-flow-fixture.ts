import type { SupabaseClient } from '@supabase/supabase-js'

export type Entry = Record<string, number>

export function booked(entry: Entry, id: string, source_type = 'manual', source_id: string | null = null) {
  return {
    id, source_type, source_id,
    lines: Object.entries(entry).map(([account_number, amount]) =>
      ({ account_number, debit_amount: Math.max(0, amount), credit_amount: Math.max(0, -amount) })),
  }
}

export function cashDb(period: { period_start: string; period_end: string } | null,
  vouchers: ReturnType<typeof booked>[], previous: ReturnType<typeof booked>[] = []) {
  return {
    from(table: string) {
      let isCurrent = false
      let company: string | undefined
      return {
        select() { return this },
        eq(key: string, value: string) {
          if (key === 'fiscal_period_id') isCurrent = true
          if (key === 'company_id') company = value
          return this
        },
        in() { return this },
        neq() { return this },
        order() { return this },
        async range(from: number, to: number) {
          if (!company) throw new Error('Missing company_id')
          if (table !== 'journal_entries') throw new Error(table)
          return { data: (isCurrent ? vouchers : previous).slice(from, to + 1), error: null }
        },
        async single() { return { data: period, error: null } },
      }
    },
  } as unknown as SupabaseClient
}
