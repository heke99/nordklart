import { z } from 'zod'
import { ok } from '@/lib/api/v1/response'
import { registerEndpoint } from '@/lib/api/v1/registry'
import { withApiV1 } from '@/lib/api/v1/with-api-v1'
import { v1ErrorResponseFromCode } from '@/lib/api/v1/errors'
import { ownsFiscalPeriod } from '@/lib/api/v1/owns-fiscal-period'
import { persistYearEndPreview, CorporateTaxReviewError } from '@/lib/core/bookkeeping/year-end-staging'
import { validateYearEndReadiness, previewYearEndClosing } from '@/lib/core/bookkeeping/year-end-service'
import { requireYearEndAccess } from '@/lib/year-end/access'

registerEndpoint({
  operation: 'fiscal-periods.year-end-preview',
  method: 'POST',
  path: '/api/v1/companies/:companyId/fiscal-periods/:id/year-end/preview',
  summary: 'Prepare a year-end preview without posting entries.',
  description: 'Checks readiness and saves a preview. Review the figures before passing preview_id to /year-end.',
  useWhen: 'The period has ended and remains open and unlocked.',
  doNotUseFor: 'Posting the closing entry.',
  pitfalls: ['Use a fresh Idempotency-Key when refreshing a stale preview.'],
  example: { response: { data: { preview_id: 'fc30bed1-14d0-417b-8ee8-ce2920a71154', preview: {} } } },
  scope: 'bookkeeping:write',
  risk: 'high',
  idempotent: true,
  reversible: false,
  dryRunSupported: false,
  response: { success: z.object({ preview_id: z.string().uuid(), preview: z.unknown(), validation: z.unknown() }) },
})

export const POST = withApiV1<{ params: Promise<{ companyId: string; id: string }> }>(
  'fiscal-periods.year-end-preview',
  async (_request, ctx, params) => {
    const { id } = await params.params
    const idParse = z.string().uuid().safeParse(id)
    if (!idParse.success) {
      return v1ErrorResponseFromCode('VALIDATION_ERROR', ctx.log, {
        requestId: ctx.requestId,
        details: { field: 'id', message: 'fiscal_period id must be a UUID.' },
      })
    }
    const fiscalPeriodId = idParse.data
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
      { operation: 'fiscal-periods.year-end-preview', requestId: ctx.requestId },
    )
    if (!yearEndAccess.allowed) {
      ctx.log.warn('year-end access denied', { fiscalPeriodId, reason: yearEndAccess.reason })
      return v1ErrorResponseFromCode('FORBIDDEN', ctx.log, {
        requestId: ctx.requestId,
        details: { feature: 'year_end.projects', reason: yearEndAccess.reason ?? 'missing_entitlement' },
      })
    }

    const validation = await validateYearEndReadiness(ctx.supabase, ctx.companyId!, ctx.userId, fiscalPeriodId)
    if (!validation.ready) {
      return v1ErrorResponseFromCode('CONFLICT', ctx.log, {
        requestId: ctx.requestId,
        details: { errors: validation.errors, warnings: validation.warnings },
      })
    }
    const computed = await previewYearEndClosing(ctx.supabase, ctx.companyId!, ctx.userId, fiscalPeriodId)
    try {
      const preview = await persistYearEndPreview(ctx.supabase, ctx.companyId!, fiscalPeriodId, ctx.userId, computed)
      return ok({ preview_id: preview.previewId, preview, validation }, { requestId: ctx.requestId })
    } catch (error) {
      if (error instanceof CorporateTaxReviewError) {
        return v1ErrorResponseFromCode('CONFLICT', ctx.log, {
          requestId: ctx.requestId, details: { errors: [error.message], warnings: validation.warnings },
        })
      }
      // The database also checks reconciliations and other blockers at save time.
      const blocker = error instanceof Error && /^YE_READINESS_BLOCKED: ([a-z0-9_]+)$/.exec(error.message)
      if (!blocker) throw error
      return v1ErrorResponseFromCode('CONFLICT', ctx.log, {
        requestId: ctx.requestId,
        details: { errors: [blocker[1]], warnings: validation.warnings },
      })
    }
  },
)
