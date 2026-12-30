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
 * the fallback verifies reversal parents separately and rejects paged input.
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
      // PostgREST reports null if it could not provide the requested count.
      // Legacy adapters omit it. Reject boundary-sized uncounted responses.
      if (count === null || (data.length >= 1000 && count === undefined)) {
        throw new Error('Antalet kontosummor kunde inte verifieras.')
      }
      // Separate pages could span a booking that changes amounts but not the
      // account count. Discard a capped response and read a single SQL snapshot.
      let rows = data
      if (count != null && count > rows.length) {
        const snapshot = await supabase.rpc('account_period_sums_snapshot', args)
        if (snapshot.error || !Array.isArray(snapshot.data) || snapshot.data.length !== count) {
          throw new Error('Ofullständiga eller ändrade kontosummor.')
        }
        rows = snapshot.data
      }
      for (const row of rows) {
        const debit = Number(row?.debit)
        const credit = Number(row?.credit)
        if (!row?.account_number || sums.has(row.account_number) || row.debit == null || row.credit == null ||
            !Number.isFinite(debit) || !Number.isFinite(credit)) {
          throw new Error('Ogiltiga eller dubbla kontosummor.')
        }
        sums.set(row.account_number, { debit, credit })
      }
      if (count != null && count !== sums.size) throw new Error('Fel antal kontosummor.')
      return sums
    }
    if (error?.code !== 'PGRST202') {
      throw new Error(params.excludeSourceTypes?.length
        ? 'Kunde inte kontrollera vändningar för undantagna verifikationer.'
        : 'Kunde inte läsa kontosummor.')
    }
    if (error) log.warn('account_period_sums unavailable, summing rows', { code: (error as { code?: string }).code })
  }

  const lines = await rowFallback()
  // fetchAllRows reads 1,000 lines per statement. At the boundary the
  // absence of further lines already depends on a second database read.
  if (lines.length >= 1000) throw new Error('Uppdatera databasen för att läsa alla kontosummor samtidigt.')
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
