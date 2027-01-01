import { NextResponse } from 'next/server'
import { generateINK2Declaration } from '@/lib/reports/ink2/ink2-engine'
import {
  generateSRUSubmission,
  getZipFilename,
  validateSRUSubmission,
} from '@/lib/reports/ink2/sru-generator'
import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { requireYearEndAccess, yearEndAccessDeniedResponse } from '@/lib/year-end/access'
import { recordTaxDeclarationExport, upsertTaxDeclarationProject } from '@/lib/tax-declaration/adjustments'
import { sruArchive } from '@/lib/reports/sru/archive'

/**
 * GET /api/reports/ink2
 *
 * Query parameters:
 *   period_id: fiscal period id (required)
 *   format:    'json' (default) or 'sru' for SRU file download (ZIP with INFO.SRU + BLANKETTER.SRU)
 */
export const GET = withRouteContext(
  'report.ink2',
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
        operation: 'report.ink2',
        requestId,
      })
      if (!access.allowed) return yearEndAccessDeniedResponse('year_end.projects', access.reason)

      const declaration = await generateINK2Declaration(supabase, companyId!, periodId)
      const readiness = declaration.taxAnalysis
      let projectId: string | null = null
      if (readiness) {
        projectId = await upsertTaxDeclarationProject(
          supabase,
          companyId,
          periodId,
          'INK2',
          user.id,
          readiness.status,
          readiness.readinessScore,
          readiness.issues.filter((item) => item.severity === 'blocker'),
          readiness.issues.filter((item) => item.severity === 'warning'),
        )
      }

      if (format === 'sru') {
        const draft = searchParams.get('allow_draft') === '1'
        const invalidInput = readiness?.issues.some(item =>
          item.code === 'invalid_company_id' || item.code === 'invalid_loss_amount')
        if (!readiness || invalidInput || (readiness?.blockerCount && !draft)) {
          return NextResponse.json({
            error: 'TAX_DECLARATION_NOT_READY',
            message: invalidInput ? 'Rätta organisationsnummer eller underskottsbelopp före export.' :
              'Deklarationen har blockerande kontroller. Åtgärda dem eller exportera uttryckligen som utkast med allow_draft=1.',
            blockers: readiness?.issues.filter((item) => item.severity === 'blocker') ?? [],
          }, { status: 409 })
        }

        const submission = generateSRUSubmission(declaration)
        const validation = validateSRUSubmission(submission)
        if (!validation.isValid) {
          return NextResponse.json({
            error: 'SRU_VALIDATION_FAILED',
            message: 'SRU-paketet klarade inte lokal strukturvalidering.',
            validation,
          }, { status: 422 })
        }

        const zipArrayBuffer = await sruArchive(submission)
        const filename = getZipFilename(declaration, draft)
        if (!projectId) {
          return NextResponse.json({
            error: 'TAX_DECLARATION_PROJECT_NOT_AVAILABLE',
            message: 'Underlaget kunde inte sparas. Kontrollera skrivbehörigheten för företaget och försök igen.',
          }, { status: 503 })
        }
        const exportId = await recordTaxDeclarationExport(supabase, companyId, periodId, 'INK2', user.id, {
          format: draft ? 'sru_zip_draft' : 'sru_zip',
          projectId,
          filename,
          readinessScore: readiness?.readinessScore ?? 0,
          blockerCount: readiness?.blockerCount ?? 0,
          warningCount: validation.warnings.length + (readiness?.issues.filter((item) => item.severity === 'warning').length ?? 0),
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
      opLog.error('ink2 declaration generation failed', err as Error)
      return errorResponseFromCode('TAX_DECL_GENERATION_FAILED', opLog, {
        requestId,
        details: { reason: err instanceof Error ? err.message : 'unknown' },
      })
    }
  },
  { allowRequestedCompany: true },
)
