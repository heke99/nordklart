import { roundOre } from '@/lib/money'
import type { BalanceSheetReport } from '@/types'

export function balanceDifference(report: Pick<BalanceSheetReport, 'total_assets' | 'total_equity_liabilities'>) {
  return Math.abs(roundOre(report.total_assets - report.total_equity_liabilities))
}
