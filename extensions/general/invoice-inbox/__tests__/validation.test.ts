import { describe, expect, it } from 'vitest'
import { inboxCurrency, inboxDate } from '../lib/validation'
import { emptyResult, ExtractionSchema } from '../lib/extract-invoice-fields'

describe('invoice field validation', () => {
  it.each(['2026-02-29', '2026-02-30', '2024-13-01'])('rejects %s in edits and re-extraction', date => {
    expect(inboxDate.safeParse(date).success).toBe(false)
    const source = emptyResult()
    source.invoice.dueDate = date
    expect(ExtractionSchema.safeParse(source).success).toBe(false)
  })

  it.each(['SE', 'ZZZ', 'sek'])('rejects %s in edits and re-extraction', code => {
    expect(inboxCurrency.safeParse(code).success).toBe(false)
    const source = emptyResult()
    source.invoice.currency = code
    expect(ExtractionSchema.safeParse(source).success).toBe(false)
  })

  it('accepts a leap day and valid ISO currency', () => {
    const source = emptyResult()
    source.invoice.invoiceDate = '2024-02-29'
    source.invoice.currency = 'EUR'
    expect(ExtractionSchema.safeParse(source).success).toBe(true)
  })
})
