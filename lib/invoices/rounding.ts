import { roundOre } from '@/lib/money'
import type { Invoice, CompanySettings } from '@/types'

type InvoiceTotalShape = Pick<Invoice, 'total' | 'currency' | 'ore_rounding'>
type CompanyRoundingShape = Pick<CompanySettings, 'ore_rounding'>

export interface DisplayTotal {
  /** Total to render to the user (rounded if öresavrundning applies, raw otherwise). */
  displayed: number
  /** displayed - raw total. Zero when rounding does not apply or the total is already an integer. */
  roundingDelta: number
  /** True when both rounding is enabled, currency is SEK, and there are öre to round. */
  applies: boolean
}

/**
 * Single source of truth for öresavrundning display logic. Mirrors the rule
 * baked into the PDF template since day one: only SEK invoices, only when
 * the invoice override or company default enables rounding, and only when there's actually a
 * non-integer total to round. The helper centralizes the rule so the list,
 * detail page, and PDF cannot drift apart.
 */
export function getDisplayTotal(
  invoice: InvoiceTotalShape,
  company: CompanyRoundingShape | null | undefined,
): DisplayTotal {
  const enabled = invoice.ore_rounding ?? company?.ore_rounding ?? true
  if (!enabled || invoice.currency !== 'SEK') {
    return { displayed: invoice.total, roundingDelta: 0, applies: false }
  }
  const rounded = Math.sign(invoice.total) * Math.round(Math.abs(invoice.total))
  if (rounded === invoice.total) {
    return { displayed: invoice.total, roundingDelta: 0, applies: false }
  }
  return {
    displayed: rounded,
    roundingDelta: roundOre(rounded - invoice.total),
    applies: true,
  }
}
