import { expect, it, vi } from 'vitest'
import { computeFiscalPeriod } from '../compute-fiscal-period'
import { validateFirstPeriod } from '@/components/bookkeeping/FiscalPeriodDateFields'

it.each([
  ['2026-06-30T21:59:59Z', '2025-07-01', '2026-06-30'],
  ['2026-06-30T22:00:00Z', '2026-07-01', '2027-06-30'],
])('opens the current Swedish fiscal year at %s', (date, startStr, endStr) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime(new Date(date))
    expect(computeFiscalPeriod({ fiscal_year_start_month: 7 })).toMatchObject({ error: null, startStr, endStr })
  } finally { vi.useRealTimers() }
})

it('allows a short first year without accepting an incomplete period or a non-calendar sole trader year', () => {
  const settings = { is_first_fiscal_year: true, first_year_start:'2026-10-10', entity_type:'enskild_firma' } as const
  expect(computeFiscalPeriod(settings).error).toBeTruthy()
  expect(computeFiscalPeriod({ ...settings, first_year_end:'2026-11-30' }).error).toBeTruthy()
  expect(computeFiscalPeriod({ ...settings, first_year_end:'2026-12-31' }).error).toBeNull()
  expect(validateFirstPeriod('2026-10-10', '2026-12-31', 'enskild_firma').error).toBeNull()
  expect(validateFirstPeriod('2026-10-10', '2026-11-30', 'aktiebolag').error).toBeNull()
})
