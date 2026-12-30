import { NextResponse } from 'next/server'
import { generateIncomeStatement } from '@/lib/reports/income-statement'
import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { parseReportDateRange } from '@/lib/reports/date-range'
import {
  requireYearEndReportAccess,
  yearEndAccessDeniedResponse,
} from '@/lib/year-end/access'

export const GET = withRouteContext(
  'report.income_statement',
  async (request, ctx) => {
    const { supabase, companyId, user, log, requestId } = ctx

    const { searchParams } = new URL(request.url)
    const periodId = searchParams.get('period_id')

    if (!periodId) {
      return errorResponseFromCode('REPORT_PERIOD_REQUIRED', log, { requestId })
    }
    const access = await requireYearEndReportAccess(
      supabase,
      companyId,
      user.id,
      periodId,
      { operation: 'report.income_statement', requestId },
    )
    if (!access.allowed) {
      return yearEndAccessDeniedResponse('reports.core', access.reason)
    }

    const opLog = log.child({ periodId })

    const { data: period, error: periodError } = await supabase
      .from('fiscal_periods')
      .select('period_start, period_end')
      .eq('id', periodId)
      .eq('company_id', companyId)
      .single()

    if (periodError || !period) {
      return errorResponseFromCode('REPORT_GENERATION_FAILED', log, { requestId, reason: periodError?.message })
    }
    const parsed = parseReportDateRange(searchParams, period)
    if (!parsed.ok) {
      return errorResponseFromCode('VALIDATION_ERROR', log, { requestId, messageSv: parsed.error })
    }
    const range = parsed.range

    try {
      const result = await generateIncomeStatement(supabase, companyId!, periodId, range)

      result.period = {
        start: range.fromDate ?? period.period_start,
        end: range.toDate ?? period.period_end,
      }

      return NextResponse.json({ data: result })
    } catch (err) {
      opLog.error('income statement generation failed', err as Error)
      return errorResponseFromCode('REPORT_GENERATION_FAILED', opLog, {
        requestId,
        details: { reason: err instanceof Error ? err.message : 'unknown' },
      })
    }
  },
  { allowRequestedCompany: true },
)
