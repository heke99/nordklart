import { adjustDeadlineToNextBankingDay, getPreviousBankingDay } from './swedish-holidays'

// SFL 26 kap. 26, 30 §§ and 62 kap. 3 §. Payment may precede filing.
export function agiDays(dueMonthIndex: number, large: boolean) {
  const payment = dueMonthIndex === 0 || (!large && dueMonthIndex === 7) ? 17 : 12
  const filing = large ? (dueMonthIndex === 11 ? 27 : 26) : payment
  return { payment, filing }
}

function isoDay(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(n => String(n).padStart(2, '0')).join('-')
}

export function agiDates(year: number, month: number, large: boolean) {
  const { payment, filing } = agiDays(month % 12, large)
  const due = adjustDeadlineToNextBankingDay(new Date(year, month, payment))
  const prior = new Date(due)
  prior.setDate(prior.getDate() - 1)
  return {
    filingDeadline: isoDay(adjustDeadlineToNextBankingDay(new Date(year, month, filing))),
    paymentDeadline: isoDay(due),
    paymentDate: isoDay(getPreviousBankingDay(prior)),
  }
}
