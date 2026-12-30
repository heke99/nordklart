import { salaryPaymentProblem } from '@/lib/salary/payment/payment-day'
import { bankgiroLbAvailable } from '@/lib/salary/payment/lb-availability'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { effectivePay } from '@/lib/salary/effective-pay'
import { salaryAccount } from '@/lib/salary/payment/employee-bank'
import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { requireWritePermission } from '@/lib/auth/require-write'
import { generateBgLb } from '@/lib/salary/payment/bg-lb-generator'
import { validateBankgiroNumber } from '@/lib/bankgiro/luhn'
import type { BgLbCompanyData, BgLbEmployee } from '@/lib/salary/payment/bg-lb-generator'

ensureInitialized()

/**
 * Generate Bankgirot LB-fil for a salary run.
 *
 * Availability depends on both Bankgirot's final dates and the company's
 * agreement with its bank. The file alone does not initiate a payment.
 *
 * Per BFL: The payment file is räkenskapsinformation linked to the salary
 * journal entry. Subject to 7-year retention.
 */
export const GET = withRouteContext<{ params: Promise<{ id: string }> }>(
  'salary.runs.payment.bg_lb',
  async (_request, ctx, { params }) => {
    const { supabase, companyId, user } = ctx
    const { id } = await params

    const writeCheck = await requireWritePermission(supabase, user.id)
    if (!writeCheck.ok) return writeCheck.response



    const { data: run } = await supabase
      .from('salary_runs')
      .select('*')
      .eq('id', id)
      .eq('company_id', companyId)
      .single()

    if (!run) {
      return NextResponse.json({ error: 'Lönekörning hittades inte' }, { status: 404 })
    }

    if (!['approved', 'paid', 'booked'].includes(run.status)) {
      return NextResponse.json({ error: 'Betalfil kan bara genereras efter godkännande' }, { status: 400 })
    }

    if (!bankgiroLbAvailable(run.payment_date)) {
      return errorResponseFromCode('VALIDATION_ERROR', ctx.log, {
        requestId: ctx.requestId,
        status: 409,
        messageSv: 'Bankgirot LB är inte tillgängligt för denna lönekörning. Sista fildag är 3 december 2026 och sista betaldag är 4 december 2026. Kontrollera med banken om ni kan använda pain.001.',
        messageEn: 'Bankgirot LB is unavailable for this payroll run. The last file date is 3 December 2026 and the last payment date is 4 December 2026. Check with your bank whether it supports pain.001.',
      })
    }

    const paymentProblem = salaryPaymentProblem(run.payment_date)
    if (paymentProblem) {
      return errorResponseFromCode('VALIDATION_ERROR', ctx.log, {
        requestId: ctx.requestId,
        status: 409,
        messageSv: paymentProblem,
        messageEn: 'Check the payroll date. It must be a valid Swedish banking day and cannot be in the past.',
      })
    }

    const { data: company } = await supabase
      .from('companies')
      .select('name')
      .eq('id', companyId)
      .single()

    if (!company) {
      return NextResponse.json({ error: 'Företag hittades inte' }, { status: 404 })
    }

    const { data: settings } = await supabase
      .from('company_settings')
      .select('bankgiro')
      .eq('company_id', companyId)
      .single()

    if (!settings?.bankgiro) {
      return NextResponse.json(
        { error: 'Bankgironummer saknas i företagsinställningar. Krävs för Bankgirot LB-fil.' },
        { status: 400 }
      )
    }

    if (!validateBankgiroNumber(settings.bankgiro)) {
      return NextResponse.json(
        { error: 'Bankgironumret i företagsinställningar är ogiltigt (felaktig kontrollsiffra).' },
        { status: 400 }
      )
    }

    const { data: runEmployees, count, error: rosterError } = await supabase
      .from('salary_run_employees')
      .select('*, employee:employees(first_name, last_name, clearing_number, bank_account_number)', { count: 'exact' })
      .eq('salary_run_id', id)
      .eq('company_id', companyId)

    if (rosterError || !runEmployees || runEmployees.length !== count) {
      return errorResponseFromCode('SALARY_ROSTER_INCOMPLETE', ctx.log, { requestId: ctx.requestId })
    }
    if (runEmployees.length === 0) {
      return NextResponse.json({ error: 'Inga anställda i lönekörningen' }, { status: 400 })
    }

    const payments = runEmployees.map(sre => ({ sre, pay: effectivePay(sre) }))
    if (payments.some(({pay}) => !pay.valid)) {
      return NextResponse.json({ error: 'Ogiltigt skatteavdrag eller negativ nettolön' }, { status: 400 })
    }
    const recipients = payments.filter(({pay}) => pay.net > 0)
    if (!recipients.length) {
      return NextResponse.json({ error: 'Inga positiva belopp att betala ut' }, { status: 400 })
    }
    const invalidRecipients = recipients.flatMap(({sre}) => {
      const emp = sre.employee as { first_name: string; last_name: string; clearing_number: string | null; bank_account_number: string | null } | null
      if (!emp) return ['Okänd anställd']
      return salaryAccount(emp.clearing_number, emp.bank_account_number) ? [] : [`${emp.first_name} ${emp.last_name}`]
    })

    if (invalidRecipients.length > 0) {
      return NextResponse.json(
        { error: `Bankuppgifter saknas eller är ogiltiga för ${invalidRecipients.join(', ')}` },
        { status: 400 }
      )
    }

    const companyData: BgLbCompanyData = {
      name: company.name,
      senderBankgiro: settings.bankgiro,
    }

    const employees: BgLbEmployee[] = recipients
      .map(({ sre, pay }) => {
        const emp = sre.employee as {
          first_name: string
          last_name: string
          clearing_number: string
          bank_account_number: string
        }
        return {
          name: `${emp.first_name} ${emp.last_name}`,
          clearingNumber: emp.clearing_number,
          bankAccountNumber: emp.bank_account_number,
          netSalary: pay.net,
        }
      })

    const periodLabel = `${run.period_year}-${String(run.period_month).padStart(2, '0')}`

    let result
    try {
      result = generateBgLb(companyData, employees, {
        paymentDate: run.payment_date,
        periodLabel,
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kunde inte generera Bankgirot LB-fil'
      return NextResponse.json({ error: msg }, { status: 400 })
    }

    await supabase
      .from('salary_runs')
      .update({
        payment_file_format: 'bg_lb',
        payment_file_generated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('company_id', companyId)

    // ISO 8859-1 encoding — re-encode the JS string to Latin-1 bytes.
    const buffer = Buffer.from(result.content, 'latin1')

    return new Response(buffer, {
      headers: {
        'Cache-Control': 'private, no-store',
        'Content-Type': 'text/plain; charset=iso-8859-1',
        'Content-Disposition': `attachment; filename="${result.filename}"`,
      },
    })
  },
)
