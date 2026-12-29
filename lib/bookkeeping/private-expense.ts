import type { SupabaseClient } from '@supabase/supabase-js'
import type { SupplierInvoice } from '@/types'

export function privatePaymentFields(date: string, total: number) {
  return {
    status: 'paid',
    paid_with_private_funds: true,
    due_date: date,
    paid_amount: total,
    remaining_amount: 0,
    // Receipts carry a calendar date, not the time of registration (created_at).
    paid_at: `${date}T00:00:00.000Z`,
  }
}

// A posted voucher must never be dropped or retried as a fresh purchase
// because a subsequent payment-history write failed.
export async function linkPrivateExpense(
  supabase: SupabaseClient, companyId: string, userId: string,
  invoice: Pick<SupplierInvoice, 'id' | 'currency'>, journalId: string,
  date: string, amount: number,
) {
  const warnings = []
  try {
    const { error } = await supabase.from('supplier_invoices')
      .update({ payment_journal_entry_id: journalId })
      .eq('company_id', companyId).eq('id', invoice.id)
    if (error) throw error
  } catch {
    warnings.push({ code: 'EXPENSE_LINK_FAILED', message: 'Utlägget är bokfört. Kontrollera kopplingen till betalningsverifikationen.' })
  }
  try {
    const { error } = await supabase.from('supplier_invoice_payments').insert({
      user_id: userId,
      company_id: companyId,
      supplier_invoice_id: invoice.id,
      payment_date: date,
      amount,
      currency: invoice.currency,
      exchange_rate_difference: 0,
      journal_entry_id: journalId,
      notes: 'Eget utlägg — betalat privat',
    })
    if (error) throw error
  } catch {
    warnings.push({ code: 'EXPENSE_HISTORY_FAILED', message: 'Utlägget är bokfört men betalningshistoriken kunde inte uppdateras.' })
  }
  return warnings
}
