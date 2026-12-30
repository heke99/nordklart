import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { generateARLedger } from '@/lib/reports/ar-ledger'
import { generateARReconciliation } from '@/lib/reports/ar-reconciliation'
import { validBalanceDate, InvalidBalanceDate } from '@/lib/reports/ledger-date'

export const GET = withRouteContext('reports.ar_ledger', async (request, ctx) => {
  const { supabase, companyId } = ctx
  const { searchParams } = new URL(request.url)
  const asOfDate = searchParams.get('as_of_date') || undefined
  const periodId = searchParams.get('period_id') || undefined

  if (asOfDate && !validBalanceDate(asOfDate)) return errorResponseFromCode('REPORT_INVALID_DATE', ctx.log, { requestId: ctx.requestId })
  try {
    const reconciliation = periodId ? await generateARReconciliation(supabase, companyId, periodId, asOfDate) : null
    const ledger = await generateARLedger(supabase, companyId, reconciliation?.as_of_date ?? asOfDate)
    return NextResponse.json({ data: { ledger, reconciliation } })
  } catch (error) {
    if (error instanceof InvalidBalanceDate) return errorResponseFromCode('REPORT_INVALID_DATE', ctx.log, { requestId: ctx.requestId })
    throw error
  }
})
