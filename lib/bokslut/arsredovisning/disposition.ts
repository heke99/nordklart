import { equalOre, roundOre } from '@/lib/money'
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
  const result = model.dispositionBasis?.result ?? model.br.AretsResultatEgetKapital?.current ?? 0
  const equity = model.dispositionBasis?.equity ?? model.totals.frittEgetKapital.current
  if (!equalOre(result, annual) || !equalOre(equity, funds)) {
    return 'Resultatdispositionens årsresultat eller fria egna kapital stämmer inte med balansräkningen.'
  }
  return null
}
