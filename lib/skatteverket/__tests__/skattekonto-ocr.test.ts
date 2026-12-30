import { describe, it, expect } from 'vitest'
import { generateSkattekontoOcr, SKATTEKONTO_BANKGIRO } from '../skattekonto-ocr'
import { luhnValidate } from '@/lib/bankgiro/luhn'

describe('generateSkattekontoOcr', () => {
  // Reference values obtained with Skatteverket's public calculator,
  // version 1.0.6, running locally with synthetic examples.
  it.each([
    ['556012-3456', '1655601234560'],
    ['5560125790', '1655601257900'],
    ['165560125790', '1655601257900'],
    ['5561234567', '1655612345678'],
    ['19880225-1234', '1988022512342'],
  ])('matches the 13-digit tax account reference for %s', (identity, expected) => {
    const ocr = generateSkattekontoOcr(identity)
    expect(ocr).toBe(expected)
    expect(luhnValidate(ocr)).toBe(true)
  })

  it.each(['8802251234','5560123457','5560xx123456','175560123456'])('refuses ambiguous or invalid %s', input => {
    expect(() => generateSkattekontoOcr(input)).toThrow(/Ogiltigt/)
  })

  it('rejects malformed numbers', () => {
    expect(() => generateSkattekontoOcr('123')).toThrow(/Ogiltigt/)
    expect(() => generateSkattekontoOcr('')).toThrow(/Ogiltigt/)
    expect(() => generateSkattekontoOcr('abcdefghij')).toThrow(/Ogiltigt/)
  })

  it('exports correct Bankgiro for Skattekontot', () => {
    expect(SKATTEKONTO_BANKGIRO).toBe('5050-1055')
  })
})
