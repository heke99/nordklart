import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { completeNE, neCompletionSchema } from '@/lib/reports/ne-bilaga/completion'
import { readNEReview } from '@/lib/reports/ne-bilaga/review'
import { k1ClosingResult, k1Figures, k1PeriodValid, readK1ClosingLines } from '@/lib/reports/ne-bilaga/k1'
import { NextResponse } from 'next/server'
import { sruArchive } from '@/lib/reports/sru/archive'
import { generateNEDeclaration } from '@/lib/reports/ne-bilaga/ne-engine'
import {
  generateNESRUSubmission,
  getSRUFilename,
  validateNESRUSubmission,
} from '@/lib/reports/ne-bilaga/sru-generator'
import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { requireYearEndAccess, yearEndAccessDeniedResponse } from '@/lib/year-end/access'
import { recordTaxDeclarationExport, upsertTaxDeclarationProject } from '@/lib/tax-declaration/adjustments'

/**
 * GET /api/reports/ne-bilaga
 *
 * Query parameters:
 *   period_id: fiscal period id (required)
 *   format:    'json' (default), 'k1' (simplified annual accounts) or 'sru' (review_id required for final export)
 *   allow_draft=1 permits NE export while R12–R48 are not complete.
 */
export const GET = withRouteContext(
  'report.ne_bilaga',
  async (request, ctx) => {
    const { user, supabase, companyId, log, requestId } = ctx

    const { searchParams } = new URL(request.url)
    const periodId = searchParams.get('period_id')
    const format = searchParams.get('format') || 'json'

    if (!periodId) {
      return errorResponseFromCode('REPORT_PERIOD_REQUIRED', log, { requestId })
    }

    const opLog = log.child({ periodId, format })

    try {
      const access = await requireYearEndAccess(supabase, companyId, user.id, periodId, {
        operation: 'report.ne_bilaga',
        requestId,
      })
      if (!access.allowed) return yearEndAccessDeniedResponse('year_end.projects', access.reason)

      if (format === 'k1') {
        const { data: company, error: companyError } = await supabase
          .from('companies')
          .select('entity_type')
          .eq('id', companyId)
          .single()
        if (companyError) throw companyError
        if (company.entity_type !== 'enskild_firma')
          return NextResponse.json({ error: 'K1-valet gäller endast enskild firma.' }, { status: 422 })
        const readPeriod = () => supabase
          .from('fiscal_periods')
          .select('closing_entry_id, period_start, period_end, is_closed, ledger_locked')
          .eq('id', periodId)
          .eq('company_id', companyId)
          .single()
        const { data: period, error } = await readPeriod()
        if (error) throw error
        if (!period.is_closed || !period.ledger_locked || !k1PeriodValid(period.period_start, period.period_end))
          return NextResponse.json({ error: 'Välj ett stängt och låst räkenskapsår med start 2026 eller senare.' }, { status: 422 })
        if (!period.closing_entry_id)
          return NextResponse.json({ error: 'Bokslutsverifikation saknas.' }, { status: 422 })
        const lines = await readK1ClosingLines(supabase, companyId, periodId, period.closing_entry_id, period.period_end)
        if (!lines.length || lines.some(line =>
              line.account_number !== '2010' && !/^[3-8]\d{3}$/.test(line.account_number))) {
          return NextResponse.json({ error: 'Kontrollera bokslutsverifikationen och resultatöverföringen till 2010.' }, { status: 422 })
        }
        const statement = await generateNEDeclaration(supabase, companyId, periodId, 'statement', period.closing_entry_id)
        // The ledger and chart are separate reads. Detect a reopening or
        // replacement close that happened while generating the statement.
        const { data: latest, error: lockError } = await readPeriod()
        if (lockError) throw lockError
        if (!latest?.is_closed || !latest.ledger_locked || latest.closing_entry_id !== period.closing_entry_id ||
            latest.period_start !== period.period_start || latest.period_end !== period.period_end ||
            statement.fiscalYear.id !== periodId || statement.fiscalYear.start !== period.period_start ||
            statement.fiscalYear.end !== period.period_end || !statement.fiscalYear.isClosed) {
          return NextResponse.json({ error: 'Räkenskapsåret har ändrats. Läs in bokslutet igen.' }, { status: 409 })
        }
        try {
          const result = k1ClosingResult(statement, lines)
          return NextResponse.json(
            { data: k1Figures(statement, result) },
            { headers: { 'Cache-Control': 'private, no-store' } },
          )
        } catch (issue) {
          return NextResponse.json(
            { error: issue instanceof Error ? issue.message : 'Kontrollera bokslutet.' },
            { status: 422 },
          )
        }
      }

      const draft = searchParams.get('allow_draft') === '1'
      const reviewId = searchParams.get('review_id')
      if (format === 'sru' && !draft && !reviewId) return conflict()
      const write = await requireYearEndAccess(supabase, companyId, user.id, periodId, {
        operation: 'report.ne_bilaga', requestId, requireWrite: true,
      })
      if (format === 'sru' && !write.allowed) return yearEndAccessDeniedResponse('year_end.projects', write.reason)
      const { declaration, review } = await readNEReview(supabase, companyId, periodId, write.allowed)
      if (format === 'sru' && !draft && (!review.approved || review.reviewId !== reviewId)) return conflict()
      const readiness = declaration.taxAnalysis
      let projectId: string | null = null
      if (readiness && write.allowed && format === 'sru') {
        projectId = await upsertTaxDeclarationProject(
          supabase,
          companyId,
          periodId,
          'NE',
          user.id,
          readiness.status,
          readiness.readinessScore,
          readiness.issues.filter((item) => item.severity === 'blocker'),
          readiness.issues.filter((item) => item.severity === 'warning'),
        )
      }

      if (format === 'sru') {
        const submission = generateNESRUSubmission(
          draft ? { ...declaration, completion: undefined } : declaration, { requireComplete: !draft },
        )
        const validation = validateNESRUSubmission(submission, { requireComplete: !draft })
        if (!validation.isValid) {
          return NextResponse.json(
            {
              error: 'SRU_VALIDATION_FAILED',
              message: 'NE SRU-paketet klarade inte lokal strukturvalidering.',
              validation,
            },
            { status: 422 },
          )
        }

        const zipArrayBuffer = await sruArchive(submission)
        const filename = getSRUFilename(declaration, draft)
        if (!draft) {
          const latest = await readNEReview(supabase, companyId, periodId, true)
          if (!latest.review.approved || latest.review.basis !== review.basis) return conflict()
        }

        if (!projectId) {
          return NextResponse.json({
            error: 'TAX_DECLARATION_PROJECT_NOT_AVAILABLE',
            message: 'Underlaget kunde inte sparas. Kontrollera skrivbehörigheten för företaget och försök igen.',
          }, { status: 503 })
        }
        const exportId = await recordTaxDeclarationExport(supabase, companyId, periodId, 'NE', user.id, {
          format: draft ? 'sru_zip_draft' : 'sru_zip',
          projectId,
          filename,
          readinessScore: readiness?.readinessScore ?? 0,
          blockerCount: readiness?.blockerCount ?? 0,
          warningCount:
            validation.warnings.length +
            (readiness?.issues.filter((item) => item.severity === 'warning').length ?? 0),
          validation,
        })

        if (!exportId) {
          return NextResponse.json({
            error: 'TAX_DECLARATION_EXPORT_NOT_SAVED',
            message: 'Nedladdningen kunde inte registreras. Läs in underlaget och försök igen.',
          }, { status: 503 })
        }
        return new NextResponse(zipArrayBuffer, {
          status: 200,
          headers: {
            'Cache-Control': 'private, no-store',
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${filename}"`,
            'X-Request-Id': requestId,
          },
        })
      }

      return NextResponse.json({ data: declaration }, { headers: { 'Cache-Control': 'private, no-store' } })
    } catch (err) {
      if (format === 'k1' && err instanceof Error && 'code' in err && err.code === 'NE_STATEMENT_CHANGED') {
        return NextResponse.json({ error: err.message }, { status: 409 })
      }
      if (format === 'k1' && err instanceof Error && 'code' in err && err.code === 'NE_STATEMENT_IMBALANCE') {
        return NextResponse.json({ error: err.message }, { status: 422 })
      }
      opLog.error('ne-bilaga declaration generation failed', err as Error)
      return errorResponseFromCode('TAX_DECL_GENERATION_FAILED', opLog, {
        requestId,
        details: { reason: err instanceof Error ? err.message : 'unknown' },
      })
    }
  },
  { allowRequestedCompany: true },
)

