import { reconciledAgi } from '@/lib/salary/agi/payment'
import { agiDates } from '@/lib/tax/agi-dates'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { withRouteContext } from '@/lib/api/with-route-context'

ensureInitialized()

/**
 * Get tax payment status for an AGI period.
 *
 * Returns the AGI declaration's payment-tracking fields (file generated at,
 * paid at, totals) so the UI can render the TaxPaymentPanel without
 * round-tripping to load the full declaration.
 */
export const GET = withRouteContext<{ params: Promise<{ period: string }> }>(
  'bookkeeping.tax_payments.get',
  async (request, { supabase, companyId }, { params }) => {
  const { period } = await params
  const periodMatch = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period)
  if (!periodMatch) {
    return NextResponse.json(
      { error: 'Ogiltig period. Använd YYYY-MM.' },
      { status: 400 }
    )
  }
  const periodYear = parseInt(periodMatch[1], 10)
  const periodMonth = parseInt(periodMatch[2], 10)

  const { data: agi, error: agiError } = await supabase
    .from('agi_declarations')
    .select('employee_count, is_correction, xml_content, salary_run_id, total_tax, total_avgifter, tax_payment_file_generated_at, tax_payment_file_format, tax_paid_at')
    .eq('company_id', companyId)
    .eq('period_year', periodYear)
    .eq('period_month', periodMonth)
    .maybeSingle()

  if (agiError) {
    return NextResponse.json({ error: 'Kunde inte läsa arbetsgivardeklarationen.' }, { status: 500 })
  }
  if (!agi) {
    return NextResponse.json({ data: null })
  }

  if (!await reconciledAgi(supabase, companyId, period, agi)) {
    return NextResponse.json({ error: 'Stäm av alla lönekörningar i utbetalningsmånaden innan du betalar.' }, { status: 409 })
  }

  const { data: settings, error } = await supabase.from('company_settings')
    .select('vat_base_over_40m').eq('company_id', companyId).single()
  if (error || !settings) return NextResponse.json({ error: 'Kunde inte hämta skatteinställningar.' }, { status: 500 })
  return NextResponse.json({ data: {
    salary_run_id: agi.salary_run_id,
    total_tax: agi.total_tax,
    total_avgifter: agi.total_avgifter,
    tax_payment_file_generated_at: agi.tax_payment_file_generated_at,
    tax_payment_file_format: agi.tax_payment_file_format,
    tax_paid_at: agi.tax_paid_at,
    ...agiDates(periodYear, periodMonth, settings.vat_base_over_40m === true),
  } })
},
)
