import type { SupabaseClient } from '@supabase/supabase-js'
import { roundOre, sumOre } from '@/lib/money'
import type { TaxDeclarationAdjustment } from '@/lib/tax-declaration/adjustments'
import type { ExistingFond } from '@/lib/bokslut/reserves/periodiseringsfond-service'
import { INK2S_ADDITION_CODES, INK2S_DEDUCTION_CODES, INK2S_ADJUSTABLE_CODES } from './types'
import { INK2R_ACCOUNT_MAPPINGS, incomeMapping, type PurchaseUse } from './account-mappings'
import {
  interestAssessment, interestReviewSchema, INTEREST_REVIEW_KEY, lossProblem,
  type InterestReview, type TaxReview,
} from './tax-review'

export const NON_DEDUCTIBLE_COST_ACCOUNTS = [
  '5982', '6072', '6342', '6392', '6982', '6992', '7622', '7623', '7632', '8423',
] as const

export function sumNonDeductibleCosts(accounts: Map<string, number>): number {
  return Math.max(0, Math.trunc(sumOre(NON_DEDUCTIBLE_COST_ACCOUNTS.map(a => accounts.get(a) ?? 0))))
}

export type TaxContext = {
  adjustments: TaxDeclarationAdjustment[]
  funds: ExistingFond[]
  schablon: number
  interest: InterestReview | null
  periodStart: string
  purchases?: PurchaseUse
  fundStarts: Record<string, string>
}

export async function readTaxContext(
  db: SupabaseClient, companyId: string, periodId: string, periodStart: string,
  funds: ExistingFond[], schablon: number, adjustments: TaxDeclarationAdjustment[],
): Promise<TaxContext> {
  const {data, error} = await db.from('tax_declaration_questionnaire_answers')
    .select('answer, requires_review, reviewed_at')
    .eq('company_id', companyId).eq('fiscal_period_id', periodId)
    .eq('declaration_type', 'INK2').eq('question_key', INTEREST_REVIEW_KEY).maybeSingle()
  if (error) throw new Error('Räntebedömningen kunde inte läsas.')
  const decision = interestReviewSchema.safeParse(data?.answer)
  const interest = decision.success && (!data?.requires_review || data.reviewed_at) ? decision.data : null
  const fundStarts: Record<string, string> = {}
  // The BAS suffix identifies a closing year. An extended or non-calendar
  // fiscal year can put its start on the other side of a transition.
  for (const fund of funds) {
    if (!fund.cohort_year || fund.cohort_year > 2022 || fund.opening_balance <= 0) continue
    const year = fund.cohort_year
    const { data: history, error: historyError } = await db.from('fiscal_periods')
      .select('period_start, period_end').eq('company_id', companyId)
      .gte('period_end', year + '-01-01').lte('period_end', year + '-12-31')
      .order('period_end').limit(2)
    if (historyError) throw new Error('Fondens avsättningsår kunde inte läsas.')
    const periods = history ?? []
    if (periods.length === 1) fundStarts[fund.account_number] = periods[0].period_start
  }
  const {data: narrative, error: narrativeError} = await db.from('arsredovisning_narratives')
    .select('annual_review->purchase_use').eq('company_id', companyId).eq('fiscal_period_id', periodId)
    .maybeSingle()
  if (narrativeError) throw new Error('Inköpsklassificeringen i årsredovisningen kunde inte läsas.')
  const purchases: PurchaseUse = {}
  for (const [account, use] of Object.entries(narrative?.purchase_use ?? {})) {
    if (/^4[0-8]\d{2}$/.test(account) && (use === 'external' || use === 'resale' || use === 'production')) {
      purchases[account] = use
    }
  }
  return { adjustments, funds, interest, schablon, periodStart, fundStarts, purchases }
}

// SFS 2018:1206, övergångsbestämmelser punkt 5.
export function fundIncreaseRate(allocationStart: string, reversalStart: string) {
  if (allocationStart < '2019-01-01') return reversalStart >= '2021-01-01' ? 6 : reversalStart >= '2019-01-01' ? 3 : 0
  return allocationStart < '2021-01-01' && reversalStart >= '2021-01-01' ? 4 : 0
}