function conflict() {
  return NextResponse.json({
    error: 'NE_DECLARATION_NOT_READY',
    message: 'Hämta aktuellt underlag och granska NE igen innan du sparar eller exporterar.',
  }, { status: 409 })
}

const ReviewBody = z.strictObject({
  basis: z.string().regex(/^[0-9a-f]{64}$/),
  input: neCompletionSchema,
  approve: z.boolean(),
}).refine(value => Boolean(value.input.reviewed) === value.approve, 'Bekräfta granskningen vid godkännande.')

export const POST = withRouteContext(
  'tax_declaration.ne_review',
  async (request, { supabase, companyId, user, requestId, log }) => {
    const periodId = new URL(request.url).searchParams.get('period_id')
    if (!periodId) return errorResponseFromCode('REPORT_PERIOD_REQUIRED', log, { requestId })
    const parsed = await validateBody(request, ReviewBody)
    if (!parsed.success) return parsed.response
    const { input, basis, approve } = parsed.data
    try {
      const access = await requireYearEndAccess(supabase, companyId, user.id, periodId, {
        operation: 'tax_declaration.ne_review', requestId, requireWrite: true,
      })
      if (!access.allowed) return yearEndAccessDeniedResponse('year_end.projects', access.reason)
      const current = await readNEReview(supabase, companyId, periodId, true)
      if (current.review.basis !== basis) return conflict()
      if (approve) {
        const completion = completeNE(current.declaration, input)
        const errors = [...current.review.blockers, ...completion.errors]
        if (errors.length || !completion.ready) {
          return NextResponse.json({ error: 'NE_INCOMPLETE', message: errors[0], errors }, { status: 422 })
        }
        const options = { requireComplete: true }
        const submission = generateNESRUSubmission({ ...current.declaration, completion, review: undefined }, options)
        const validation = validateNESRUSubmission(submission, options)
        if (!validation.isValid) {
          return NextResponse.json({ error: 'SRU_VALIDATION_FAILED', message: validation.errors[0], validation }, { status: 422 })
        }
      }
      const revision = await current.save(input, approve)
      if (!revision) return conflict()
      const next = await readNEReview(supabase, companyId, periodId, true)
      if (next.review.reviewId !== revision || next.review.stale || next.review.approved !== approve) return conflict()
      return NextResponse.json({ data: next.declaration }, { headers: { 'Cache-Control': 'private, no-store' } })
    } catch (err) {
      log.error('NE review failed', err as Error)
      return errorResponseFromCode('TAX_DECL_GENERATION_FAILED', log, { requestId })
    }
  },
  { requireWrite: true, allowRequestedCompany: true },
)
