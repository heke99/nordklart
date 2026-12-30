import type { SupabaseClient } from '@supabase/supabase-js'
import { withRouteContext } from '@/lib/api/with-route-context'
import { z } from 'zod'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { validateBody, validateQuery } from '@/lib/api/validate'
import {
  UpsertWorkedDaySchema,
  WorkedHoursRangeQuerySchema,
} from '@/lib/api/schemas'
import { requireWritePermission } from '@/lib/auth/require-write'

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

ensureInitialized()

async function loadEmployee(
  supabase: SupabaseClient,
  employeeId: string,
  companyId: string,
) {
  const { data } = await supabase
    .from('employees')
    .select('id, salary_type')
    .eq('id', employeeId)
    .eq('company_id', companyId)
    .maybeSingle()
  return data
}

export const GET = withRouteContext<{ params: Promise<{ id: string }> }>(
  'salary.employees.worked_hours.get',
  async (request, ctx, { params }) => {
    const { supabase, companyId } = ctx
    const { id: employeeId } = await params



    const employee = await loadEmployee(supabase, employeeId, companyId)
    if (!employee) {
      return NextResponse.json({ error: 'Anställd hittades inte' }, { status: 404 })
    }

    const query = validateQuery(request, WorkedHoursRangeQuerySchema)
    if (!query.success) return query.response

    const { data, error } = await supabase
      .from('salary_worked_days')
      .select('id, work_date, hours, start_time, end_time, notes, salary_run_employee_id, created_at, updated_at')
      .eq('company_id', companyId)
      .eq('employee_id', employeeId)
      .gte('work_date', query.data.from)
      .lte('work_date', query.data.to)
      .order('work_date', { ascending: true })

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const totalHours = (data ?? []).reduce(
      (sum, d) => Math.round((sum + Number(d.hours)) * 100) / 100,
      0,
    )

    return NextResponse.json({ data, total_hours: totalHours })
  },
)

export const POST = withRouteContext<{ params: Promise<{ id: string }> }>(
  'salary.employees.worked_hours.post',
  async (request, ctx, { params }) => {
    const { supabase, companyId, user } = ctx
    const { id: employeeId } = await params

    const writeCheck = await requireWritePermission(supabase, user.id)
    if (!writeCheck.ok) return writeCheck.response



    const employee = await loadEmployee(supabase, employeeId, companyId)
    if (!employee) {
      return NextResponse.json({ error: 'Anställd hittades inte' }, { status: 404 })
    }

    const validation = await validateBody(request, UpsertWorkedDaySchema)
    if (!validation.success) return validation.response
    const body = validation.data

    const { data, error } = await supabase.rpc('save_salary_day', {
      p_company_id: companyId, p_employee_id: employeeId, p_hours: body.hours,
      p_notes: body.notes ?? null, p_run_employee_id: body.salary_run_employee_id ?? null,
      p_date: body.work_date, p_start: body.start_time ?? null, p_end: body.end_time ?? null,
    })

    if (error) {
      // The 24h cap trigger raises check_violation when worked + absence > 24h
      // for the same date. Surface a clean 409 with a Swedish message.
      if (error.message?.includes('Total tid') || error.code === '23514' || error.code === '22023') {
        return NextResponse.json({ error: error.message }, { status: 409 })
      }
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ data }, { status: 201 })
  },
)

// Two modes: ?date=YYYY-MM-DD (single row) or ?from=…&to=… (range).
const DeleteQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  date: isoDate.optional(),
})

export const DELETE = withRouteContext<{ params: Promise<{ id: string }> }>(
  'salary.employees.worked_hours.delete',
  async (request, ctx, { params }) => {
    const { supabase, companyId, user } = ctx
    const { id: employeeId } = await params

    const writeCheck = await requireWritePermission(supabase, user.id)
    if (!writeCheck.ok) return writeCheck.response



    const employee = await loadEmployee(supabase, employeeId, companyId)
    if (!employee) {
      return NextResponse.json({ error: 'Anställd hittades inte' }, { status: 404 })
    }

    const query = validateQuery(request, DeleteQuerySchema)
    if (!query.success) return query.response
    const { date, from, to } = query.data

    const hasSingle = !!date
    const hasRange = !!from && !!to
    if (!hasSingle && !hasRange) {
      return NextResponse.json(
        { error: 'Ange antingen ?date=YYYY-MM-DD eller ?from=...&to=...' },
        { status: 400 },
      )
    }

    let q = supabase
      .from('salary_worked_days')
      .delete()
      .eq('company_id', companyId)
      .eq('employee_id', employeeId)

    if (hasSingle) {
      q = q.eq('work_date', date!)
    } else {
      q = q.gte('work_date', from!).lte('work_date', to!)
    }

    const { error } = await q
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ data: { ok: true } })
  },
)
