import { expect, it, vi } from 'vitest'
import { suggestedPayDate, salaryPaymentProblem } from '../payment-day'

it.each([
  ['2026-12-01', '2026-12-23'],
  ['2026-04-01', '2026-04-24'],
  ['2026-10-01', '2026-10-23'],
  ['2026-11-01', '2026-11-25'],
])('suggests a banking day in the payroll month for %s', (today, expected) => {
  expect(suggestedPayDate(today)).toBe(expected)
  expect(salaryPaymentProblem(expected, today)).toBeNull()
})

it('uses the Swedish month across New Year', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime(new Date('2025-12-31T23:00:00Z'))
    expect(suggestedPayDate()).toBe('2026-01-23')
    expect(salaryPaymentProblem('2026-02-31')).toMatch(/Ogiltig/)
  } finally {
    vi.useRealTimers()
  }
})
