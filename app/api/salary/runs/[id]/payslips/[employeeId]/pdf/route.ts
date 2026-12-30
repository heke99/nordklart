import { payslipDisposition } from '@/lib/salary/payslip-download'
import { roundOre } from '@/lib/money'
import { effectivePay, effectiveYearTotals, isNetDeduction, isTaxFreeAllowance } from '@/lib/salary/effective-pay'
import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { renderToBuffer } from '@react-pdf/renderer'
import { PayslipPDF } from '@/lib/salary/pdf/payslip-template'
import type { PayslipData, PayslipLineItem } from '@/lib/salary/pdf/payslip-template'
import { readEmployeeIdentity } from '@/lib/salary/employee-identity'
import { maskPersonnummer } from '@/lib/salary/personnummer'

ensureInitialized()

/**
 * Generate pay slip PDF for a specific employee in a salary run.
 *
 * Per BFL: Pay slips are räkenskapsinformation/underlag linked to
 * posted journal entries. Subject to 7-year retention per BFL 7 kap.
 */
export const GET = withRouteContext<{ params: Promise<{ id: string; employeeId: string }> }>(
  'salary.runs.payslips.pdf',
  async (_request, ctx, { params }) => {
    const { supabase, companyId } = ctx
    const { id, employeeId } = await params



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

    if (run.status === 'draft' && (run.calculated_revision == null || run.input_revision !== run.calculated_revision)) {
      return NextResponse.json({error:'Beräkna om lönen före nedladdning.'},{status:409})
    }

    // Load salary run employee
    const { data: sre } = await supabase
      .from('salary_run_employees')
      .select('*, employee:employees(first_name, last_name, personnummer, personnummer_last4, employment_type, tax_table_number, tax_column, clearing_number, bank_account_number), line_items:salary_line_items(*)')
      .eq('company_id', companyId)
      .eq('salary_run_id', id)
      .eq('employee_id', employeeId)
      .single()

    if (!sre) {
      return NextResponse.json({ error: 'Anställd hittades inte i lönekörningen' }, { status: 404 })
    }

    // Load company
    const { data: company } = await supabase
      .from('companies')
      .select('name, org_number')
      .eq('id', companyId)
      .single()

    if (!company) {
      return NextResponse.json({ error: 'Företag hittades inte' }, { status: 404 })
    }

    const emp = sre.employee as {
      first_name: string; last_name: string; personnummer: string; personnummer_last4: string;
      employment_type: string; tax_table_number: number | null; tax_column: number;
      clearing_number: string | null; bank_account_number: string | null;
    }

    const EMPLOYMENT_LABELS: Record<string, string> = {
      employee: 'Anställd',
      company_owner: 'Företagsledare',
      board_member: 'Styrelseledamot',
    }

    // Build line items for PDF
    const rows = (sre.line_items || []) as Array<Record<string, unknown>>
    const allowances = roundOre(rows.reduce((sum, li) =>
      isTaxFreeAllowance(li.item_type) && Number(li.amount) > 0 ? sum + Number(li.amount) : sum, 0))
    const lineItems: PayslipLineItem[] = rows
      .sort((a, b) => ((a.sort_order as number) || 0) - ((b.sort_order as number) || 0))
      .map(li => ({
        description: li.description as string,
        quantity: li.quantity as number | undefined,
        unitPrice: li.unit_price != null ? Number(li.unit_price) :
          li.item_type === 'hourly_salary' && Number(li.quantity) > 0 ? roundOre(Number(li.amount) / Number(li.quantity)) : undefined,
        amount: isNetDeduction(li) ? -Math.abs(Number(li.amount)) : Number(li.amount),
      }))

    // Build tax reference string
    let taxReference = 'Schablon 30%'
    if (sre.tax_withheld_override != null) {
      taxReference = 'manuell justering'
    } else if (sre.tax_table_number) {
      taxReference = `Tabell ${sre.tax_table_number}, kol ${sre.tax_column}`
    }

    // Build breakdown steps from calculation_breakdown, then append rows for
    // any manual overrides so the breakdown matches the displayed totals.
    // The engine-computed rows stay for transparency ("this is what was
    // computed"), and override rows below them show the manual adjustment and
    // its reason ("this is what was actually applied").
    const breakdown = sre.calculation_breakdown as { steps?: Array<{ label: string; formula: string; output: number }> } | null
    const baseSteps = breakdown?.steps ?? []
    const overrideSteps: Array<{ label: string; formula: string; output: number }> = []
    const reason = (sre.override_reason as string | null) || 'manuell justering'
    if (sre.tax_withheld_override !== null && sre.tax_withheld_override !== undefined) {
      overrideSteps.push({
        label: 'Manuell justering: Skatteavdrag',
        formula: reason,
        output: Number(sre.tax_withheld_override),
      })
    }
    if (sre.avgifter_basis_override !== null && sre.avgifter_basis_override !== undefined) {
      overrideSteps.push({
        label: 'Manuell justering: Avgiftsunderlag',
        formula: reason,
        output: Number(sre.avgifter_basis_override),
      })
    }
    if (sre.avgifter_amount_override !== null && sre.avgifter_amount_override !== undefined) {
      overrideSteps.push({
        label: 'Manuell justering: Arbetsgivaravgifter',
        formula: reason,
        output: Number(sre.avgifter_amount_override),
      })
    }
    // Build bank account display (masked)
    let bankAccount: string | undefined
    if (emp.clearing_number && emp.bank_account_number) {
      const lastDigits = emp.bank_account_number.slice(-4)
      bankAccount = `${emp.clearing_number}-****${lastDigits}`
    }

    // Honor advanced-mode per-employee overrides (tax/avgifter) on the payslip
    // so the employee sees the same effective values that are booked and AGI-
    // reported.
    const { tax: effectiveTax, net: effectiveNet, valid } = effectivePay(sre)
    if (!valid) return NextResponse.json({error:'Kontrollera skatteavdrag och nettolön före nedladdning.'},{status:409})
    const effectiveAvgifter = sre.avgifter_amount_override ?? sre.avgifter_amount

    const employerCost = roundOre(sre.gross_salary + allowances + effectiveAvgifter + sre.vacation_accrual + sre.vacation_accrual_avgifter)
    if (sre.tax_withheld_override != null) {
      overrideSteps.push({label:'Justerad nettolön', formula:'Efter ändrat skatteavdrag', output:effectiveNet})
    }
    if (sre.avgifter_amount_override != null) {
      overrideSteps.push({label:'Justerad arbetsgivarkostnad', formula:'Efter ändrade avgifter', output:employerCost})
    }
    const breakdownSteps = baseSteps.length > 0 || overrideSteps.length > 0
      ? [...baseSteps, ...overrideSteps]
      : undefined

    const data: PayslipData = {
      companyName: company.name,
      companyOrgNumber: company.org_number || '',
      employeeName: `${emp.first_name} ${emp.last_name}`,
      personnummerMasked: maskPersonnummer(readEmployeeIdentity(emp.personnummer)),
      employmentType: EMPLOYMENT_LABELS[emp.employment_type] || emp.employment_type,
      periodYear: run.period_year,
      periodMonth: run.period_month,
      paymentDate: run.payment_date,
      lineItems,
      grossSalary: sre.gross_salary,
      taxWithheld: effectiveTax,
      netSalary: effectiveNet,
      taxReference,
      netDeductions: sre.net_deductions,
      taxFreeAllowances: allowances,
      avgifterAdjusted: sre.avgifter_amount_override != null,
      avgifterRate: sre.avgifter_rate,
      avgifterAmount: effectiveAvgifter,
      vacationAccrual: sre.vacation_accrual,
      vacationAccrualAvgifter: sre.vacation_accrual_avgifter,
      totalEmployerCost: employerCost,
      ytdGross: sre.ytd_gross,
      ...effectiveYearTotals(sre),
      bankAccount,
      breakdownSteps,
    }

    const periodLabel = `${run.period_year}-${String(run.period_month).padStart(2, '0')}`


    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const buffer = await renderToBuffer(PayslipPDF({ data }) as any)

    return new Response(buffer as unknown as BodyInit, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': payslipDisposition(periodLabel, { id: sre.id, employee_id: employeeId, employee: emp }),
        'Cache-Control': 'private, no-store',
      },
    })
  },
)
