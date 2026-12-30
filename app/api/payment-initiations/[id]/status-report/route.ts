import { applyStatusReport } from '@/lib/payments/status-report'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ensureInitialized } from '@/lib/init'
import { withRouteContext } from '@/lib/api/with-route-context'
import { validateBody } from '@/lib/api/validate'
import { errorResponse, errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { parsePain002 } from '@/lib/payments/pain002-parser'

ensureInitialized()

/**
 * POST /api/payment-initiations/[id]/status-report
 *
 * Upload the bank's pain.002 status report for a payment file. Updates the
 * initiation status (accepted / partially_accepted / rejected / settled /
 * pending) and per-payment statuses, keyed by OrgnlMsgId / OrgnlEndToEndId.
 *
 * Rejections carry the ISO reason code (AC01 wrong account, AM04 insufficient
 * funds, …) into the per-payment metadata so the UI can explain exactly which
 * leverantörsbetalning failed and why.
 */

const BodySchema = z.object({
  // Raw pain.002 XML content.
  content: z.string().min(20, 'Filinnehåll saknas'),
})

export const POST = withRouteContext<{ params: Promise<{ id: string }> }>(
  'supplier_invoice.payment_initiation.status_report',
  async (request, ctx, { params }) => {
    const { id } = await params
    const { supabase, companyId, log, requestId } = ctx

    const validation = await validateBody(request, BodySchema, {
      log,
      operation: 'supplier_invoice.payment_initiation.status_report',
    })
    if (!validation.success) return validation.response

    const { data: initiation, error: fetchErr } = await supabase
      .from('payment_initiations')
      .select('id, message_id, status, payments, payment_count, updated_at')
      .eq('id', id)
      .eq('company_id', companyId)
      .maybeSingle()

    if (fetchErr) {
      return errorResponse(fetchErr, log, { requestId })
    }
    if (!initiation) {
      return errorResponseFromCode('PAYMENT_INITIATION_NOT_FOUND', log, { requestId })
    }

    const report = parsePain002(validation.data.content)
    if (!report.originalMessageId || report.issues.length) {
      return errorResponseFromCode('PAIN002_PARSE_FAILED', log, {
        requestId,
        details: { issues: report.issues },
      })
    }
    if (report.originalMessageId !== initiation.message_id) {
      return errorResponseFromCode('PAIN002_MESSAGE_ID_MISMATCH', log, {
        requestId,
        details: {
          expected: initiation.message_id,
          received: report.originalMessageId,
        },
      })
    }

    const merged = applyStatusReport(initiation.payments ?? [], report)
    if (!merged || merged.payments.length !== initiation.payment_count ||
        initiation.status === 'cancelled' ||
        (['settled', 'rejected'].includes(initiation.status) && merged.status !== initiation.status)) {
      return errorResponseFromCode('PAIN002_PARSE_FAILED', log, {
        requestId, status: 409, messageSv: 'Kvittensen kan inte tillämpas på betalfilens rader. Kontrollera referenser och aktuell status.',
        details: { references: report.transactions.map(tx => tx.originalEndToEndId) },
      })
    }
    const { payments, status: newStatus } = merged
    const rejected = payments.find(p => p.status === 'rejected')
    const { data: updated, error: updateErr } = await supabase
      .from('payment_initiations')
      .update({
        status: newStatus,
        payments,
        status_updated_at: new Date().toISOString(),
        error_message: rejected
          ? String(rejected.reason_text ?? 'Banken avvisade en eller flera betalningar.')
          : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('company_id', companyId)
      .eq('updated_at', initiation.updated_at)
      .select('id, status, payments, status_updated_at, error_message')
      .maybeSingle()

    if (updateErr) {
      return errorResponse(updateErr, log, { requestId })
    }

    if (!updated) return errorResponseFromCode('PAIN002_PARSE_FAILED', log, {
      requestId, status: 409, messageSv: 'En annan kvittens har ändrat betalfilen. Läs in filen igen.',
    })

    log.info('pain.002 status report applied', {
      initiationId: id,
      status: newStatus,
      transactionStatuses: report.transactions.length,
    })

    return NextResponse.json({
      data: {
        initiation: updated,
        report: {
          group_status: newStatus,
          unmatched_references: merged.unknown,
          transactions: report.transactions,
          issues: report.issues,
        },
      },
    })
  },
  { requireWrite: true },
)
