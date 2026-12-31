import { equalOre, roundOre } from '@/lib/money'
import { formatAnnualReportAmount, roundAnnualReportAmount } from './format'
import type { K2FormalReportModel } from '../formal-report/k2-model'

export type DispositionAmounts = {
  current_year_result: number
  free_equity: number
  proposed_dividend: number
  carried_forward: number
}

export function dispositionProblem(row: DispositionAmounts, model: K2FormalReportModel) {
  const { current_year_result: annual, free_equity: funds, proposed_dividend: dividend, carried_forward: carry } = row
  if (![annual, funds, dividend, carry].every(n => Number.isFinite(n) && n === roundOre(n)) ||
      dividend < 0 || (dividend > 0 && dividend > funds) || !equalOre(funds - dividend, carry)) {
    return 'Kontrollera resultatdispositionens belopp, utdelning och överföring till ny räkning.'
  }
  if (dividend > 0 && roundAnnualReportAmount(dividend) === 0) {
    return 'Föreslagen utdelning blir noll i hela kronor. Granska resultatdispositionen innan årsredovisningen färdigställs.'
  }
  const result = model.dispositionBasis?.result ?? model.br.AretsResultatEgetKapital?.current ?? 0
  const equity = model.dispositionBasis?.equity ?? model.totals.frittEgetKapital.current
  if (!equalOre(result, annual) || !equalOre(equity, funds)) {
    return 'Resultatdispositionens årsresultat eller fria egna kapital stämmer inte med balansräkningen.'
  }
  return null
}

/**
 * "Förslag till resultatdisposition" in the form used in Bolagsverket's and
 * the K2 examples: the funds at the stämma's disposal, then how the board
 * proposes they are disposed of. With a dividend, the board's motivated
 * statement (ABL 18 kap. 4 §) follows.
 */
export function formatProfitDispositionText(p: {
  currentYearResult: number
  overkursfond?: number
  availableFunds: number
  dividend: number
  carriedForward: number
  amountPerShare: number | null
  boardStatement: string | null
}, model?: K2FormalReportModel): string {
  // BFNAR 2016:10 3.9 and 5.8. Use the same displayed components as the
  // balance sheet and iXBRL, including any allocated rounding difference.
  // dispositionProblem checks the approved amounts separately to the öre.
  const format = formatAnnualReportAmount
  const premium = model ? model.br.Overkursfond?.current ?? 0 : roundAnnualReportAmount(p.overkursfond ?? 0)
  const result = model ? model.br.AretsResultatEgetKapital?.current ?? 0 : roundAnnualReportAmount(p.currentYearResult)
  const funds = model?.totals.frittEgetKapital.current ?? roundAnnualReportAmount(p.availableFunds)
  const retained = model ? model.br.BalanseratResultat?.current ?? 0 : funds - result - premium
  const dividend = Math.max(0, roundAnnualReportAmount(p.dividend))
  const carriedForward = funds - dividend
  const parts = [
    `Till årsstämmans förfogande står följande medel (kr): balanserat resultat ${format(retained)}, ` +
      (premium ? `fri överkursfond ${format(premium)}, ` : '') +
      `årets resultat ${format(result)}, totalt ${format(funds)}.`,
  ]
  if (dividend > 0) {
    // Never invent a different per-share rate by rounding it. The exact
    // rate is kept in the separate dividend proposal.
    const perShare = p.amountPerShare != null && Number.isInteger(p.amountPerShare) ? ` (${format(p.amountPerShare)} kr per aktie)` : ''
    parts.push(
      `Styrelsen föreslår att ${format(dividend)} kr${perShare} delas ut till aktieägarna och att ${format(carriedForward)} kr balanseras i ny räkning.`,
    )
    if (p.boardStatement && p.boardStatement.trim()) {
      parts.push(`Styrelsens yttrande över den föreslagna vinstutdelningen: ${p.boardStatement.trim()}`)
    }
  } else {
    parts.push(`Styrelsen föreslår att ${format(carriedForward)} kr balanseras i ny räkning.`)
  }
  return parts.join(' ')
}
