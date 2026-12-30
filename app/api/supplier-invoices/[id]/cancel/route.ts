import { NextResponse } from 'next/server'
import { z } from 'zod'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { validateBody } from '@/lib/api/validate'
import { withRouteContext } from '@/lib/api/with-route-context'
import { createServiceClient } from '@/lib/supabase/server'

const CancelSchema = z.object({ registration_journal_entry_id: z.guid() })

export const POST = withRouteContext<{ params: Promise<{ id: string }> }>(
  'supplier_invoice.cancel',
  async (request, { companyId, user, log, requestId, supabase }, { params }) => {
    const { id } = await params
    const input = await validateBody(request, CancelSchema)
    if (!input.success) return input.response
    const registration = input.data.registration_journal_entry_id
    const { data: current, error: readError } = await supabase.from('supplier_invoices')
      .select('id')
      .eq('company_id', companyId)
      .eq('id', id)
      .eq('status', 'registered')
      .eq('registration_journal_entry_id', registration)
      .maybeSingle()
    if (readError) return errorResponseFromCode('INTERNAL_ERROR', log, { requestId })
    if (!current) return errorResponseFromCode('CONFLICT', log, { requestId })
    const { data, error } = await createServiceClient().rpc('cancel_registered_supplier_invoice', {
      p_company_id: companyId,
      p_actor_user_id: user.id,
      p_invoice_id: id,
      p_registration_id: registration,
    })
    if (error || !data) {
      return errorResponseFromCode('CONFLICT', log, {
        requestId,
        reason: error?.code,
        messageSv: 'Makuleringen kunde inte genomföras. Kontrollera fakturastatus, verifikation och att perioden är öppen.',
        messageEn: 'Could not cancel the invoice. Check the invoice, registration voucher and period status.',
      })
    }
    return NextResponse.json({ data: { reversal_entry_id: data } })
  },
  { requireWrite: true },
)
