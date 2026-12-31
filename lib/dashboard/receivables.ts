import type { SupabaseClient } from '@supabase/supabase-js'
import { remainingReceivableSek } from '@/lib/invoices/outstanding'
import { roundOre } from '@/lib/money'

const unavailable = { error: 'Kundfordringarna kunde inte laddas' } as const

// Request only the first count. Use a unique cursor even if the gateway
// returns fewer than the requested 1,000 rows. Never expose a partial total.
export async function dashboardReceivables(
  supabase: SupabaseClient,
  companyId: string,
  settings: Promise<{ ore_rounding: boolean } | null>,
) {
  let expected: number | null = null
  let cursor: string | undefined
  let unpaidInvoicesCount = 0
  let unpaidInvoicesTotal = 0
  let overdueInvoicesCount = 0
  let overdueInvoicesTotal = 0

  do {
    const query = supabase.from('invoices')
      .select('id, total, total_sek, paid_amount, remaining_amount, currency, exchange_rate, status, ore_rounding',
        cursor ? {} : { count: 'exact' })
      .eq('company_id', companyId)
      .in('status', ['sent', 'overdue', 'partially_paid', 'disputed', 'collection_ready'])
      .is('credited_invoice_id', null).eq('document_type', 'invoice')
      .order('id').limit(1000)
    if (cursor) query.gt('id', cursor)
    const [{ data, error, count }, rounding] = await Promise.all([query, settings])
    if (error || !data) return unavailable
    expected ??= count
    if (expected === null || (!data.length && unpaidInvoicesCount < expected)) return unavailable
    for (const invoice of data) {
      if (!invoice.id || (cursor && invoice.id <= cursor)) return unavailable
      cursor = invoice.id
      const amount = remainingReceivableSek(invoice, rounding)
      if (amount === null) return { error: 'Kontrollera valutakursen för obetalda fakturor.' }
      unpaidInvoicesCount++
      unpaidInvoicesTotal += amount
      if (invoice.status === 'overdue') {
        overdueInvoicesCount++
        overdueInvoicesTotal += amount
      }
    }
  } while (unpaidInvoicesCount < expected)

  if (unpaidInvoicesCount !== expected) return unavailable
  return {
    unpaidInvoicesCount, unpaidInvoicesTotal: roundOre(unpaidInvoicesTotal),
    overdueInvoicesCount, overdueInvoicesTotal: roundOre(overdueInvoicesTotal),
  }
}
