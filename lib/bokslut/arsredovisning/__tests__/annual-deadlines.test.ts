import { expect, it } from 'vitest'
import { annualDateError, annualDeadlines, signatureCaption, validSignatureDay } from '../annual-deadlines'

it('Å6 distinguishes the actual meeting deadline, notice window, audit and ordinary fee dates', () => {
  expect(annualDeadlines('2025-12-31', '2026-06-30')).toMatchObject({
    latestMeeting: '2026-06-30',
    sixWeeks: { date: '2026-05-19' },
    fourWeeks: { date: '2026-06-02' },
    threeWeeks: { date: '2026-06-09' },
    twoWeeks: { date: '2026-06-16' },
    filing: '2026-07-30',
    feeThreshold: '2026-07-31',
  })
  expect(annualDeadlines('2025-12-31', '2026-07-10')).toMatchObject({
    latestMeeting: '2026-06-30',
    filing: '2026-08-10',
    feeThreshold: '2026-07-31',
  })
  expect(annualDeadlines('2025-12-31', '2026-02-29')).toBeNull()
  expect(annualDeadlines('2025-12-31', '2025-12-31')).toBeNull()
})
it('Å6 handles leap years, month ends, weekends, red days and holiday eves', () => {
  expect(annualDeadlines('2023-08-31', '2024-01-31')).toMatchObject({
    latestMeeting: '2024-02-29',
    filing: '2024-02-29',
    feeThreshold: '2024-04-02',
  })
  expect(annualDeadlines('2025-06-30', '2025-11-24')?.filing).toBe('2025-12-29')
  expect(annualDeadlines('2025-06-30', '2025-12-01')?.filing).toBe('2026-01-02')
  expect(annualDeadlines('2025-06-30', '2025-12-06')?.filing).toBe('2026-01-07')
  expect(annualDeadlines('2025-12-31', '2026-05-19')?.filing).toBe('2026-06-22')
  expect(annualDeadlines('2025-12-31', '2026-07-03')?.twoWeeks).toEqual({
    date: '2026-06-19',
    planBy: '2026-06-18',
  })
  expect(annualDeadlines('2023-12-31', '2024-05-31')?.latestMeeting).toBe('2024-07-01')
})
it('F140 checks real dates in Stockholm and never presents invalid evidence as signed', () => {
  const valid = (value: string) => validSignatureDay(value, '2025-12-31', '2026-04-29')
  expect(valid('2025-12-31')).toBeNull()
  expect(valid('2025-12-31T23:00:00Z')).toBe('2026-01-01')
  expect(valid('2026-02-29')).toBeNull()
  expect(valid('2026-02-29T11:00:00Z')).toBeNull()
  expect(valid('2026-03-01T24:00:00Z')).toBeNull()
  expect(valid('2026-03-01T23:59:00')).toBeNull()
  expect(valid('2026-04-29T21:59:59.999999+00:00')).toBe('2026-04-29')
  expect(valid('2026-04-29')).toBe('2026-04-29')
  expect(valid('2026-04-29T22:00:00Z')).toBeNull()
  expect(signatureCaption('2099-01-10', '2025-12-31')).not.toContain('2099')
})
it('Å6 allows late facts but rejects a reversal of signing, adoption or certification', () => {
  const error = (report: string, agm: string, cert: string, signed: string[]) =>
    annualDateError('2025-12-31', report, agm, true, cert, signed, '2026-10-10')
  expect(error('2026-04-29', '2026-08-05', '2026-08-06', ['2026-04-30', '2026-05-02'])).toBeNull()
  expect(error('2026-04-29', '2026-08-05', '2026-08-06', ['2026-04-28'])).toBeTruthy()
  expect(error('2026-04-29', '2026-08-05', '2026-08-06', ['2026-08-06'])).toBeTruthy()
  expect(error('2026-04-29', '2026-08-05', '2026-08-04', [])).toBeTruthy()
  expect(error('2026-04-29', '2026-08-05', '2026-10-11', [])).toBeTruthy()
})
