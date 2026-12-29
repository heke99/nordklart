import type { SupabaseClient } from '@supabase/supabase-js'
import { createLogger } from '@/lib/logger'

const log = createLogger('account-sums')

export type AccountSums = Map<string, { debit: number; credit: number }>

export interface AccountSumsParams {
  companyId: string
  fiscalPeriodId: string
  fromDate?: string | null
  toDate?: string | null
  excludeEntryId?: string | null
  excludeSourceTypes?: readonly string[] | null
}

/**
 * Debit and credit per account for the posted/reversed vouchers of a fiscal
 * period, summed in Postgres (account_period_sums) — one row per account
 * instead of every voucher line.
 *
 * `rowFallback` computes the same sums from rows. It runs only when the RPC is
 * not available (e.g. a database that has not received the migration yet);
 * the fallback verifies reversal parents separately.
 */
export async function fetchAccountSums(
  supabase: SupabaseClient,
  params: AccountSumsParams,
  rowFallback: () => Promise<Array<{ account_number: string; debit_amount: number | string | null; credit_amount: number | string | null; journal_entries?: { reverses_id?: string | null } }>>,
): Promise<AccountSums> {
  const sums: AccountSums = new Map()

  if (typeof (supabase as { rpc?: unknown }).rpc === 'function') {
    const args = {
      p_company_id: params.companyId,
      p_fiscal_period_id: params.fiscalPeriodId,
      p_from_date: params.fromDate ?? null,
      p_to_date: params.toDate ?? null,
      p_exclude_entry_id: params.excludeEntryId ?? null,
      p_exclude_source_types: params.excludeSourceTypes ? [...params.excludeSourceTypes] : null,
    }
    const { data, error, count } = await supabase.rpc('account_period_sums', args, { count: 'exact' })
    if (!error && Array.isArray(data)) {
      type SumRow = { account_number: string; debit: number | string; credit: number | string }
      const add = (rows: SumRow[]) => {
        for (const row of rows) {
          const debit = Number(row.debit)
          const credit = Number(row.credit)
          if (!row.account_number || sums.has(row.account_number) || !Number.isFinite(debit) || !Number.isFinite(credit)) {
            throw new Error('Ogiltiga eller dubbla kontosummor.')
          }
          sums.set(row.account_number, { debit, credit })
        }
      }
      // A server-side row limit can truncate a successful response. Only
      // retry in account order when needed. Never mix in the unsorted page.
      // PostgREST reports null if it could not provide the requested count.
      // Legacy adapters omit it. Reject boundary-sized uncounted responses.
      if (count === null || (data.length >= 1000 && count === undefined)) {
        throw new Error('Antalet kontosummor kunde inte verifieras.')
      }
      if (count != null && count > data.length) {
        while (sums.size < count) {
          const page = await supabase.rpc('account_period_sums', args, { count: 'exact' })
            .order('account_number').range(sums.size, Math.min(count, sums.size + 1000) - 1)
          if (page.error || page.count !== count || !Array.isArray(page.data) || !page.data.length) {
            throw new Error('Ofullständiga eller ändrade kontosummor.')
          }
          add(page.data)
        }
      } else {
        add(data)
      }
      if (count != null && count !== sums.size) throw new Error('Fel antal kontosummor.')
      return sums
    }
    if (params.excludeSourceTypes?.length && error?.code !== 'PGRST202') {
      throw new Error('Kunde inte kontrollera vändningar för undantagna verifikationer.')
    }
    if (error) log.warn('account_period_sums unavailable, summing rows', { code: (error as { code?: string }).code })
  }

  const lines = await rowFallback()
  const excluded = new Set<string>()
  if (params.excludeSourceTypes?.length) {
    const ids = [...new Set(lines.map(l => l.journal_entries?.reverses_id).filter((id): id is string => !!id))]
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100)
      const { data, error } = await supabase.from('journal_entries').select('id, source_type')
        .eq('company_id', params.companyId).in('id', batch)
      if (error || data?.length !== batch.length) throw new Error('Kunde inte kontrollera vändningar.')
      for (const entry of data) if (params.excludeSourceTypes.includes(entry.source_type)) excluded.add(entry.id)
    }
  }
  for (const line of lines) {
    if (excluded.has(line.journal_entries?.reverses_id ?? '')) continue
    const current = sums.get(line.account_number) ?? { debit: 0, credit: 0 }
    current.debit += Number(line.debit_amount) || 0
    current.credit += Number(line.credit_amount) || 0
    sums.set(line.account_number, current)
  }
  return sums
}
