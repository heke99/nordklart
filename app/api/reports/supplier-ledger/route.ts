import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { generateSupplierLedger } from '@/lib/reports/supplier-ledger'
import { generateReconciliation } from '@/lib/reports/supplier-reconciliation'
import { validBalanceDate, InvalidBalanceDate } from '@/lib/reports/ledger-date'

export const GET = withRouteContext('reports.supplier_ledger', async (request, ctx) => {
  const { supabase, companyId } = ctx
  const { searchParams } = new URL(request.url)
  const asOfDate = searchParams.get('as_of_date') || undefined
  const periodId = searchParams.get('period_id') || undefined

  if (asOfDate && !validBalanceDate(asOfDate)) return errorResponseFromCode('REPORT_INVALID_DATE', ctx.log, { requestId: ctx.requestId })
  try {
    const reconciliation = periodId ? await generateReconciliation(supabase, companyId, periodId, asOfDate) : null
    const ledger = await generateSupplierLedger(supabase, companyId, reconciliation?.as_of_date ?? asOfDate)
    return NextResponse.json({ data: { ledger, reconciliation } })
  } catch (error) {
    if (error instanceof InvalidBalanceDate) return errorResponseFromCode('REPORT_INVALID_DATE', ctx.log, { requestId: ctx.requestId })
    throw error
  }
})
