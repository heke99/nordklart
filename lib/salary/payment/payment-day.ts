import { stockholmToday } from '@/lib/dates/stockholm'
import { getPreviousBankingDay, isBankingDay } from '@/lib/tax/swedish-holidays'

// Suggest a day only while creating the run. Never move an approved
// payment in a file, as changing the date may change the AGI period.
export function suggestedPayDate(today = stockholmToday()) {
  const [year, month] = today.split('-').map(Number)
  const day = getPreviousBankingDay(new Date(year, month - 1, 25, 12))
  return today.slice(0, 8) + String(day.getDate()).padStart(2, '0')
}

export function salaryPaymentProblem(date: string, today = stockholmToday()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
      || new Date(date).toISOString().slice(0, 10) !== date) {
    return 'Ogiltig utbetalningsdag. Kontrollera lönekörningen.'
  }
  if (date < today) return 'Utbetalningsdagen har passerat. Stäm av tidigare betalningar med banken innan du går vidare.'
  const [year, month, day] = date.split('-').map(Number)
  if (!isBankingDay(new Date(year, month - 1, day, 12))) {
    return 'Utbetalningsdagen är ingen svensk bankdag. Kontrollera utbetalningsdagen i lönekörningen.'
  }
  return null
}
