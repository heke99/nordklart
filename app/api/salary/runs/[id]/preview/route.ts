import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { withRouteContext } from '@/lib/api/with-route-context'
import { NextResponse } from 'next/server'
import { ensureInitialized } from '@/lib/init'
import { buildPayrollInputs } from '@/lib/salary/salary-entries'
import { bookingRoster } from '@/lib/salary/roster'
import { toBookingEmployee } from '@/lib/salary/booking-employee'
import type { CreateJournalEntryLineInput } from '@/types'

ensureInitialized()

/**
 * Preview the journal entries that would be created when booking this salary run.
 * Shows exact BAS accounts and amounts — this is a key differentiator.
 */
export const GET = withRouteContext<{ params: Promise<{ id: string }> }>(
  'salary.runs.preview',
  async (_request, ctx, { params }) => {
    const { supabase, companyId } = ctx
    const { id } = await params



    const { data: run, error: runError } = await supabase
      .from('salary_runs')
      .select('*')
      .eq('id', id)
      .eq('company_id', companyId)
      .single()

    if (runError || !run) {
      return NextResponse.json({ error: 'Lönekörning hittades inte' }, { status: 404 })
    }

    if (run.status === 'draft' && (run.calculated_revision == null || run.input_revision !== run.calculated_revision)) {
      return NextResponse.json({error:'Beräkna om lönen före förhandsvisning.'},{status:409})
    }

    // Load employees with line items
    const employees = await bookingRoster(supabase, companyId!, id)
    if (!employees) return errorResponseFromCode('SALARY_ROSTER_INCOMPLETE', ctx.log, { requestId: ctx.requestId })
    if (employees.length === 0) {
      return NextResponse.json({ error: 'Inga beräknade resultat — kör beräkning först' }, { status: 400 })
    }

    let inputs: ReturnType<typeof buildPayrollInputs>
    try {
      inputs = buildPayrollInputs({ ...run, employees: employees.map(toBookingEmployee) }, 'preview')
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : 'Löneunderlaget är ogiltigt' }, {status:400})
    }
    const { desc, salaryInput, avgifterInput, vacationInput } = inputs

    // Build pension entry preview (löneväxling — per deductions-lonevaxling.md)
    // This would be populated from salary_line_items with type 'gross_deduction_pension'
    // For now, pension preview is shown when pension line items exist
    const pensionLineItems = employees.flatMap(e =>
      ((e.line_items || []) as Array<Record<string, unknown>>)
        .filter(li => li.item_type === 'gross_deduction_pension')
    )
    const pensionLines: CreateJournalEntryLineInput[] = []
    if (pensionLineItems.length > 0) {
      const totalPensionDeduction = Math.abs(pensionLineItems.reduce((s, li) => s + ((li.amount as number) || 0), 0))
      const pensionContribution = Math.round(totalPensionDeduction * 1.058 * 100) / 100
      const slp = Math.round(pensionContribution * 0.2426 * 100) / 100
      if (pensionContribution > 0) {
        pensionLines.push(
          { account_number: '7410', debit_amount: pensionContribution, credit_amount: 0, line_description: `${desc} — Pensionsförsäkringspremier` },
          { account_number: '2740', debit_amount: 0, credit_amount: pensionContribution, line_description: `${desc} — Pensionsförsäkringspremier` },
        )
        if (slp > 0) {
          pensionLines.push(
            { account_number: '7533', debit_amount: slp, credit_amount: 0, line_description: `${desc} — Särskild löneskatt 24,26%` },
            { account_number: '2514', debit_amount: 0, credit_amount: slp, line_description: `${desc} — Särskild löneskatt 24,26%` },
          )
        }
      }
    }

    return NextResponse.json({
      data: {
        salaryEntry: { description: salaryInput.description, lines: salaryInput.lines },
        avgifterEntry: avgifterInput ? { description: avgifterInput.description, lines: avgifterInput.lines } : null,
        vacationEntry: vacationInput ? { description: vacationInput.description, lines: vacationInput.lines } : null,
        pensionEntry: pensionLines.length > 0 ? {
          description: `${desc} — Pensionsavsättning`,
          lines: pensionLines,
        } : null,
      },
    })
  },
)
