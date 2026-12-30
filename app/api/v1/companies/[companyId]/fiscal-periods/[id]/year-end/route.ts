/**
 * POST /api/v1/companies/{companyId}/fiscal-periods/{id}/year-end
 *
 * Executes year-end closing for a fiscal period: runs currency revaluation,
 * posts the closing entry (zeroes class 3-8 onto årets resultat — 2099 for AB, eget kapital range 2010-2019 for EF).
 * Wraps lib/core/bookkeeping/year-end-service.executeYearEndClosing.
 *
 * Records an operation row and returns 202 + operation_id so callers can
 * subscribe to operation.completed (Phase 6 webhook) or poll
 * GET /v1/operations/{id}. The work itself runs synchronously inside this
 * request (typical year-end is <30s); a future Vercel cron worker can
 * dispatch it out-of-band by changing the initialStatus to 'queued' in
 * startOperation.
 */

import { z } from 'zod'
import { accepted } from '@/lib/api/v1/response'
import { registerEndpoint } from '@/lib/api/v1/registry'
import { withApiV1 } from '@/lib/api/v1/with-api-v1'
import { v1ErrorResponseFromCode } from '@/lib/api/v1/errors'
import { ownsFiscalPeriod } from '@/lib/api/v1/owns-fiscal-period'
import { startOperation, completeOperation, failOperation } from '@/lib/api/v1/operations'
import { executeYearEndClosing } from '@/lib/core/bookkeeping/year-end-service'
import { requireYearEndAccess } from '@/lib/year-end/access'

const YearEndAcceptedResponse = z.object({
  operation_id: z.string().uuid(),
  type: z.literal('fiscal_periods.year_end'),
  status: z.enum(['queued', 'running', 'succeeded', 'failed']),
  poll_url: z.string(),
  webhook_event: z.literal('operation.completed'),
})
const YearEndRequest = z.object({
  preview_id: z.string().uuid(),
})

registerEndpoint({
  operation: 'fiscal-periods.year-end',
  method: 'POST',
  path: '/api/v1/companies/:companyId/fiscal-periods/:id/year-end',
  summary: 'Execute year-end closing (currency revaluation + closing entry).',
  description:
    'Async-operation endpoint. Runs the year-end closing flow: currency revaluation (FX gains/losses to 3960/7960), then posts the closing entry that zeroes class 3-8 onto årets resultat (2099 for AB, the relevant eget-kapital account in the 2010-2019 range for enskild firma — the engine resolves which based on company.entity_type). Returns 202 with operation_id; subscribe to operation.completed or poll /api/v1/operations/{id}.',
  useWhen:
    'Keep the period open and unlocked. POST /year-end/preview, review the result and send its preview_id to /year-end using a new Idempotency-Key. Successful execution locks and closes the period.',
  doNotUseFor:
    'Re-running year-end (per-period idempotent — fails if closing_entry_id is already set). Do not call /lock before or /close after this operation.',
  pitfalls: [
    'Idempotency-Key is mandatory.',
    'Period must pass year_end_readiness checks (no drafts, no unexplained voucher gaps, trial balance balanced, cash and bank reconciled). The engine re-validates and aborts if not.',
    'Closing entry is itself a verifikation (posted) — the period must NOT already be closed.',
  ],
  example: {
    response: {
      data: {
        operation_id: '0e9c…', type: 'fiscal_periods.year_end',
        status: 'queued',
        poll_url: '/api/v1/operations/0e9c…',
        webhook_event: 'operation.completed',
      },
      meta: { request_id: 'req_…', api_version: '2026-05-12' },
    },
  },
  scope: 'bookkeeping:write',
  risk: 'high',
  idempotent: true,
  reversible: false,
  dryRunSupported: false,
  request: { body: YearEndRequest, requireIdempotencyKey: true },
  response: { status: 202, success: YearEndAcceptedResponse },
})

