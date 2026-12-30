import { roundAnnualReportAmount } from './format'
import { LATENT_TAX_DEFAULT_RATE } from '../tax-provision/latent-tax-calculator'

// Same precision as the multi-year overview, in percent. No denominator
// means no meaningful ratio, even when adjusted equity is zero.
export function k2EquityRatio(assets: number, equity: number, reserves: number) {
  if (assets <= 0) return null
  return roundAnnualReportAmount(((equity + reserves * (1 - LATENT_TAX_DEFAULT_RATE)) / assets) * 100, 1)
}
