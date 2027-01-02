import { SieExportConflict } from '@/lib/reports/sie-conflict'
import { NextResponse } from 'next/server'
import { generateSIEExport, encodeSieToPc8 } from '@/lib/reports/sie-export'
import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'

export const GET = withRouteContext(
  'report.sie_export',
  async (request, ctx) => {
    const { supabase, companyId, log, requestId } = ctx

    const { searchParams } = new URL(request.url)
    const periodId = searchParams.get('period_id')
    const excludeClosing = searchParams.get('exclude_closing') !== 'false'

    if (!periodId) {
      return errorResponseFromCode('REPORT_PERIOD_REQUIRED', log, { requestId })
    }

    const opLog = log.child({ periodId })

    const { data: company } = await supabase
      .from('company_settings')
      .select('company_name, org_number, entity_type')
      .eq('company_id', companyId)
      .single()

    if (!company) {
      return errorResponseFromCode('SIE_EXPORT_COMPANY_NOT_FOUND', opLog, { requestId })
    }

    try {
      const sieContent = await generateSIEExport(supabase, companyId!, {
        fiscal_period_id: periodId,
        company_name: company.company_name || 'Unknown',
        org_number: company.org_number,
        entity_type: company.entity_type,
        exclude_year_end_closing: excludeClosing,
      })

      // The file declares #FORMAT PC8, so the bytes must BE CP437 (I20).
      const pc8Bytes = encodeSieToPc8(sieContent)
      return new NextResponse(Buffer.from(pc8Bytes), {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="export_${periodId}.se"`,
          'X-Request-Id': requestId,
        },
      })
    } catch (err) {
      if (err instanceof SieExportConflict) {
        return errorResponseFromCode('SIE_EXPORT_CHANGED', opLog, { requestId })
      }
      opLog.error('sie export generation failed', err as Error)
      return errorResponseFromCode('SIE_EXPORT_FAILED', opLog, {
        requestId,
        details: { reason: err instanceof Error ? err.message : 'unknown' },
      })
    }
  },
)