export const POST = withApiV1<{ params: Promise<{ companyId: string; id: string }> }>(
  'fiscal-periods.year-end',
  async (request, ctx, params) => {
    const { id } = await params.params
    const idParse = z.string().uuid().safeParse(id)
    if (!idParse.success) {
      return v1ErrorResponseFromCode('VALIDATION_ERROR', ctx.log, {
        requestId: ctx.requestId,
        details: { field: 'id', message: 'fiscal_period id must be a UUID.' },
      })
    }
    const fiscalPeriodId = idParse.data
    const body = YearEndRequest.safeParse(
      await request.json().catch(() => null),
    )
    if (!body.success) {
      return v1ErrorResponseFromCode('VALIDATION_ERROR', ctx.log, {
        requestId: ctx.requestId,
        details: {
          field: 'preview_id',
          message: 'A persisted canonical preview_id is required.',
        },
      })
    }

    // Ownership pre-check on the URL period — fail fast before recording
    // an operation row for a period the caller doesn't own.
    if (!(await ownsFiscalPeriod(ctx.supabase, ctx.companyId!, fiscalPeriodId))) {
      return v1ErrorResponseFromCode('NOT_FOUND', ctx.log, {
        requestId: ctx.requestId, details: { resource: 'fiscal_period' },
      })
    }

    // Period-bound commercial gate: a year-end subscription covers every
    // period, a one-time purchase covers exactly this fiscal_period_id.
    // The generic wrapper cannot resolve the period, so the check lives here
    // (same rule as the dashboard year-end routes).
    const yearEndAccess = await requireYearEndAccess(
      ctx.supabase,
      ctx.companyId!,
      ctx.userId,
      fiscalPeriodId,
      { operation: 'fiscal-periods.year-end', requestId: ctx.requestId, requireWrite: true },
    )
    if (!yearEndAccess.allowed) {
      ctx.log.warn('year-end access denied', { fiscalPeriodId, reason: yearEndAccess.reason })
      return v1ErrorResponseFromCode('FORBIDDEN', ctx.log, {
        requestId: ctx.requestId,
        details: { feature: 'year_end.projects', reason: yearEndAccess.reason ?? 'missing_entitlement' },
      })
    }

    const { data: period, error: stateError } = await ctx.supabase.from('fiscal_periods')
      .select('locked_at,is_closed,closing_entry_id').eq('company_id', ctx.companyId!).eq('id', fiscalPeriodId).single()
    if (stateError || !period) {
      return v1ErrorResponseFromCode('INTERNAL_ERROR', ctx.log, { requestId: ctx.requestId })
    }
    if (period.locked_at && !period.is_closed && !period.closing_entry_id) {
      return v1ErrorResponseFromCode('CONFLICT', ctx.log, {
        requestId: ctx.requestId, details: { reason: 'Unlock the fiscal period and generate a new preview.' },
      })
    }

    // Wrap startOperation in its own try/catch — same rationale as
    // currency-revaluation. A DB-unreachable failure here must NOT escape
    // as an unstructured 500.
    let operationId: string
    try {
      const started = await startOperation(
        ctx.supabase,
        {
          companyId: ctx.companyId!,
          userId: ctx.userId,
          operationType: 'fiscal_periods.year_end',
          params: { fiscal_period_id: fiscalPeriodId },
          initialStatus: 'running',
        },
        ctx.log,
      )
      operationId = started.id
    } catch (err) {
      ctx.log.error('startOperation failed for year-end', err as Error, { fiscalPeriodId })
      return v1ErrorResponseFromCode('INTERNAL_ERROR', ctx.log, {
        requestId: ctx.requestId,
        details: { step: 'operation_record_create', reason: (err as Error).message ?? 'unknown' },
      })
    }

    try {
      const result = await executeYearEndClosing(
        ctx.supabase,
        ctx.companyId!,
        ctx.userId,
        fiscalPeriodId,
        {
          previewId: body.data.preview_id,
          idempotencyKey: ctx.idempotencyKey ?? undefined,
          correlationId: ctx.requestId,
        },
      )
      await completeOperation(
        ctx.supabase,
        {
          id: operationId,
          result: result.resultViewComplete === false
            ? {
                status: result.status,
                result_view_complete: false,
                execution_id: result.executionId,
                preview_id: result.previewId,
                closing_entry_id: result.closingEntryId,
                next_period_id: result.nextPeriodId,
                opening_balances_created: result.openingBalancesCreated,
                warning: result.warning,
              }
            : {
                status: 'executed',
                result_view_complete: true,
                execution_id: result.executionId ?? result.runId,
                preview_id: result.previewId,
                closing_entry_id: result.closingEntry.id,
                revaluation_entry_id: result.revaluationEntry?.id ?? null,
                opening_balance_entry_id: result.openingBalanceEntry.id,
                next_period_id: result.nextPeriod.id,
                opening_balances_created: result.openingBalancesCreated ?? true,
              },
        },
        ctx.log,
      )
      return accepted(operationId, 'fiscal_periods.year_end', { requestId: ctx.requestId })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'unknown'
      ctx.log.error('fiscal-periods.year-end failed', err as Error, { fiscalPeriodId, operationId })
      await failOperation(
        ctx.supabase,
        {
          id: operationId,
          error: { code: 'YEAR_END_FAILED', message: msg },
        },
        ctx.log,
      )
      // We've already recorded the failure on the operation row; return 202
      // so the caller polls the operation for the structured failure rather
      // than getting a different shape via direct error envelope.
      return accepted(operationId, 'fiscal_periods.year_end', { requestId: ctx.requestId })
    }
  },
  { requireIdempotencyKey: true },
)
