import { specificationsMatch } from './specifications'
import { completeRoster } from '../roster'
import { roundOre } from '@/lib/money'
import { FUEL_NOT_SUPPORTED, agiFeeBasis, agiPayment, feeCategory, paymentMatches, singlePaymentRun } from './payment'
import { forPayrollCalculation } from '@/lib/salary/employee-identity'
/**
 * Shared AGI XML generation + persistence orchestration.
 *
 * Both the internal dashboard route (`GET /api/salary/runs/{id}/agi/xml`)
 * and the v1 public route (`POST /api/v1/companies/{companyId}/salary-runs/{id}/generate-agi`)
 * call this helper. It loads the salary run + employees + per-day absence
 * records, builds the Skatteverket AGI XML, upserts the agi_declarations
 * row (correction-aware), updates `salary_runs.agi_generated_at`, emits
 * `agi.generated`. Only a signed receipt completes the filing deadline.
 *
 * Returns a discriminated result so callers can wrap it in their own
 * response envelope (internal uses raw `Response`; v1 uses the JSON `ok`
 * envelope with `xml` embedded as a string field).
 *
 * Per agi-filing.md:
 *   - FK570 (specifikationsnummer) MUST stay consistent per employee
 *   - Corrections resubmit with same FK570 — a different number = a new record
 *   - XML is räkenskapsinformation; stored for 7-year retention per BFL 7 kap
 *   - Filing deadline: the 12th of the following month (17th in Jan/Aug for
 *     companies ≤ 40 MSEK turnover)
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import {
  generateAGIXml,
  buildIndividuppgifterSnapshot,
  AGIIncompleteDataError,
  AGIPayloadTooLargeError,
} from './xml-generator'
import type { AGIEmployeeData, AGICompanyData, AGITotals } from './xml-generator'
import { eventBus } from '@/lib/events'
import type { Logger } from '@/lib/logger'

// Strict runtime validation of the joined salary_run_employees row. Without
// this, columns added by recent migrations (removed_from_agi,
// benefits_adjusted, vaxa_stod_eligible, employment_start,
// housing_benefit_type) reaching the mapper as null/undefined would silently
// fall back to Boolean(undefined) = false and mis-emit regulatory flags.
// Zod produces an explicit error instead.
const EmployeeJoinSchema = z
  .object({
    personnummer: z.string().min(1, 'employee.personnummer saknas'),
    specification_number: z.number().int().min(1, 'employee.specification_number måste vara ≥ 1'),
    f_skatt_status: z.string(),
    monthly_salary: z.number().nullable().optional(),
    vaxa_stod_eligible: z.boolean().nullable().optional(),
    employment_start: z.string().nullable().optional(),
    housing_benefit_type: z.enum(['smahus', 'ej_smahus']).nullable().optional(),
  })
  .passthrough()

const LineItemSchema = z
  .object({
    item_type: z.string(),
    amount: z.number().nullable().optional(),
    quantity: z.number().nullable().optional(),
  })
  .passthrough()

const SalaryRunEmployeeRowSchema = z
  .object({
    employee_id: z.string().uuid(),
    gross_salary: z.number(),
    tax_withheld: z.number(),
    tax_withheld_override: z.number().nullable().optional(),
    avgifter_basis: z.number(),
    avgifter_basis_override: z.number().nullable().optional(),
    avgifter_amount: z.number(),
    avgifter_amount_override: z.number().nullable().optional(),
    avgifter_rate: z.number(),
    avgifter_category: z.string().nullable().optional(),
    removed_from_agi: z.boolean().nullable().optional(),
    benefits_adjusted: z.boolean().nullable().optional(),
    sick_days: z.number().nullable().optional(),
    vab_days: z.number().nullable().optional(),
    parental_days: z.number().nullable().optional(),
    employee: EmployeeJoinSchema.nullable(),
    line_items: z.array(LineItemSchema).nullable().optional(),
  })
  .passthrough()

type SalaryRunEmployeeRow = z.infer<typeof SalaryRunEmployeeRowSchema>

const ELIGIBLE_STATUSES = ['review', 'approved', 'paid', 'booked'] as const

export interface GenerateAgiDeclarationArgs {
  supabase: SupabaseClient
  companyId: string
  userId: string
  /** Falls back into AGI contactEmail when company_settings + profile both have none. */
  userEmail: string | null
  salaryRunId: string
  log: Logger
  requestId: string
}

