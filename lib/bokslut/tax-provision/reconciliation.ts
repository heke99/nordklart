import type { SupabaseClient } from '@supabase/supabase-js'
import { sumOre } from '@/lib/money'
import { buildProjectedLedger, type ProjectedLedger } from '@/lib/core/bookkeeping/projected-ledger'
import { getYearEndRuleset } from '@/lib/core/bookkeeping/year-end-staging'
import { listTaxDeclarationAdjustments } from '@/lib/tax-declaration/adjustments'
import { corporateTaxBasis, readTaxContext, type TaxContext } from '@/lib/reports/ink2/tax-basis'
import { currentTax } from '@/lib/reports/ink2/tax-review'
import { listExistingPeriodiseringsfonder, proposeAteforing } from '../reserves/periodiseringsfond-service'

export function projectedBasis(projected: ProjectedLedger, context: TaxContext) {
  const accounts = new Map(projected.rows.map(row => [
    row.account_number, projected.debitBalance(row.account_number),
  ]))
  return corporateTaxBasis(accounts, context)
}

export async function projectedTaxContext(
  db: SupabaseClient, companyId: string, periodId: string,
  period: {period_start: string; period_end: string}, schablonintaktRate: number,
) {
  const [funds, adjustments] = await Promise.all([
    listExistingPeriodiseringsfonder(db, companyId, period.period_end, periodId),
    listTaxDeclarationAdjustments(db, companyId, periodId, 'INK2'),
  ])
  const reversals = proposeAteforing(funds, {period, schablonintaktRate})
  const context = await readTaxContext(db, companyId, periodId, period.period_start, funds, reversals.schablonintaktAmount, adjustments)
  return { context, reversals }
}

/** Re-read the final selection, including non-disposition adjustments. This
 * proof is only produced server-side. Postgres compares it with the projected
 * ledger on preview and with posted lines again before committing the close. */
export async function reconcileCorporateTax(
  db: SupabaseClient, companyId: string, periodId: string,
) {
  const {data: period, error} = await db.from('fiscal_periods').select('period_start, period_end')
    .eq('company_id', companyId).eq('id', periodId).single()
  if (error || !period) throw new Error('Räkenskapsåret kunde inte läsas.')
  const [projected, rules] = await Promise.all([
    buildProjectedLedger(db, companyId, periodId),
    getYearEndRuleset(db, Number(period.period_end.slice(0,4))),
  ])
  const {context} = await projectedTaxContext(db, companyId, periodId, period, rules.schablonintakt_rate)
  const { taxable, alreadyReserved, review, bookedTax } = projectedBasis(projected, context)
  const problems = [...review.problems]
  const tax = currentTax(taxable, rules.corporate_tax_rate)
  if (tax !== bookedTax) problems.push(
    'Stäm av bolagsskatten i bokslutsdispositioner. Beräknad skatt är ' + tax +
    ' kr. Bokförd och vald skatt på 8910 är ' + bookedTax + ' kr.',
  )
  if (alreadyReserved > Math.floor(Math.max(0, taxable + alreadyReserved) * rules.periodiseringsfond_rate)) {
    problems.push('Avsättningen till periodiseringsfond överskrider årets utrymme.')
  }
  for (const fund of context.funds) {
    if (fund.must_return_this_year && projected.creditBalance(fund.account_number) > 0) {
      problems.push('Kontrollera obligatorisk återföring för ' + fund.account_number + '.')
    }
  }
  const transfer = projected.debitBalance('8999')
  if (transfer && (transfer !== projected.creditBalance('2099') || transfer !== projected.resultBeforeTax())) {
    problems.push('Stäm av årets resultat mot överföringen på 8999 och 2099.')
  }
  const ledgerResult = sumOre(projected.rows.filter(row => row.account_number >= '3000' && row.account_number < '8900')
    .map(row => projected.creditBalance(row.account_number)))
  return {
    problems,
    evidence: {
      taxable, ledgerResult, tax, alreadyReserved,
      adjustments: context.adjustments.map(a => ({id:a.id, code:a.field_code, amount:a.amount}))
        .sort((a,b) => a.id.localeCompare(b.id)),
      interest: context.interest,
    },
  }
}
