import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { requireWritePermission } from '@/lib/auth/require-write'

ensureInitialized()

/**
 * draft → review (freeze calculations)
 *
 * Per f-skatt.md: Employer must verify F-skatt status before first payment.
 * If any employee has f_skatt_status = 'not_verified', return a warning.
 * The user can still proceed but the warning is logged for audit trail.
 */
export const POST = withRouteContext<{ params: Promise<{ id: string }> }>(
  'salary.runs.review',
  async (_request, ctx, { params }) => {
    const { supabase, companyId, user } = ctx
    const { id } = await params

    const writeCheck = await requireWritePermission(supabase, user.id)
    if (!writeCheck.ok) return writeCheck.response



    // Check for F-skatt verification warnings
    const { data: runEmployees } = await supabase
      .from('salary_run_employees')
      .select('employee:employees(first_name, last_name, f_skatt_status)')
      .eq('salary_run_id', id)

    const warnings: string[] = []
    for (const sre of runEmployees || []) {
      const emp = sre.employee as unknown as { first_name: string; last_name: string; f_skatt_status: string } | null
      if (emp?.f_skatt_status === 'not_verified') {
        warnings.push(
          `${emp.first_name} ${emp.last_name}: F-skatt ej verifierad — 30% skatteavdrag och fulla avgifter tillämpas (f-skatt.md)`
        )
      }
    }

    const { data: run, error } = await supabase
      .from('salary_runs')
      .update({ status: 'review' })
      .eq('id', id)
      .eq('company_id', companyId)
      .eq('status', 'draft')
      .select()
      .single()

    if (error?.code === '55000' && error.message?.includes('ungdomsavgiften')) {
      return NextResponse.json({
        error: 'Stäm av personens övriga löner i samma utbetalningsmånad. Slutför den tidigare körningen och beräkna sedan om lönen.',
      }, { status: 409 })
    }
    if (error?.code === '55000' || error?.code === 'PGRST116') {
      return NextResponse.json({error:'Löneunderlaget har ändrats. Läs om sidan och beräkna lönen igen.'},{status:409})
    }
    if (error || !run) {
      return NextResponse.json({ error: 'Lönekörningen måste vara i utkaststatus' }, { status: 400 })
    }

    return NextResponse.json({
      data: run,
      warnings: warnings.length > 0 ? warnings : undefined,
    })
  },
)
