import { LATENT_TAX_DEFAULT_RATE } from '../tax-provision/latent-tax-calculator'

const perMille = BigInt(1000)
const reserveShare = perMille - BigInt(Math.round(LATENT_TAX_DEFAULT_RATE * 1000))
const ore = (amount: number) => BigInt(Math.round(amount * 100))

// Same precision as the multi-year overview, in percent. No denominator
// means no meaningful ratio, even when adjusted equity is zero.
export function k2EquityRatio(assets: number, equity: number, reserves: number) {
  if (assets <= 0) return null
  if (![assets, equity, reserves].every(Number.isFinite)) return Number.NaN
  const denominator = ore(assets)
  if (!denominator) return null

  // One tenth of a percent is one per mille. Keep the 794/1000 reserve
  // share exact until the last division: when equity is negative the
  // terms can almost cancel, moving a floating-point tie across zero.
  const numerator = ore(equity) * perMille + ore(reserves) * reserveShare
  const half = denominator / BigInt(2)
  const tenths = (numerator + (numerator < 0 ? -half : half)) / denominator
  return Number(tenths) / 10
}
