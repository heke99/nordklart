import { z } from 'zod'
import { roundOre, sumOre } from '@/lib/money'
import type { TrialBalanceRow } from '@/types'
import { cohortYearFromAccount } from '../reserves/periodiseringsfond-service'
import { assetImpairments } from './asset-impairments'
import { roundAnnualReportAmount, stripAnnualReportControlCharacters } from './format'
import type { ArsredovisningData } from './types'
import { disclosureText } from './disclosure-checks'

const amount = z.number().min(0).max(1_000_000_000_000).refine(n => roundOre(n) === n).nullish()
const evidence = z.string().max(2000).transform(stripAnnualReportControlCharacters).nullish()

// Working papers. Only the resulting disclosures, never the internal
// explanations, are placed in either public document.
export const AnnualReviewSchema = z.object({
  registered_capital_sek: amount,
  k2_control_balance: z.enum(['not_required', 'required', 'prepared']).nullish(),
  capital_assessment: evidence,
  capital_adjustment: amount,
  staff_zero_basis: evidence,
  debt_due_within_five_years: amount,
  purchase_use: z.record(z.string().regex(/^4[0-8]\d{2}$/), z.enum(['resale', 'production', 'external'])).optional(),
}).strict()
export type AnnualReview = z.infer<typeof AnnualReviewSchema>

const nonempty = (text?: string | null) => disclosureText(text?.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, ''))
const net = (row: TrialBalanceRow) => roundOre(row.closing_debit - row.closing_credit)
const opening = (row: TrialBalanceRow) => roundOre(row.opening_debit - row.opening_credit)
const absoluteSum = (rows: TrialBalanceRow[], pattern: RegExp) =>
  sumOre(rows.filter(row => pattern.test(row.account_number)).map(row => Math.abs(net(row))))

// Keep exact amounts from the pre-closing income statement and the closed
// balance sheet. Presentation reclassifications cannot conceal a K2 prohibition.
export function annualReviewBasis(
  full: TrialBalanceRow[], preClosing: TrialBalanceRow[], employed: boolean,
  debtReclassified = 0, pendingResult = 0,
) {
  const credit = (pattern: RegExp) => sumOre(full.filter(row => pattern.test(row.account_number)).map(row => -net(row)))
  const funds = full.filter(row => /^21[1-3]/.test(row.account_number) && (opening(row) || net(row)))
    .map(row => ({ account: row.account_number, name: row.account_name, opening: -opening(row), closing: -net(row) }))
  const fundChange = sumOre(funds.map(row => row.closing - row.opening))
  const fundExpense = sumOre(preClosing.filter(row => /^881/.test(row.account_number)).map(net))
  const purchases = preClosing.filter(row => /^4[0-8]\d{2}$/.test(row.account_number) && net(row) !== 0)
    .map(row => {
      const account = row.account_number
      const name = row.account_name
      // An older/custom chart may use 4010 for raw materials. Never infer
      // the use of an ambiguous purchase from that number alone.
      const clear = /^4[02]/.test(account)
        ? /handelsvar|varor.*vidareförsälj|vmb/i.test(name)
        : /råvar|material|förnödenhet|produktion|legoarbete|underentreprenad/i.test(name)
      return { account, name, amount: net(row), needs_confirmation: !clear }
    })
  return {
    impairments: assetImpairments(full, preClosing),
    booked_capital: credit(/^2081$/),
    unclassified_capital: credit(/^2080$/),
    equity: sumOre([credit(/^20[89]/), pendingResult]),
    long_term_debt: sumOre([credit(/^23/), debtReclassified]),
    deferred_tax: absoluteSum(full, /^(137|224)/) > 0 || absoluteSum(preClosing, /^894/) > 0,
    wages_without_staff: !employed && absoluteSum(preClosing, /^(70|72(?!4))/) > 0,
    funds,
    fund_change: fundChange,
    fund_expense: fundExpense,
    purchases,
  }
}

export type AnnualReviewBasis = ReturnType<typeof annualReviewBasis>

export function possibleCapitalShortfall(basis: AnnualReviewBasis, review?: AnnualReview | null) {
  const capital = review?.registered_capital_sek ?? basis.booked_capital
  return capital > 0 && roundOre(basis.equity * 2) < capital
}

