import { bankgiroLbAvailable } from '@/lib/salary/payment/lb-availability'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { withRouteContext } from '@/lib/api/with-route-context'
import { agiDates } from '@/lib/tax/agi-dates'
import { reconciledAgi } from '@/lib/salary/agi/payment'
import { generateBankgiroPaymentBgLb } from '@/lib/salary/payment/bg-lb-generator'
import { generateSkattekontoOcr, SKATTEKONTO_BANKGIRO } from '@/lib/skatteverket/skattekonto-ocr'
import { validateBankgiroNumber } from '@/lib/bankgiro/luhn'

ensureInitialized()

/**
 * Generate Bankgirot LB-fil for paying skatt + arbetsgivaravgifter for a
 * given AGI period to Skatteverket's Bankgiro 5050-1055 with the company's
 * Skattekontot OCR.
 *
 * Period format: "YYYY-MM" (e.g. "2026-04").
 *
 * Per BFL: Generated payment file is räkenskapsinformation linked to the
 * salary journal entry. Subject to 7-year retention.
 */
export const GET = withRouteContext<{ params: Promise<{ period: string }> }>(
  'bookkeeping.tax_payments.payment_file',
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
    .select('id, employee_count, is_correction, total_tax, total_avgifter, salary_run_id, xml_content, updated_at, tax_paid_at, salary_runs(payment_date,status)')
    .eq('company_id', companyId)
    .eq('period_year', periodYear)
    .eq('period_month', periodMonth)
    .maybeSingle()

  if (agiError) {
    return NextResponse.json({ error: 'Kunde inte läsa arbetsgivardeklarationen.' }, { status: 500 })
  }
  if (!agi) {
    return NextResponse.json(
      { error: `Ingen AGI för perioden ${period}. Generera AGI först.` },
      { status: 404 }
    )
  }

  const run = !Array.isArray(agi.salary_runs) ? agi.salary_runs : agi.salary_runs.length === 1 ? agi.salary_runs[0] : null
  if (agi.tax_paid_at || run?.payment_date?.slice(0, 7) !== period || run.status !== 'booked') {
    return NextResponse.json({ error: 'Kontrollera betalningsstatus, utbetalningsmånad och bokföring först.' }, { status: 409 })
  }
  if (!await reconciledAgi(supabase, companyId, period, agi)) {
    return NextResponse.json({ error: 'Löneunderlag och AGI kunde inte stämmas av. Kontrollera skatten och avgifterna.' }, { status: 409 })
  }
  const totalAmount = agi.total_tax + agi.total_avgifter
  if (totalAmount <= 0) {
    return NextResponse.json(
      { error: `Inget belopp att betala för perioden ${period}.` },
      { status: 400 }
    )
  }

  const { data: company } = await supabase
    .from('companies')
    .select('name, org_number')
    .eq('id', companyId)
    .single()

  if (!company || !company.org_number) {
    return NextResponse.json(
      { error: 'Organisationsnummer saknas för företaget.' },
      { status: 400 }
    )
  }

  const { data: settings } = await supabase
    .from('company_settings')
    .select('bankgiro, vat_base_over_40m')
    .eq('company_id', companyId)
    .single()

  if (!settings?.bankgiro) {
    return NextResponse.json(
      { error: 'Bankgironummer saknas i företagsinställningar.' },
      { status: 400 }
    )
  }

  if (!validateBankgiroNumber(settings.bankgiro)) {
    return NextResponse.json(
      { error: 'Bankgironumret är ogiltigt (felaktig kontrollsiffra).' },
      { status: 400 }
    )
  }

  const { paymentDate } = agiDates(periodYear, periodMonth, settings.vat_base_over_40m === true)
  if (!bankgiroLbAvailable(paymentDate)) {
    return NextResponse.json({ error: 'Bankgirots LB-tjänst är stängd för denna betalning. Betala via din bank.' }, { status: 409 })
  }

  let ocr: string
  try {
    const blocks = [...String(agi.xml_content).matchAll(/<gem:(HU|IU|Franvarouppgift)>([\s\S]*?)<\/gem:\1>/g)]
    const employers = [...String(agi.xml_content).matchAll(/<gem:AgRegistreradId faltkod="201">(\d+)<\/gem:AgRegistreradId>/g)]
    const identity = employers[0]?.[1]
    const registered = company.org_number.replace(/[-\s]/g, '')
    if (!identity || identity.length !== 12 || employers.length !== blocks.length
        || blocks.some(([, , body]) => body.split('<gem:AgRegistreradId').length !== 2
          || !body.includes(`<gem:AgRegistreradId faltkod="201">${identity}</gem:AgRegistreradId>`))
        || employers.some(m => m[1] !== identity)
        || (registered !== identity && registered !== identity.slice(2))) {
      return NextResponse.json({ error: 'Arbetsgivaren i AGI stämmer inte med skattekontots innehavare.' }, { status: 409 })
    }
    ocr = generateSkattekontoOcr(identity)
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Kunde inte generera OCR-nummer'
    return NextResponse.json({ error: msg }, { status: 400 })
  }

  if (paymentDate < new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })) {
    return NextResponse.json({ error: 'Planerad betalningsdag har passerat. Kontrollera skattekontot och bankens bryttider.' }, { status: 409 })
  }

  let result
  try {
    result = generateBankgiroPaymentBgLb(
      { name: company.name, senderBankgiro: settings.bankgiro },
      {
        receiverBankgiro: SKATTEKONTO_BANKGIRO,
        ocr,
        amount: totalAmount,
        receiverName: 'Skatteverket',
      },
      { paymentDate, periodLabel: period }
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Kunde inte generera betalfil'
    return NextResponse.json({ error: msg }, { status: 400 })
  }

  const { error: stampError } = await supabase
    .from('agi_declarations')
    .update({
      tax_payment_file_generated_at: new Date().toISOString(),
      tax_payment_file_format: 'bg_lb',
    })
    .eq('id', agi.id)
    .eq('company_id', companyId)
    .eq('updated_at', agi.updated_at)
    .is('tax_paid_at', null)
    .select('id').single()
  if (stampError) return NextResponse.json({ error: 'Kontrollera betalningen och försök igen.' }, { status: 409 })

  const buffer = Buffer.from(result.content, 'latin1')

  return new Response(buffer, {
    headers: {
      'Content-Type': 'text/plain; charset=iso-8859-1',
      'Content-Disposition': `attachment; filename="${result.filename}"`,
    },
  })
},
  { requireWrite: true },
)
