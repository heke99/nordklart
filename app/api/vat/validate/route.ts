import { NextResponse } from 'next/server'
import { validateBody } from '@/lib/api/validate'
import { ValidateVatNumberSchema } from '@/lib/api/schemas'
import { validateVatNumber } from '@/lib/vat/vies-client'
import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { guardSandbox } from '@/lib/sandbox/guard'

// The gate this handler applied by hand is now the wrapper's: `vat.validate`
// resolves to bookkeeping.core.
export const POST = withRouteContext(
  'vat.validate',
  async (request, { supabase, companyId, log, requestId }) => {
    // VIES is external and must never be reached in the sandbox.
    const blocked = await guardSandbox(supabase, companyId)
    if (blocked) return blocked

    const result = await validateBody(request, ValidateVatNumberSchema)
    if (!result.success) return result.response
    const { vat_number, customer_id } = result.data

    // A user can edit the customer while VIES is processing the request.
    // Only persist the result if the previously stored number is unchanged.
    let previous: string | null = null
    let checkedAt: string | null = null
    if (customer_id) {
      const { data, error } = await supabase.from('customers')
        .select('vat_number, vat_number_validated_at').eq('id', customer_id).eq('company_id', companyId).maybeSingle()
      if (error) return errorResponseFromCode('INTERNAL_ERROR', log, { requestId })
      if (!data) return errorResponseFromCode('CUSTOMER_NOT_FOUND', log, { requestId })
      previous = data.vat_number
      checkedAt = data.vat_number_validated_at ?? null
    }

    const validation = await validateVatNumber(vat_number)
    const sameNumber = previous?.replace(/\s/g, '').toUpperCase().replace(/^GR/, 'EL') === validation.vat_number
    const revoke = !validation.valid && !validation.error && checkedAt && sameNumber && previous
    if (customer_id && (validation.valid || revoke)) {
      const number = validation.valid ? validation.vat_number : previous
      if (!number) return errorResponseFromCode('CUSTOMER_UPDATE_FAILED', log, { requestId })
      const update = supabase.from('customers')
        .update({ vat_number: number, vat_number_validated_at: validation.valid ? new Date().toISOString() : null })
        .eq('id', customer_id)
        .eq('company_id', companyId)
      const current = previous === null ? update.is('vat_number', null) : update.eq('vat_number', previous)
      const unchanged = checkedAt === null
        ? current.is('vat_number_validated_at', null)
        : current.eq('vat_number_validated_at', checkedAt)
      const { data, error } = await unchanged.select('vat_number, vat_number_validated').maybeSingle()
      if (error) return errorResponseFromCode('CUSTOMER_UPDATE_FAILED', log, { requestId })
      if (!data) return errorResponseFromCode('CONFLICT', log, {
        requestId,
        messageSv: 'Kundens momsnummer har ändrats. Ladda om kunden och kontrollera numret igen.',
        messageEn: 'The customer VAT number changed. Reload the customer and validate again.',
      })
      if (data.vat_number !== number || data.vat_number_validated !== validation.valid) {
        return errorResponseFromCode('CUSTOMER_UPDATE_FAILED', log, { requestId })
      }
    }

    return NextResponse.json(validation)
  },
)
