import { expect, it } from 'vitest'
import { fiscalPeriodStatus } from '../fiscal-period-status'

it.each([
  [false, false, null, 'open'],
  [true, false, null, 'closed'],
  [false, true, null, 'locked'],
  [true, true, '2026-03-01T10:00:00Z', 'locked'],
  [false, false, '2026-03-01T10:00:00Z', 'locked'],
] as const)('F05 reads is_closed=%s ledger_locked=%s locked_at=%s', (is_closed, ledger_locked, locked_at, expected) => {
  expect(fiscalPeriodStatus({ is_closed, ledger_locked, locked_at })).toBe(expected)
})
