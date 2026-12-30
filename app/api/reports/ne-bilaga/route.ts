import { k1ClosingResult, k1Figures, k1PeriodValid } from '@/lib/reports/ne-bilaga/k1'
import { NextResponse } from 'next/server'
import JSZip from 'jszip'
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
 *   format:    'json' (default), 'k1' (simplified annual accounts) or 'sru' (SRU ZIP draft)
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
        const { data: entry, error: entryError } = await supabase
          .from('journal_entries')
          .select('journal_entry_lines(account_number,debit_amount,credit_amount)')
          .eq('company_id', companyId)
          .eq('fiscal_period_id', periodId)
          .eq('id', period.closing_entry_id)
          .eq('status', 'posted')
          .eq('source_type', 'year_end_closing')
          .eq('entry_date', period.period_end)
          .maybeSingle()
        if (entryError) throw entryError
        if (!entry?.journal_entry_lines?.length ||
            entry.journal_entry_lines.some((line: { account_number: string }) =>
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
          const result = k1ClosingResult(statement, entry.journal_entry_lines)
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

      const declaration = await generateNEDeclaration(supabase, companyId!, periodId)
      const readiness = declaration.taxAnalysis
      if (readiness) {
        await upsertTaxDeclarationProject(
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
        if (readiness?.blockerCount && searchParams.get('allow_draft') !== '1') {
          return NextResponse.json(
            {
              error: 'NE_DECLARATION_NOT_READY',
              message:
                'NE-deklarationen saknar fortfarande komplett R12–R48-/EF-underlag. Exportera endast som utkast med allow_draft=1.',
              blockers: readiness.issues.filter((item) => item.severity === 'blocker'),
            },
            { status: 409 },
          )
        }

        const submission = generateNESRUSubmission(declaration)
        const validation = validateNESRUSubmission(submission)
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

        const zip = new JSZip()
        zip.file('INFO.SRU', encodeISO88591(submission.infoSru))
        zip.file('BLANKETTER.SRU', encodeISO88591(submission.blanketterSru))
        const zipArrayBuffer = await zip.generateAsync({ type: 'arraybuffer' })
        const filename = getSRUFilename(declaration)

        await recordTaxDeclarationExport(supabase, companyId, periodId, 'NE', user.id, {
          format: 'sru_zip_draft',
          filename,
          readinessScore: readiness?.readinessScore ?? 0,
          blockerCount: readiness?.blockerCount ?? 0,
          warningCount:
            validation.warnings.length +
            (readiness?.issues.filter((item) => item.severity === 'warning').length ?? 0),
          validation,
        })

        return new NextResponse(zipArrayBuffer, {
          status: 200,
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${filename}"`,
            'X-Request-Id': requestId,
          },
        })
      }

      return NextResponse.json({ data: declaration })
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

function encodeISO88591(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length)
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i)
    bytes[i] = code <= 0xff ? code : 0x3f
  }
  return bytes
}
