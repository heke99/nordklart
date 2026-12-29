import { it, expect } from 'vitest'
import { k1Allowed, k1Figures } from '../k1'
import type { NEDeclaration } from '../types'

const d = {
  fiscalYear: { isClosed: true, start: '2026-01-01' },
  companyInfo: { companyName: 'Firma', orgNumber: 'test' },
  warnings: [],
  balance: {
    B1: 0,
    B2: 0,
    B3: 0,
    B4: 0,
    B5: 0,
    B6: 0,
    B7: 0,
    B8: 0,
    B9: 100.35,
    B10: 80.35,
    B11: 10,
    B12: 0,
    B13: 10,
    B14: 0,
    B15: 0,
    B16: 0,
  },
  rutor: { R1: 96.35, R2: 0, R3: 0, R4: 0, R5: 6, R6: 0, R7: 0, R8: 0, R9: 0, R10: 0, R11: 90.35 },
} as unknown as NEDeclaration
it('requires a decision on normal turnover and annual report obligations', () => {
  expect(k1Allowed('3000000', true)).toBe(true)
  expect(k1Allowed('3000000,01', true)).toBe(false)
  expect(k1Allowed('3000001', true)).toBe(false)
  expect(k1Allowed('10', false)).toBe(false)
  expect(k1Allowed('', true)).toBe(false)
})
it('includes reserves in equity and checks öre independently of the tax form', () => {
  expect(k1Figures(d, 90.35)).toMatchObject({ balance: { B10: 90.35 }, assets: 100.35, funds: 100.35 })
  expect(d.balance.B10).toBe(80.35)
  expect(() => k1Figures(d, 90.34)).toThrow('Resultatet')
  expect(() => k1Figures({ ...d, balance: { ...d.balance, B12: 1 } }, 90.35)).toThrow('Avsättningar')
  expect(() => k1Figures({ ...d, balance: { ...d.balance, B9: 100 } }, 90.35)).toThrow('Balans')
  expect(() => k1Figures({ ...d, fiscalYear: { ...d.fiscalYear, start: '2025-12-01' } }, 90.35)).toThrow(
    '2026',
  )
})
