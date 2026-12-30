import { salaryPaymentProblem } from '@/lib/salary/payment/payment-day'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { effectivePay } from '@/lib/salary/effective-pay'
import { salaryAccount } from '@/lib/salary/payment/employee-bank'
import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { requireWritePermission } from '@/lib/auth/require-write'
import { generatePain001 } from '@/lib/salary/payment/pain001-generator'
import { getBranding } from '@/lib/branding/service'
import type { Pain001CompanyData, Pain001Employee } from '@/lib/salary/payment/pain001-generator'

ensureInitialized()

/**
 * Generate pain.001 (ISO 20022) payment file for a salary run.
 *
 * Per BFL: The payment file is räkenskapsinformation/underlag linked to
 * the salary journal entry. Subject to 7-year retention.
 *
 * The file is uploaded to the bank's corporate portal for batch payment.
 */
export const GET = withRouteContext<{ params: Promise<{ id: string }> }>(
  'salary.runs.payment.pain001',
  async (_request, ctx, { params }) => {
    const { supabase, companyId, user } = ctx
    const { id } = await params

    const writeCheck = await requireWritePermission(supabase, user.id)
    if (!writeCheck.ok) return writeCheck.response



    // Load salary run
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

    const paymentProblem = salaryPaymentProblem(run.payment_date)
    if (paymentProblem) {
      return errorResponseFromCode('VALIDATION_ERROR', ctx.log, {
        requestId: ctx.requestId,
        status: 409,
        messageSv: paymentProblem,
        messageEn: 'Check the payroll date. It must be a valid Swedish banking day and cannot be in the past.',
      })
    }

    // Load company + settings
    const { data: company } = await supabase
      .from('companies')
      .select('name, org_number')
      .eq('id', companyId)
      .single()

    const { data: settings } = await supabase
      .from('company_settings')
      .select('iban, bic')
      .eq('company_id', companyId)
      .single()

    if (!company) {
      return NextResponse.json({ error: 'Företag hittades inte' }, { status: 404 })
    }

    if (!settings?.iban || !settings?.bic) {
      return NextResponse.json({ error: 'IBAN och BIC krävs i företagsinställningar för betalfil' }, { status: 400 })
    }

    // Load employees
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

    // Validate all employees have bank accounts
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

    const companyData: Pain001CompanyData = {
      name: company.name,
      orgNumber: company.org_number || '',
      iban: settings.iban,
      bic: settings.bic,
    }

    const employees: Pain001Employee[] = recipients
      .map(({ sre, pay }) => {
        const emp = sre.employee as { first_name: string; last_name: string; clearing_number: string; bank_account_number: string }
        return {
          name: `${emp.first_name} ${emp.last_name}`,
          clearingNumber: emp.clearing_number,
          bankAccountNumber: emp.bank_account_number,
          netSalary: pay.net,
        }
      })

    const periodLabel = `${run.period_year}-${String(run.period_month).padStart(2, '0')}`
    const messageId = `${getBranding().appName.toUpperCase()}-${company.org_number?.replace('-', '')}-${periodLabel}`

    const xml = generatePain001(companyData, employees, {
      messageId,
      paymentDate: run.payment_date,
      periodLabel,
    })

    await supabase
      .from('salary_runs')
      .update({
        payment_file_format: 'pain001',
        payment_file_generated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('company_id', companyId)

    return new Response(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Disposition': `attachment; filename="pain001_lon_${periodLabel}.xml"`,
      },
    })
  },
)
