import type { SupabaseClient } from '@supabase/supabase-js'
import type { Logger } from '@/lib/logger'
import { validateVatNumber } from '@/lib/vat/vies-client'

type VatSnapshot = {
  customer_type: string
  vat_number: string | null
  vat_number_validated_at: string | null
}

/**
 * Both customer PATCH routes must commit the edited fields and VIES result
 * together. The database invalidates the old timestamp on a number change
 * and derives vat_number_validated (20261229110000_customer_invoice_contract).
 */
export async function updateCustomer(
  supabase: SupabaseClient,
  companyId: string,
  id: string,
  fields: Record<string, unknown>,
  projection: string,
  log: Logger,
) {
  const values = { ...fields }
  let previous: VatSnapshot | undefined

  if (typeof fields.vat_number === 'string' && fields.vat_number) {
    const { data, error } = await supabase.from('customers')
      .select('customer_type, vat_number, vat_number_validated_at')
      .eq('company_id', companyId).eq('id', id).maybeSingle()
    if (error || !data) return { data: null, error, conflict: false }
    previous = data
    if ((fields.customer_type ?? data.customer_type) === 'eu_business') {
      try {
        const result = await validateVatNumber(fields.vat_number)
        // No verdict (timeout, unavailable registry or format error).
        // Keep the existing confirmation only if the number is unchanged.
        if (!result.error) {
          values.vat_number_validated_at = result.valid ? new Date().toISOString() : null
        }
      } catch (error) {
        log.warn('auto-VIES re-validation failed on customer update', error as Error)
      }
    }
  }

  let update = supabase.from('customers').update(values)
    .eq('company_id', companyId).eq('id', id)
  if (previous) {
    // Don't overwrite another edit or a newer check of the same number
    // while VIES was running. Null timestamps need SQL IS NULL.
    update = update.eq('customer_type', previous.customer_type)
    update = previous.vat_number === null
      ? update.is('vat_number', null)
      : update.eq('vat_number', previous.vat_number)
    update = previous.vat_number_validated_at === null
      ? update.is('vat_number_validated_at', null)
      : update.eq('vat_number_validated_at', previous.vat_number_validated_at)
  }
  const { data, error } = await update.select(projection).maybeSingle()
  return { data, error, conflict: !!previous && !error && !data }
}