export type GenerateAgiDeclarationResult =
  | {
      ok: true
      xml: string
      agiDeclarationId: string
      periodYear: number
      periodMonth: number
      employeeCount: number
      isCorrection: boolean
      totals: AGITotals
      orgNumber: string
    }
  | {
      ok: false
      code: string
      details?: unknown
      status?: number
    }

function sumLineItemAmounts(
  lineItems: Array<Record<string, unknown>>,
  types: string[],
): number {
  return lineItems
    .filter((li) => types.includes(li.item_type as string))
    .reduce((sum, li) => sum + Math.round(((li.amount as number) || 0) * 100), 0) / 100
}

export async function generateAgiDeclaration(
  args: GenerateAgiDeclarationArgs,
): Promise<GenerateAgiDeclarationResult> {
  const { supabase, companyId, userId, userEmail, salaryRunId, log, requestId } = args
  const opLog = log.child({ salaryRunId })

  // 1. Run + status precheck.
  const { data: run, error: runError } = await supabase
    .from('salary_runs')
    .select('*')
    .eq('id', salaryRunId)
    .eq('company_id', companyId)
    .single()

  if (runError || !run) {
    return { ok: false, code: 'SALARY_RUN_NOT_FOUND' }
  }
  if (!ELIGIBLE_STATUSES.includes((run.status as typeof ELIGIBLE_STATUSES[number]))) {
    return {
      ok: false,
      code: 'AGI_GENERATE_NOT_BOOKABLE',
      details: { current_status: run.status, eligible_statuses: ELIGIBLE_STATUSES },
    }
  }

  // The reporting period follows availability of pay. Calendar absences
  // still belong to the work period that affected that pay.
  const paymentPeriod = run.payment_date?.slice(0, 7)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(paymentPeriod ?? '')) {
    return { ok: false, code: 'VALIDATION_ERROR', details: { reason: 'payment_date' } }
  }
  const [periodYear, periodMonth] = paymentPeriod.split('-').map(Number)

  // 2. Company + settings + profile (for contact info).
  const { data: company } = await supabase
    .from('companies')
    .select('name, org_number')
    .eq('id', companyId)
    .single()

  if (!company) {
    return { ok: false, code: 'COMPANY_NOT_FOUND' }
  }

  const { data: settings } = await supabase
    .from('company_settings')
    .select('org_number, phone, email')
    .eq('company_id', companyId)
    .single()

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, email')
    .eq('id', userId)
    .single()

  // 3. Roster + line items + per-day absence.
  const { data: runEmployees, error: rosterError, count: rosterCount } = await supabase
    .from('salary_run_employees')
    .select(
      '*, employee:employees(personnummer, specification_number, f_skatt_status, monthly_salary, vaxa_stod_eligible, employment_start, housing_benefit_type), line_items:salary_line_items(*), line_count:salary_line_items(count)',
      { count: 'exact' },
    )
    .eq('company_id', companyId)
    .eq('salary_run_id', salaryRunId)

  if (rosterError || !completeRoster(runEmployees, rosterCount)) {
    return { ok: false, code: 'DATABASE_ERROR', details: { reason: 'incomplete_salary_roster' } }
  }
  if (!runEmployees || runEmployees.length === 0) {
    return { ok: false, code: 'SALARY_RUN_NO_EMPLOYEES' }
  }

  // 4. Build AGI input shapes.
  const companyData: AGICompanyData = {
    orgNumber: (settings?.org_number || company.org_number || '').trim(),
    companyName: company.name,
    periodYear,
    periodMonth,
    contactName: (profile?.full_name || company.name || '').trim(),
    contactPhone: (settings?.phone || '').trim(),
    contactEmail: (settings?.email || profile?.email || userEmail || '').trim(),
  }

  // A correction may supersede its own predecessor only. Never lose an
  // unrelated run if two work periods are paid in the same month.
  const { data: existingAgi, error: existingError } = await supabase
    .from('agi_declarations')
    .select('id, salary_run_id, status, updated_at, xml_content, is_correction, submitted_at, total_tax, total_avgifter, total_gross, total_avgifter_basis, employee_count, individuppgifter')
    .eq('company_id', companyId)
    .eq('period_year', periodYear)
    .eq('period_month', periodMonth)
    .maybeSingle()
  if (existingError) return { ok: false, code: 'DATABASE_ERROR', details: existingError }
  const replacesRun = existingAgi && existingAgi.salary_run_id !== run.id
  if ((replacesRun && (!run.corrects_run_id || existingAgi.salary_run_id !== run.corrects_run_id))
      || !await singlePaymentRun(supabase, companyId, paymentPeriod, run.id)) {
    return { ok: false, code: 'VALIDATION_ERROR', status: 409, details: {
      message: 'En annan lönekörning finns i samma utbetalningsmånad. Stäm av samtliga utbetalningar före AGI.',
    } }
  }
  if (replacesRun && existingAgi.status === 'pending_signature') {
    return { ok: false, code: 'VALIDATION_ERROR', status: 409, details: {
      message: 'Tidigare AGI väntar på underskrift. Kontrollera status före rättelse.',
    } }
  }
  // Replacing an unfiled draft is still the first report of absence.
  const isCorrection = Boolean(existingAgi?.is_correction || (replacesRun &&
    (existingAgi.submitted_at || ['submitted', 'accepted'].includes(existingAgi.status))))

  // Load per-day absence (VAB + parental only — sick days go to FK separately).
  const periodStart = `${run.period_year}-${String(run.period_month).padStart(2, '0')}-01`
  const periodEndDate = new Date(Date.UTC(run.period_year, run.period_month, 0))
  const periodEnd = periodEndDate.toISOString().slice(0, 10)
  const employeeIds = (runEmployees as Array<{ employee_id: string }>)
    .map((sre) => sre.employee_id)
    .filter(Boolean)

  const absenceByEmployee = new Map<
    string,
    Array<{
      date: string
      type: 'vab' | 'parental'
      hours: number
      specifikationsnummer: number
    }>
  >()
  if (!isCorrection && paymentPeriod >= '2025-01' && employeeIds.length > 0) {
    const { data: absenceRows, error: absenceError, count } = await supabase
      .from('salary_absence_days')
      .select('employee_id, absence_date, absence_type, hours, franvaro_specifikationsnummer', {count:'exact'})
      .eq('company_id', companyId)
      .in('absence_type', ['vab', 'parental'])
      .gte('absence_date', periodStart)
      .lte('absence_date', periodEnd)
      .in('employee_id', employeeIds)
    if (absenceError || !absenceRows || count !== absenceRows.length) {
      return {ok:false, code:'DATABASE_ERROR', details:{reason:'incomplete_absence_records'}}
    }
    for (const row of absenceRows as Array<{
      employee_id: string
      absence_date: string
      absence_type: 'vab' | 'parental'
      hours: number
      franvaro_specifikationsnummer: number | null
    }>) {
      if (row.franvaro_specifikationsnummer == null || !Number.isInteger(row.franvaro_specifikationsnummer) ||
          row.franvaro_specifikationsnummer <= 0 || !Number.isFinite(row.hours) || row.hours <= 0 || row.hours > 24) {
        return {ok:false, code:'VALIDATION_ERROR', details:{reason:'invalid_absence_record'}}
      }
      const list = absenceByEmployee.get(row.employee_id) ?? []
      list.push({
        date: row.absence_date,
        type: row.absence_type,
        hours: Number(row.hours ?? 8),
        specifikationsnummer: row.franvaro_specifikationsnummer,
      })
      absenceByEmployee.set(row.employee_id, list)
    }
  }

  // Validate the joined rows up-front so a malformed Supabase response
  // (missing column, wrong type, null specification_number, …) surfaces as
  // a clean AGIIncompleteDataError instead of silently emitting wrong
  // flags later. See SalaryRunEmployeeRowSchema definition above.
  const parsedRows: SalaryRunEmployeeRow[] = (runEmployees as unknown[]).map((raw, idx) => {
    const parsed = SalaryRunEmployeeRowSchema.safeParse(raw)
    if (!parsed.success) {
      const fields = parsed.error.issues.map((iss) => iss.path.join('.')).join(', ')
      throw new AGIIncompleteDataError(
        `salary_run_employees rad ${idx} har ogiltig form (saknar/felaktiga fält: ${fields}). ` +
          'Detta blockerar AGI-generering eftersom Skatteverket annars skulle få bogus värden ' +
          '(till exempel emitterade flaggor eller specifikationsnummer = 0).',
        ['salary_run_employees'],
      )
    }
    return parsed.data
  })

  if (parsedRows.some(row => !row.removed_from_agi && row.line_items?.some(item => item.item_type === 'benefit_fuel'))) {
    return { ok: false, code: 'VALIDATION_ERROR', status: 409, details: { message: FUEL_NOT_SUPPORTED } }
  }
  if (periodYear >= 2026 && parsedRows.some(row => !row.removed_from_agi && row.avgifter_category === 'vaxa_stod')) {
    return { ok: false, code: 'VALIDATION_ERROR', status: 409, details: {
      message: 'Beräkna om lönen. Från januari 2026 söks växa-stöd separat efter redovisning av arbetsgivaravgifter.',
    } }
  }

  // Cutoff for the Växa-stöd FK062/FK063 split: pre-2024-05-01 hires get the
  // legacy "första anställda"-flag (FK062); 2024-05-01 and later get the
  // utvidgat växa-stöd flag (FK063). Cutoff from Skatteverket spec (Prop.
  // 2023/24:80, RAML revisionshistorik 1.19).
  const VAXA_STOD_FK063_CUTOFF = '2024-05-01'

  const employeeData: AGIEmployeeData[] = parsedRows.map((sre) => {
      const emp = sre.employee
      const lineItems = (sre.line_items ?? []) as Array<{ item_type: string; amount?: number | null; quantity?: number | null }>

      const benefitCar = sumLineItemAmounts(lineItems, ['benefit_car'])
      const benefitHousing = sumLineItemAmounts(lineItems, ['benefit_housing'])
      // Meals and other benefits share one box. Drop öre only on the combined value.
      const benefitMeals = sumLineItemAmounts(lineItems, ['benefit_meals'])
      // FK012 SkatteplOvrigaFormanerUlagAG is the catch-all for taxable
      // benefits without their own FK code (bike, wellness, "other") PLUS
      // the krona-amount for housing (since FK041/FK043 carry only the flag).
      const benefitOther = sumLineItemAmounts(lineItems, [
        'benefit_bike',
        'benefit_wellness',
        'benefit_other',
      ]) + benefitHousing

      // Default housing type: if the employee got a housing benefit line
      // item but no housing_benefit_type is set, treat as 'ej_smahus' (the
      // more common case). NULL with no benefit line item → no flag emitted.
      let housingBenefit: 'smahus' | 'ej_smahus' | undefined
      if (benefitHousing > 0) {
        housingBenefit = emp?.housing_benefit_type ?? 'ej_smahus'
      }

      const absenceEvents = absenceByEmployee.get(sre.employee_id)

      // FK062/FK063 were removed from the AGI from redovisningsperiod 2026-01:
      // växa-stöd is now claimed afterwards in Skatteverket's e-tjänst
      // "Ansök om växa-stöd" (full avgifter are declared). Emit the flag only
      // for earlier periods (corrections of 2025 declarations).
      const vaxaFlagPeriod = periodYear * 100 + periodMonth < 202601
      let vaxaStod: 'forsta_anstalld' | 'vaxa_stod' | undefined
      if (emp?.vaxa_stod_eligible && vaxaFlagPeriod) {
        vaxaStod =
          emp.employment_start && emp.employment_start < VAXA_STOD_FK063_CUTOFF
            ? 'forsta_anstalld'
            : 'vaxa_stod'
      }

      // Växa-stöd (employment-start-gated relief, 10.21 % avgifter) and the
      // ungdomsrabatt (age-gated relief, 'youth' avgifter_category) are
      // distinct statutory programs and must not be claimed for the same
      // employee in the same period. Catching this at generation time
      // avoids emitting an FK062/FK063 flag inconsistent with the FK061
      // category total.
      if (emp?.vaxa_stod_eligible && vaxaFlagPeriod && sre.avgifter_category === 'youth') {
        throw new AGIIncompleteDataError(
          `Anställd ${emp?.specification_number ?? '?'}: kan inte kombinera växa-stöd ` +
            '(FK062/FK063) med ungdomsrabatt (avgifter_category="youth") — programmen är ömsesidigt uteslutande. ' +
            'Välj ett av dem under anställdas inställningar.',
          ['vaxa_stod_eligible', 'avgifter_category'],
        )
      }

      const isFSkatt = emp?.f_skatt_status === 'f_skatt'
      // Honor advanced-mode per-employee overrides set during review.
      const effectiveTax = Math.trunc(sre.tax_withheld_override ?? sre.tax_withheld)
      const effectiveAvgifterBasis = agiFeeBasis(sre)
      return {
        personnummer: forPayrollCalculation(emp?.personnummer ?? ''),
        specificationNumber: emp?.specification_number ?? 0,
        removed: Boolean(sre.removed_from_agi),
        grossSalary: sre.gross_salary,
        taxWithheld: effectiveTax,
        avgifterBasis: effectiveAvgifterBasis,
        fSkattPayment: isFSkatt ? sre.gross_salary : undefined,
        // F-skatt payees: cash goes to FK131 and benefits to the ej-UlagSA
        // variants (FK132/FK133/FK134/FK137/FK138). Regular employees
        // get FK011 + FK012/FK013/FK018/FK041/FK043.
        benefitsExcludedFromSAUnderlag: isFSkatt ? true : undefined,
        benefitCar: benefitCar > 0 ? benefitCar : undefined,
        benefitMeals: benefitMeals > 0 ? benefitMeals : undefined,
        housingBenefit,
        benefitOther: benefitOther > 0 ? roundOre(benefitOther) : undefined,
        benefitsAdjusted: Boolean(sre.benefits_adjusted),
        vaxaStod,
        sickDays: (sre.sick_days ?? 0) > 0 ? (sre.sick_days ?? 0) : undefined,
        vabDays: (sre.vab_days ?? 0) > 0 ? (sre.vab_days ?? 0) : undefined,
        parentalDays:
          (sre.parental_days ?? 0) > 0 ? (sre.parental_days ?? 0) : undefined,
        absenceEvents: absenceEvents && absenceEvents.length > 0 ? absenceEvents : undefined,
      }
    },
  )

  // 5. Build totals: avgifter by category (with rate-heuristic fallback for legacy runs).
  // Removed-from-AGI rows (FK205 borttag) are tombstones — they must not
  // contribute to FK497/FK487/FK499 because the prior submission's amounts
  // remain on file at Skatteverket; the borttag just removes the IU itself.
  const activeEmployees = parsedRows.filter((sre) => !sre.removed_from_agi)
  const avgifterByCategory: AGITotals['avgifterByCategory'] = {}
  for (const sre of activeEmployees) {
    const category = feeCategory(sre)
    const cat = (avgifterByCategory as Record<string, { basis: number; amount: number }>)[
      category
    ] || { basis: 0, amount: 0 }
    cat.basis += agiFeeBasis(sre)
    cat.amount += sre.avgifter_amount_override ?? sre.avgifter_amount
    ;(avgifterByCategory as Record<string, { basis: number; amount: number }>)[category] = cat
  }
  // The legacy FK499 calculation applies only through June 2024.
  const calcParams = ((run.calculation_params as Record<string, unknown>) ?? {}) as {
    sjuklonRate?: number
    sjuklon_rate?: number
  }
  const sjuklonRate = calcParams.sjuklonRate ?? calcParams.sjuklon_rate ?? 0.8
  let totalSjuklonekostnad = 0
  for (const sre of paymentPeriod <= '2024-06' ? activeEmployees : []) {
    const monthly = sre.employee?.monthly_salary ?? 0
    if (!monthly) continue
    const dailyRate = monthly / 21
    const lineItems = (sre.line_items ?? []) as Array<{ item_type: string; amount?: number | null; quantity?: number | null }>
    for (const li of lineItems) {
      if (li.item_type === 'sick_day2_14') {
        const days = li.quantity ?? 0
        totalSjuklonekostnad += dailyRate * sjuklonRate * days
      }
    }
  }

  const totals: AGITotals = {
    ...agiPayment(activeEmployees, run.calculation_params),
    totalAvgifterBasis: activeEmployees.reduce(
      (s, e) => s + agiFeeBasis(e),
      0,
    ),
    totalSjuklonekostnad: roundOre(totalSjuklonekostnad),
    avgifterByCategory,
  }

  // Soft AGI deadline check: warn (but don't block) when generating for a
  // future period or one whose Skatteverket correction window is clearly
  // past. Filing deadline is the 12th (17th in Jan/Aug for small employers)
  // of the month after the period; SKV accepts corrections for a long time
  // after, but a period > 13 months in the past is almost certainly a
  // misclick. Surface via the logger so audit log + Sentry both see it.
  {
    const now = new Date()
    const currentYM = now.getUTCFullYear() * 12 + (now.getUTCMonth() + 1)
    const periodYM = periodYear * 12 + periodMonth
    if (periodYM > currentYM) {
      opLog.warn('AGI generated for future period', {
        companyId,
        periodYear,
        periodMonth,
      })
    } else if (currentYM - periodYM > 13) {
      opLog.warn('AGI generated for period > 13 months past', {
        companyId,
        periodYear,
        periodMonth,
      })
    }
  }

  const individuppgifter = buildIndividuppgifterSnapshot(employeeData)
  if (!specificationsMatch(existingAgi, individuppgifter, isCorrection)) {
    return { ok: false, code: 'VALIDATION_ERROR', status: 409, details: {
      message: 'Kontrollera mottagare och specifikationsnummer (FK570) mot tidigare AGI. Borttag kräver en rättelse av samma individuppgift.',
    } }
  }

  // 7. Generate XML.
  let xml: string
  try {
    xml = generateAGIXml(companyData, employeeData, totals, isCorrection)
  } catch (err) {
    if (err instanceof AGIIncompleteDataError) {
      return {
        ok: false,
        code: 'AGI_INCOMPLETE_DATA',
        details: { missing_fields: err.missingFields, message: err.message },
      }
    }
    if (err instanceof AGIPayloadTooLargeError) {
      return {
        ok: false,
        code: 'AGI_PAYLOAD_TOO_LARGE',
        details: {
          message: err.message,
          size_bytes: err.sizeBytes,
          limit_bytes: err.limitBytes,
        },
        status: 413,
      }
    }
    throw err
  }

  const payload = {
    xml_content: xml, individuppgifter, salary_run_id: run.id,
    total_gross: activeEmployees.reduce((sum, e) => sum + Math.trunc(e.gross_salary), 0),
    total_tax: totals.totalTax, total_avgifter_basis: totals.totalAvgifterBasis,
    total_avgifter: totals.totalAvgifterAmount, employee_count: employeeData.length,
    is_correction: isCorrection, status: 'generated',
  }
  const locked = !replacesRun && ['submitted', 'accepted', 'pending_signature'].includes(existingAgi?.status)
  if (locked && existingAgi) {
    if (!existingAgi.xml_content || !paymentMatches(paymentPeriod, existingAgi, parsedRows, run.calculation_params)
        || existingAgi.employee_count !== payload.employee_count
        || existingAgi.total_gross !== roundOre(payload.total_gross)
        || existingAgi.total_avgifter_basis !== roundOre(payload.total_avgifter_basis)) {
      return { ok: false, code: 'VALIDATION_ERROR', status: 409, details: {
        message: 'Sparad AGI stämmer inte med löneunderlaget. Kontrollera behovet av rättelse.',
      } }
    }
    return {
      ok: true, xml: existingAgi.xml_content, agiDeclarationId: existingAgi.id,
      periodYear, periodMonth, employeeCount: employeeData.length, isCorrection, totals,
      orgNumber: companyData.orgNumber,
    }
  }

  const write = existingAgi
    ? supabase.from('agi_declarations').update(payload)
      .eq('id', existingAgi.id).eq('company_id', companyId).eq('updated_at', existingAgi.updated_at)
      .eq('status', existingAgi.status)
    : supabase.from('agi_declarations').insert({
        ...payload, company_id: companyId, user_id: userId, period_year: periodYear, period_month: periodMonth,
      })
  const { data: written, error: writeError } = await write.select('id').single()
  if (writeError || !written) {
    return { ok: false, code: 'DATABASE_ERROR', details: writeError }
  }
  const agiDeclarationId = written.id as string

  const { error: stampError } = await supabase
    .from('salary_runs')
    .update({ agi_generated_at: new Date().toISOString() })
    .eq('id', salaryRunId).eq('company_id', companyId).select('id').single()
  if (stampError) return { ok: false, code: 'DATABASE_ERROR', details: stampError }

  // 10. Emit agi.generated (best-effort — never block the success path).
  try {
    await eventBus.emit({
      type: 'agi.generated',
      payload: {
        agiId: agiDeclarationId,
        periodYear,
        periodMonth,
        userId,
        companyId,
      },
    })
  } catch (err) {
    opLog.warn('agi.generated emit failed', err as Error)
  }

  opLog.info('AGI declaration generated', {
    requestId,
    salaryRunId,
    agiDeclarationId,
    isCorrection,
    employeeCount: employeeData.length,
  })

  return {
    ok: true,
    xml,
    agiDeclarationId,
    periodYear,
    periodMonth,
    employeeCount: employeeData.length,
    isCorrection,
    totals,
    orgNumber: companyData.orgNumber,
  }
}
