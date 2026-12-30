import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { validReportDate } from '@/lib/reports/date-range'
import { NextResponse } from 'next/server'

export const GET = withRouteContext('bookkeeping.account_totals', async (request, ctx) => {
  const { supabase, companyId, log, requestId } = ctx
  const { searchParams } = new URL(request.url)
  const from = searchParams.get('from')
  const to = searchParams.get('to')
  const dateFrom = searchParams.get('date_from')
  const dateTo = searchParams.get('date_to')
  const groupBy = searchParams.get('group_by')

  if (!from || !to || from > to || (dateFrom !== null && !validReportDate(dateFrom))
    || (dateTo !== null && !validReportDate(dateTo)) || (dateFrom && dateTo && dateFrom > dateTo)) {
    return errorResponseFromCode('VALIDATION_ERROR', log, {
      requestId,
      messageSv: 'Ange ett giltigt konto- och datumintervall.',
      messageEn: 'Enter a valid account and date range.',
    })
  }

  const { data, error } = await supabase.rpc('ledger_account_totals', {
    p_company_id: companyId, p_account_from: from, p_account_to: to,
    p_date_from: dateFrom, p_date_to: dateTo, p_monthly: groupBy === 'month',
  })
  if (error || !data) {
    return errorResponseFromCode('REPORT_GENERATION_FAILED', log, { requestId, reason: error?.message })
  }
  return NextResponse.json(data)
})