export function ledgerReviewProblems(data: ArsredovisningData) {
  const issues: { code: string; message: string }[] = []
  const add = (code: string, message: string) => issues.push({ code, message })
  const basis = data.review_basis
  const review = data.annual_review
  const model = data.formal_report
  const after = data.disclosures?.long_term_debt_over_five_years
  const within = review?.debt_due_within_five_years
  const debt = basis?.long_term_debt ?? model?.totals.langfristigaSkulder.current
  if (debt != null && after != null) {
    if (!Number.isFinite(after) || after < 0 || after > debt ||
        (model && roundAnnualReportAmount(after) > model.totals.langfristigaSkulder.current)) {
      add('ANNUAL_DEBT_LIMIT', 'Beloppet som förfaller efter fem år får inte överstiga långfristiga skulder enligt balansräkningen. Stäm av noten mot förfalloplanen.')
    } else if (basis && (debt > 0 || within != null) && (within == null || sumOre([after, within]) !== debt)) {
      add('ANNUAL_DEBT_SCHEDULE', 'Stäm av förfalloplanen. Summan av långfristiga skulder som förfaller inom och efter fem år ska motsvara balansräkningen.')
    }
  }
  // Archived reports predate the separate source amounts. They remain
  // downloadable as archived files and are never silently reclassified.
  if (!basis) return issues
  const registered = review?.registered_capital_sek
  if (data.framework_assessment?.entity === 'private_ab' &&
      (registered == null || registered < 25000 || registered !== basis.booked_capital ||
       basis.unclassified_capital !== 0 ||
       (model && Math.abs(roundOre(registered - model.br.Aktiekapital.current)) >= 1))) {
    add('ANNUAL_REGISTERED_CAPITAL', 'Stäm av konto 2081 mot registreringsbeviset. Aktiekapitalet i ett privat aktiebolag som redovisar i kronor ska vara minst 25 000 kr och motsvara balansräkningens aktiekapital.')
  }
  if (possibleCapitalShortfall(basis, review)) {
    const decision = data.accounting_framework === 'k3' ? data.k3_review?.control_balance : review?.k2_control_balance
    const adjusted = sumOre([basis.equity, review?.capital_adjustment ?? 0])
    if (!decision || !nonempty(review?.capital_assessment) ||
        (decision === 'not_required' && roundOre(adjusted * 2) < (registered ?? basis.booked_capital))) {
      add('ANNUAL_CAPITAL_REVIEW', 'Möjlig kapitalbrist. Styrelsen behöver genast bedöma om kontrollbalansräkning krävs. Dokumentera bedömningen och eventuella tillåtna värdejusteringar enligt 25 kap. 13–14 §§ aktiebolagslagen.')
    }
  }
  if (basis.deferred_tax && data.accounting_framework === 'k2') {
    add('K2_DEFERRED_TAX', 'K2 tillåter inte uppskjuten skatt. Kontrollera 1370, 2240 och 8940 med underkonton. Rätta bokföringen eller ompröva regelverket innan du låser rapporten.')
  }
  if (basis.wages_without_staff && !nonempty(review?.staff_zero_basis)) {
    add('ANNUAL_STAFF_REVIEW', 'Löner är bokförda men personalregistret saknar anställningar under året. Komplettera registret eller dokumentera varför medelantalet är noll.')
  }
  if (basis.impairments.mismatch) {
    add('K2_ASSET_IMPAIRMENT', 'Stäm av årets nedskrivningar och återföringar mot rätt tillgångsslag och anläggningsregister, även när utgående värde är noll.')
  }
  const year = Number(data.fiscal_period.period_end.slice(0, 4))
  const uncertainFunds = basis.funds.filter(fund => {
    const cohort = cohortYearFromAccount(fund.account, year)
    // 212X and 213X are separate funds of the same cohort. An aggregate
    // account or an increase of a different vintage requires correction.
    return cohort == null || fund.opening < 0 || fund.closing < 0 ||
      (fund.closing > fund.opening && cohort !== year) ||
      (fund.opening > 0 && cohort === year)
  })
  if (basis.fund_change !== basis.fund_expense || uncertainFunds.length) {
    const accounts = uncertainFunds.map(f => f.account).join(', ')
    add('ANNUAL_FUND_CHANGE', (accounts ? 'Kontrollera årgång och fondslag på konto ' + accounts + '. '
      : 'Förändringen av periodiseringsfonder motsvarar inte bokförd avsättning eller återföring. ') +
      'Stäm av ingående och utgående fond per årgång mot 8810–8819.')
  }
  const uncertain = basis.purchases.filter(p => p.needs_confirmation && !review?.purchase_use?.[p.account])
  if (uncertain.length) {
    add('ANNUAL_PURCHASE_USE', 'Bekräfta användningen av inköpen på konto ' + uncertain.map(p => p.account).join(', ') + '.')
  }
  return issues
}