/** INK2R is rounded per field. Reuse its grouping before applying the
 * ten-krona floor, also when the projected ledger contains öre. */
export function incomeFieldNets(accounts: Map<string, number>, periodStart: string, purchases?: PurchaseUse) {
  const groups = new Map<(typeof INK2R_ACCOUNT_MAPPINGS)[number], number>()
  for (const [account, balance] of accounts) {
    if (account < '3000' || account >= '8990') continue
    const mapping = incomeMapping(account, periodStart, purchases)
    if (mapping) groups.set(mapping, (groups.get(mapping) ?? 0) + roundOre(balance))
  }
  const fields: Record<string, number> = {}
  for (const [m, net] of groups) {
    const code = m.negativeSruCode && net > 0 ? m.negativeSruCode : m.sruCode
    fields[code] = (fields[code] ?? 0) + net
  }
  for (const code of Object.keys(fields)) fields[code] = Math.trunc(roundOre(fields[code]))
  return fields
}

/** Use the same reviewed INK2S fields for the reserve, provision and export.
 * Each approved field is the TOTAL, including its automatic components. */
export function corporateTaxBasis(accounts: Map<string, number>, context: TaxContext) {
  const { funds, adjustments, interest, fundStarts, periodStart } = context
  const income = incomeFieldNets(accounts, periodStart, context.purchases)
  const bookedTax = roundOre(accounts.get('8910') ?? 0)
  const resultBeforeTax = -Object.entries(income).reduce((s,[key,x]) => key === '7528' ? s : s + x, 0)
  const alreadyReserved = income['7525'] ?? 0
  const problems: string[] = []
  const warnings: string[] = []
  const accepted = adjustments.filter(row => !row.requires_review || row.approved_at)
  const manual = [...new Set(accepted.map(row => row.field_code))]
  const fixed: Record<string, number> = {}
  const fields: Record<string,number> = {}
  for (const code of INK2S_ADJUSTABLE_CODES) {
    const rows = accepted.filter(row => row.field_code === code && code !== '7651')
    fields[code] = Math.trunc(sumOre(rows.map(row => row.amount)))
    fixed[code] = Math.trunc(sumOre(rows.filter(row => row.source !== 'user_input').map(row => row.amount)))
  }
  if (accepted.length !== adjustments.length) problems.push('Granska väntande justeringar för INK2 före bokslutet.')
  const lossCodes = ['7763','7671','7672']
  const invalidLoss = adjustments.some(row => lossCodes.includes(row.field_code) &&
    (row.amount < 0 || !Number.isSafeInteger(row.amount)))
  const lossError = invalidLoss ? lossProblem(-1,0,0) : lossProblem(fields['7763'], fields['7671'], fields['7672'])
  const enteredLoss = Object.fromEntries(lossCodes.map(code => [code, fields[code]]))
  if (lossError) {
    problems.push(lossError)
    for (const code of lossCodes) fields[code] = 0
  }

  const taxAccountInterest = Math.max(0, Math.trunc(roundOre(-(accounts.get('8314') ?? 0))))
  const impairment = income['7521'] ?? 0
  if (taxAccountInterest && !manual.includes('7754')) {
    problems.push('Bekräfta om räntan på 8314 är skattefri och ange den skattefria delen i 4.5c. Ange noll för skattepliktig ränta.')
  }
  if (impairment && !manual.includes('7652')) {
    problems.push('Bedöm avdragsrätten för 7521 och ange ej avdragsgill nedskrivning i 4.3b. Ange noll för fullt avdrag.')
  }
  if (fields['7652'] < 0 || fields['7652'] > Math.max(0, impairment)) {
    problems.push('Kontrollera att återläggningen i 4.3b ryms i nedskrivningen på 7521.')
  }

  const interestIncome = -(income['7417'] ?? 0)
  const interestExpense = income['7522'] ?? 0
  const nonDeductible = sumNonDeductibleCosts(accounts)
  let addBack = 0
  let previousDeduction = 0
  if (interest || interestExpense > 0) {
    if (!interest || interest.bookedIncome !== interestIncome || interest.bookedExpense !== interestExpense) {
      problems.push('Stäm av skattemässigt räntenetto, intressegemenskap och behov av N9.')
    } else {
      const assessment = interestAssessment(interest)
      addBack = assessment.addBack
      previousDeduction = interest.previousDeduction
      if (assessment.exceedsAllowance) problems.push('Avdrag för tidigare räntenetton ryms inte i avdragsutrymmet.')
      if (assessment.needsAppendix) {
        if (!interest.appendixReviewed) problems.push('Stäm av beräkningen mot bilaga N9 före bokslutet.')
        warnings.push('Bilaga N9 behöver hanteras separat. Den ingår inte i SRU-filerna.')
      }
    }
  }
  if (!manual.includes('7653')) fields['7653'] = nonDeductible + addBack
  if (fields['7653'] < nonDeductible + addBack) problems.push('4.3c behöver täcka ej avdragsgilla kostnader och återläggningen från N9.')
  if (!manual.includes('7764')) fields['7764'] = previousDeduction
  if (fields['7764'] < previousDeduction) problems.push('Kontrollera tidigare räntenetton i 4.4b mot N9.')
  if (!manual.includes('7654')) fields['7654'] = context.schablon

  let knownCohorts = true
  let weighted = 0
  let reversed = 0
  for (const fund of funds) {
    const returned = Math.min(fund.opening_balance, Math.max(0, roundOre(fund.opening_balance + (accounts.get(fund.account_number) ?? 0))))
    if (returned <= 0) continue
    reversed += returned
    const start = fundStarts[fund.account_number]
    if (!fund.cohort_year || (!start && fund.cohort_year <= 2022)) knownCohorts = false
    if (!fund.cohort_year || (!start && fund.cohort_year <= 2022 && !periodStart.endsWith('-01-01'))) {
      if (!manual.includes('7673')) problems.push('Avsättningsårets start saknas. Kontrollera uppräkningen i 4.6d.')
      continue
    }
    if (!start && fund.cohort_year <= 2022) warnings.push('Kontrollera att fonden på ' + fund.account_number + ' bildades under kalenderår. Bekräfta 4.6d vid avvikande år.')
    weighted += returned * fundIncreaseRate(start ?? fund.cohort_year + '-01-01', periodStart)
  }
  const transition = Math.trunc(roundOre(weighted) / 100)
  if (!manual.includes('7673')) fields['7673'] = transition
  if (knownCohorts && reversed > 0 && Math.trunc(roundOre(reversed)) === -(income['7420'] ?? 0) &&
      fields['7673'] !== transition) {
    problems.push('Kontrollera 4.6d mot avsättningsåren för de återförda fonderna.')
  }
  if (Math.trunc(roundOre(reversed)) !== -(income['7420'] ?? 0) && !manual.includes('7673')) {
    problems.push('Stäm av återföringen i 7420 mot fondens avsättningsår och 4.6d.')
  }
  const deductions = INK2S_DEDUCTION_CODES.reduce((s, code) => s + fields[code], 0)
  const additions = INK2S_ADDITION_CODES.reduce((s, code) => s + fields[code], 0)
  const review: TaxReview = {
    fields, enteredLoss, fixed, manual, taxAccountInterest, impairment, interestIncome, interestExpense,
    interest, nonDeductible, problems, warnings, transition,
  }
  const manualAdjustments = {
    nonDeductibleExpenses: fields['7653'] + fields['7652'],
    nonTaxableIncome: fields['7754'],
    schablonintaktPeriodiseringsfond: fields['7654'],
    other: additions - deductions - fields['7653'] - fields['7652'] + fields['7754'] - fields['7654'],
  }
  return {
    resultBeforeTax, alreadyReserved, bookedTax, review, manualAdjustments, lossError,
    taxable: resultBeforeTax + additions - deductions,
  }
}
