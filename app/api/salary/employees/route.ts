import { loadSalaryDefaults } from '@/lib/salary/defaults'
import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { validateBody } from '@/lib/api/validate'
import { CreateEmployeeSchema } from '@/lib/api/schemas'
import { requireWritePermission } from '@/lib/auth/require-write'
import { assertCommercialLimit, COMMERCIAL_LIMITS } from '@/lib/platform/entitlement-limits'
import { employeeIdentityFields, legacyEmployeeExists, employeeListForReview } from '@/lib/salary/employee-identity'
import { maskPersonnummer, validatePersonnummer } from '@/lib/salary/personnummer'

ensureInitialized()

export const GET = withRouteContext('salary.employees.get', async (request, ctx) => {
  const { supabase, companyId } = ctx
  const { searchParams } = new URL(request.url)
  const activeOnly = searchParams.get('active') !== 'false'

  let query = supabase
    .from('employees')
    .select('*')
    .eq('company_id', companyId)

  if (activeOnly) {
    query = query.eq('is_active', true)
  }

  const { data, error } = await query.order('last_name')

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ data: employeeListForReview(data ?? []) })
})

export const POST = withRouteContext('salary.employees.post', async (request, ctx) => {
  const { supabase, companyId, user } = ctx
  const writeCheck = await requireWritePermission(supabase, user.id)
  if (!writeCheck.ok) return writeCheck.response



  const limitCheck = await assertCommercialLimit(
    supabase,
    companyId,
    COMMERCIAL_LIMITS.payrollEmployees,
    'Din plan tillåter inte fler löneanställda',
  )
  if (!limitCheck.ok) return limitCheck.response

  const validation = await validateBody(request, CreateEmployeeSchema)
  if (!validation.success) return validation.response
  const body = validation.data
  if (body.vacation_rule === undefined || body.semestertillagg_rate === undefined) {
    const defaults = await loadSalaryDefaults(ctx.supabase, ctx.companyId!)
    if (!defaults) return NextResponse.json({ error: 'Löneinställningar kunde inte läsas' }, { status: 500 })
    body.vacation_rule ??= defaults.vacation_rule
    body.semestertillagg_rate ??= defaults.semestertillagg_rate
  }

  // Validate personnummer format + Luhn
  const pnrValidation = validatePersonnummer(body.personnummer)
  if (!pnrValidation.valid) {
    return NextResponse.json({ error: pnrValidation.error }, { status: 400 })
  }

  if (await legacyEmployeeExists(supabase, companyId, body.personnummer)) {
    return NextResponse.json({ error: 'En anställd med detta personnummer finns redan' }, { status: 409 })
  }

  const { data: employee, error } = await supabase
    .from('employees')
    .insert({
      company_id: companyId,
      user_id: user.id,
      first_name: body.first_name,
      last_name: body.last_name,
      ...employeeIdentityFields(companyId, body.personnummer),
      employment_type: body.employment_type,
      employment_start: body.employment_start,
      employment_end: body.employment_end || null,
      employment_degree: body.employment_degree,
      salary_type: body.salary_type,
      monthly_salary: body.monthly_salary || null,
      hourly_rate: body.hourly_rate || null,
      tax_table_number: body.tax_table_number || null,
      tax_column: body.tax_column,
      tax_municipality: body.tax_municipality || null,
      is_sidoinkomst: body.is_sidoinkomst,
      f_skatt_status: body.f_skatt_status,
      clearing_number: body.clearing_number || null,
      bank_account_number: body.bank_account_number || null,
      vacation_rule: body.vacation_rule,
      vacation_days_per_year: body.vacation_days_per_year,
      semestertillagg_rate: body.semestertillagg_rate,
      email: body.email || null,
      phone: body.phone || null,
      address_line1: body.address_line1 || null,
      postal_code: body.postal_code || null,
      city: body.city || null,
      vaxa_stod_eligible: body.vaxa_stod_eligible,
      vaxa_stod_start: body.vaxa_stod_start || null,
      vaxa_stod_end: body.vaxa_stod_end || null,
    })
    .select()
    .single()

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json({ error: 'En anställd med detta personnummer finns redan' }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({
    data: {
      ...employee,
      identity_reference: undefined,
      personnummer_last4: undefined,
      personnummer: maskPersonnummer(body.personnummer),
    },
  }, { status: 201 })
})
