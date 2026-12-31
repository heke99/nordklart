import type { SupabaseClient } from '@supabase/supabase-js'
import type { DashboardWorkspaceCounts } from './workspace-state'

const fields = ['customers', 'invoices', 'receipts', 'transactions', 'posted', 'sie_imports', 'skatteverket'] as const
type Activity = Record<typeof fields[number], boolean>

function isActivity(data: unknown): data is Activity {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false
  const record = data as Record<string, unknown>
  return fields.every(key => Object.hasOwn(record, key) && typeof record[key] === 'boolean')
}

/** One snapshot for the presence flags. Bank status still comes from the actual connections. */
export async function dashboardActivity(
  supabase: SupabaseClient,
  companyId: string,
): Promise<DashboardWorkspaceCounts> {
  try {
    const { data, error } = await supabase.rpc('dashboard_activity', { p_company_id: companyId }, { get: true })
    if (!error && isActivity(data)) {
      return {
        customerCount: Number(data.customers),
        invoiceCount: Number(data.invoices),
        receiptCount: Number(data.receipts),
        transactionCount: Number(data.transactions),
        postedEntriesCount: Number(data.posted),
        sieImportCount: Number(data.sie_imports),
        skatteverketTokenCount: Number(data.skatteverket),
      }
    }
  } catch {
    // Use the same fallback for transport exceptions as for a missing or failed RPC.
  }

  // Discard the entire incomplete snapshot. Keep the individual reads independent
  // so one unavailable category does not hide activity in any of the others.
  const [customers, invoices, receipts, transactions, posted, imports, skatteverket] = await Promise.all([
    supabase.from('customers').select('company_id').eq('company_id', companyId).limit(1),
    supabase.from('invoices').select('company_id').eq('company_id', companyId).limit(1),
    supabase.from('receipts').select('company_id').eq('company_id', companyId).limit(1),
    supabase.from('transactions').select('company_id').eq('company_id', companyId).limit(1),
    supabase.from('journal_entries').select('id').eq('company_id', companyId).eq('status', 'posted').limit(1),
    supabase.from('sie_imports').select('company_id').eq('company_id', companyId).eq('status', 'completed').limit(1),
    // Only company-scoped connection metadata is needed, never the tokens.
    supabase.from('skatteverket_connections_v').select('company_id').eq('company_id', companyId).limit(1),
  ])
  return {
    customerCount: customers.data?.length ?? null,
    invoiceCount: invoices.data?.length ?? null,
    receiptCount: receipts.data?.length ?? null,
    transactionCount: transactions.data?.length ?? null,
    postedEntriesCount: posted.data?.length ?? null,
    sieImportCount: imports.data?.length ?? null,
    skatteverketTokenCount: skatteverket.data?.length ?? null,
  }
}
