import { effectivePay } from '@/lib/salary/effective-pay'
import { employeeIdentityReadable } from '@/lib/salary/employee-identity'
import { salaryAccount } from '@/lib/salary/payment/employee-bank'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { withRouteContext } from '@/lib/api/with-route-context'
import { eventBus } from '@/lib/events'

ensureInitialized()

/** review → approved (authorization recorded, with pre-approve validation) */
export const POST = withRouteContext<{ params: Promise<{ id: string }> }>(
  'salary.run.approve',
  async (_request, { supabase, companyId, user }, { params }) => {
    const { id } = await params

    // Verify run exists and is in review status
    const { data: run, error: runError } = await supabase
      .from('salary_runs')
      .select('*')
      .eq('id', id)
      .eq('company_id', companyId)
      .eq('status', 'review')
      .single()

    if (runError || !run) {
      return NextResponse.json({ error: 'Lönekörningen måste vara i granskningsstatus' }, { status: 400 })
    }

    // Load all employees in this run for validation
    const { data: runEmployees, error: employeeError } = await supabase
      .from('salary_run_employees')
      .select('*, employee:employees(first_name, last_name, personnummer, clearing_number, bank_account_number, email)')
      .eq('salary_run_id', id)
      .eq('company_id', companyId)

    if (employeeError) {
      return NextResponse.json({ error: 'Lönekörningens anställda kunde inte läsas' }, { status: 500 })
    }

    const validationErrors: string[] = []
    if (!runEmployees?.length) validationErrors.push('Lönekörningen saknar anställda')
    const warnings: string[] = []

    for (const sre of runEmployees || []) {
      const emp = sre.employee as {
        personnummer: string
        first_name: string
        last_name: string
        clearing_number: string | null
        bank_account_number: string | null
        email: string | null
      } | null
      if (!emp) {
        validationErrors.push('En anställd i lönekörningen kunde inte läsas')
        continue
      }
      const name = `${emp.first_name} ${emp.last_name}`

      // Bank details required for payment
      if (!employeeIdentityReadable(emp.personnummer)) {
        validationErrors.push(`${name}: Kontrollera personnummer före godkännande`)
      }
      const pay = effectivePay(sre)
      if (!pay.valid) {
        validationErrors.push(`${name}: Kontrollera skatteavdrag och nettolön före godkännande`)
      }
      if (pay.valid && !Number.isSafeInteger(pay.tax)) {
        validationErrors.push(`${name}: Beräkna om lönen eller justera skatteavdraget till hela kronor före godkännande`)
      }
      if (pay.net > 0 && !salaryAccount(emp.clearing_number, emp.bank_account_number)) {
        validationErrors.push(`${name}: Bankuppgifter saknas eller är ogiltiga (clearingnummer och/eller kontonummer)`)
      }

      // Must have been calculated (calculation_breakdown exists)
      if (!sre.calculation_breakdown) {
        validationErrors.push(`${name}: Beräkning saknas — kör beräkning först`)
      }

      // Warning: no email means pay slip cannot be sent
      if (!emp.email) {
        warnings.push(`${name}: E-post saknas — lönebesked kan inte skickas`)
      }
    }

    if (validationErrors.length > 0) {
      return NextResponse.json({
        error: 'Valideringsfel — korrigera innan godkännande',
        details: validationErrors,
        warnings,
      }, { status: 400 })
    }

    // All validation passed — approve
    const { data: updatedRun, error } = await supabase
      .from('salary_runs')
      .update({
        status: 'approved',
        approved_by: user.id,
        approved_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('company_id', companyId)
      .eq('status', 'review')
      .select()
      .single()

    if (error?.code === '55000' || error?.code === 'PGRST116') {
      return NextResponse.json({error:'Löneunderlaget har ändrats. Läs om sidan och beräkna lönen igen.'},{status:409})
    }
    if (error || !updatedRun) {
      return NextResponse.json({ error: 'Kunde inte godkänna lönekörningen' }, { status: 500 })
    }

    await eventBus.emit({
      type: 'salary_run.approved',
      payload: { salaryRunId: id, approvedBy: user.id, userId: user.id, companyId },
    })

    return NextResponse.json({ data: updatedRun, warnings })
  },
  { requireWrite: true },
)
