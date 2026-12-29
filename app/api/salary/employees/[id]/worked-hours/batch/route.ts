import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { validateBody } from '@/lib/api/validate'
import { BatchUpsertWorkedDaysSchema } from '@/lib/api/schemas'
import { requireWritePermission } from '@/lib/auth/require-write'

ensureInitialized()

interface BatchConflict {
  date: string
  reason: string
}

export const POST = withRouteContext<{ params: Promise<{ id: string }> }>(
  'salary.employees.worked_hours.batch',
  async (request, ctx, { params }) => {
    const { supabase, companyId, user } = ctx
    const { id: employeeId } = await params

    const writeCheck = await requireWritePermission(supabase, user.id)
    if (!writeCheck.ok) return writeCheck.response



    const { data: employee } = await supabase
      .from('employees')
      .select('id')
      .eq('id', employeeId)
      .eq('company_id', companyId)
      .maybeSingle()
    if (!employee) {
      return NextResponse.json({ error: 'Anställd hittades inte' }, { status: 404 })
    }

    const validation = await validateBody(request, BatchUpsertWorkedDaysSchema)
    if (!validation.success) return validation.response
    const body = validation.data

    // Dedupe dates so the user can pass an array with accidental duplicates
    // (e.g. shift-clicking over the same date twice).
    const uniqueDates = Array.from(new Set(body.dates))

    // One transaction per day allows partial success without removing
    // earlier entries on rejected dates.
    const conflicts: BatchConflict[] = []
    let inserted = 0

    for (const date of uniqueDates) {
      const { error } = await supabase.rpc('save_salary_day', {
        p_company_id: companyId, p_employee_id: employeeId, p_date: date, p_hours: body.hours,
        p_notes: body.notes ?? null, p_run_employee_id: body.salary_run_employee_id ?? null,
        p_start: body.start_time ?? null, p_end: body.end_time ?? null,
      })
      if (error) {
        // 24h cap trigger uses ERRCODE check_violation (23514) and a Swedish
        // message starting with "Total tid". Other failures are unexpected.
        if (error.message?.includes('Total tid') || error.code === '23514' || error.code === '22023') {
          conflicts.push({ date, reason: error.message })
          continue
        }
        return NextResponse.json(
          { error: error.message, inserted, conflicts },
          { status: 500 },
        )
      }
      inserted += 1
    }

    return NextResponse.json(
      { data: { inserted, conflicts } },
      { status: conflicts.length > 0 ? 207 : 201 },
    )
  },
)
