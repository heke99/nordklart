import type { SupabaseClient } from '@supabase/supabase-js'

interface ExistingInvoice {
  id: string
  supplier_id: string
  invoice_date: string
  payment_reference: string | null
  registration_journal_entry_id: string | null
  payment_journal_entry_id: string | null
}

export function referenceDigits(reference?: string | null) {
  return reference?.replace(/\D/g, '') ?? ''
}

export async function checkSupplierReference(
  db: SupabaseClient,
  companyId: string,
  supplierId: string,
  input: { payment_reference?: string | null; invoice_date?: string; allow_duplicate_reference?: boolean },
  existing?: ExistingInvoice,
) {
  if (existing && input.invoice_date && input.invoice_date !== existing.invoice_date &&
      (existing.registration_journal_entry_id || existing.payment_journal_entry_id)) {
    return { code: 'SI_POSTED_DATE_CHANGE' } as const
  }
  const digits = referenceDigits(input.payment_reference)
  if (digits.length < 4 || digits === referenceDigits(existing?.payment_reference) ||
      (!existing && input.allow_duplicate_reference)) return null
  const { data, error } = await db.from('supplier_invoices')
    .select('id, supplier_invoice_number, status')
    .eq('company_id', companyId).eq('supplier_id', supplierId)
    .eq('payment_reference_digits', digits).not('status', 'in', '("credited","reversed")')
    .limit(1).maybeSingle()
  if (error) return { code: 'DATABASE_QUERY_FAILED' } as const
  if (data) return { code: 'SI_CREATE_DUPLICATE_PAYMENT_REFERENCE', details: { existing: data } } as const
  return null
}
