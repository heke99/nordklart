import { reconciledAgi } from '@/lib/salary/agi/payment'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { withRouteContext } from '@/lib/api/with-route-context'

ensureInitialized()

/**
 * Mark the AGI period's tax payment (skatt + avgifter) as paid.
 *
 * This is a manual confirmation by the user — bank reconciliation against
 * Skattekontot transactions can also flip this flag automatically (handled
 * elsewhere via the Skattekonto sync).
 */
export const POST = withRouteContext<{ params: Promise<{ period: string }> }>(
  'bookkeeping.tax_payments.mark_paid',
  async (request, { supabase, companyId }, { params }) => {
  const { period } = await params
  const periodMatch = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period)
  if (!periodMatch) {
    return NextResponse.json(
      { error: 'Ogiltig period. Använd YYYY-MM (t.ex. 2026-04).' },
      { status: 400 }
    )
  }
  const periodYear = parseInt(periodMatch[1], 10)
  const periodMonth = parseInt(periodMatch[2], 10)

  const { data: agi, error: agiError } = await supabase
    .from('agi_declarations')
    .select('id, salary_run_id, total_tax, total_avgifter, employee_count, is_correction, xml_content, updated_at, tax_paid_at, salary_runs(payment_date,status)')
    .eq('company_id', companyId)
    .eq('period_year', periodYear)
    .eq('period_month', periodMonth)
    .maybeSingle()

  if (agiError) {
    return NextResponse.json({ error: 'Kunde inte läsa arbetsgivardeklarationen.' }, { status: 500 })
  }
  if (!agi) {
    return NextResponse.json(
      { error: `Ingen AGI för perioden ${period}.` },
      { status: 404 }
    )
  }

  const run = !Array.isArray(agi.salary_runs) ? agi.salary_runs : agi.salary_runs.length === 1 ? agi.salary_runs[0] : null
  if (agi.tax_paid_at || run?.status !== 'booked' || run.payment_date?.slice(0, 7) !== period
      || agi.total_tax + agi.total_avgifter <= 0 || !await reconciledAgi(supabase, companyId, period, agi)) {
    return NextResponse.json({ error: 'Kontrollera betalningsstatus och löneunderlag först.' }, { status: 409 })
  }

  const { data: saved, error } = await supabase
    .from('agi_declarations')
    .update({ tax_paid_at: new Date().toISOString() })
    .eq('id', agi.id)
    .eq('company_id', companyId)
    .eq('updated_at', agi.updated_at)
    .is('tax_paid_at', null)
    .select('id')
    .maybeSingle()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  if (!saved) return NextResponse.json({ error: 'Betalningsunderlaget ändrades. Läs in igen.' }, { status: 409 })
  return NextResponse.json({ data: { ok: true } })
},
  { requireWrite: true },
)
