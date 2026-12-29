import { roundOre } from '@/lib/money'
import { isNetDeduction } from '@/lib/salary/effective-pay'
import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { validateBody } from '@/lib/api/validate'
import { UpdateSalaryLineItemSchema } from '@/lib/api/schemas'
import { requireWritePermission } from '@/lib/auth/require-write'

ensureInitialized()

export const PATCH = withRouteContext<{ params: Promise<{ id: string; lineId: string }> }>(
  'salary.runs.lines.patch',
  async (request, ctx, { params }) => {
    const { supabase, companyId, user } = ctx
    const { id, lineId } = await params

    const writeCheck = await requireWritePermission(supabase, user.id)
    if (!writeCheck.ok) return writeCheck.response



    // Verify run is draft
    const { data: run } = await supabase
      .from('salary_runs')
      .select('id, status')
      .eq('id', id)
      .eq('company_id', companyId)
      .single()

    if (!run) return NextResponse.json({ error: 'Lönekörning hittades inte' }, { status: 404 })
    if (run.status !== 'draft') return NextResponse.json({ error: 'Kan bara redigera utkast' }, { status: 400 })

    const validation = await validateBody(request, UpdateSalaryLineItemSchema)
    if (!validation.success) return validation.response
    const body = validation.data

    const {data: existing, error: readError} = await supabase
      .from('salary_line_items')
      .select('item_type, is_net_deduction, salary_run_employee_id, employee:salary_run_employees!inner(salary_run_id)')
      .eq('company_id', companyId)
      .eq('id', lineId)
      .eq('employee.salary_run_id', id)
      .single()
    if (readError || !existing) return NextResponse.json({error:'Rad hittades inte'}, {status:404})

    const netDeduction = isNetDeduction({...existing, ...body})
    const updates = { ...body }
    if (netDeduction) {
      updates.is_net_deduction = true
      updates.is_taxable = updates.is_avgift_basis = updates.is_vacation_basis = updates.is_gross_deduction = false
    }
    if (updates.amount !== undefined) {
      updates.amount = roundOre(netDeduction ? -Math.abs(updates.amount) : updates.amount)
    }

    const { data: updated, error } = await supabase
      .from('salary_line_items')
      .update(updates)
      .eq('salary_run_employee_id', existing.salary_run_employee_id)
      .eq('id', lineId)
      .eq('company_id', companyId)
      .select()
      .single()

    if (error || !updated) {
      return NextResponse.json({ error: 'Rad hittades inte' }, { status: 404 })
    }

    return NextResponse.json({ data: updated })
  },
)

export const DELETE = withRouteContext<{ params: Promise<{ id: string; lineId: string }> }>(
  'salary.runs.lines.delete',
  async (_request, ctx, { params }) => {
    const { supabase, companyId, user } = ctx
    const { id, lineId } = await params

    const writeCheck = await requireWritePermission(supabase, user.id)
    if (!writeCheck.ok) return writeCheck.response



    // Verify run is draft
    const { data: run } = await supabase
      .from('salary_runs')
      .select('id, status')
      .eq('id', id)
      .eq('company_id', companyId)
      .single()

    if (!run) return NextResponse.json({ error: 'Lönekörning hittades inte' }, { status: 404 })
    if (run.status !== 'draft') return NextResponse.json({ error: 'Kan bara redigera utkast' }, { status: 400 })

    const { error } = await supabase
      .from('salary_line_items')
      .delete()
      .eq('id', lineId)
      .eq('company_id', companyId)

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ data: { deleted: true } })
  },
)
