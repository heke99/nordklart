import { describe, expect, it } from 'vitest'
import { previewBlockerMessage } from '../preview-blocker'

describe('Återkoppling vid blockerad förhandsgranskning', () => {
  it.each([
    ['customer_receivables_reconciliation', 'kundfordringar'],
    ['supplier_payables_reconciliation', 'leverantörsskulder'],
    ['sie_balances_only', 'SIE4'],
    ['continuity_failed', 'ingående balans'],
    ['corporate_tax', 'bolagsskatt'],
    ['profit_disposition', 'resultatdispositionen'],
    ['new_check', 'bokslutskontroll'],
  ])('ger vägledning för %s', (code, expected) => {
    expect(previewBlockerMessage(new Error('YE_READINESS_BLOCKED: ' + code))).toContain(expected)
  })
  it('skiljer tekniska fel från saknade underlag', () => {
    expect(previewBlockerMessage(new Error('connection error'))).toBeUndefined()
    expect(previewBlockerMessage(new Error('YE_READINESS_BLOCKED: code, detail'))).toBeUndefined()
  })
})
