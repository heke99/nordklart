import type { EfDeclarationItem } from './types'

/** Räntefördelning rates per IL 33 kap. Statslåneräntan from 30 november
 *  året före, plus tilläggspoäng. SLR for 2026 = 2.55 %. */
export const POSITIVE_RANTEFORDELNING_ADD = 0.06 // SLR + 6 pe → 8.55 % för 2026
export const NEGATIVE_RANTEFORDELNING_ADD = 0.01 // SLR + 1 pe → 3.55 % för 2026

/** Negativ räntefördelning triggas vid kapitalunderlag mer negativt än
 *  -500 000 kr (IL 33 kap 4 §). */
export const NEGATIVE_THRESHOLD = -500_000

export interface RantefordelningInput {
  /** Justerat eget kapital i näringsverksamheten vid föregående års utgång.
   *  Positivt = kapitalöverskott (positiv räntefördelning möjlig); negativt
   *  = kapitalunderskott (negativ räntefördelning obligatorisk under -500 000). */
  kapitalunderlag: number
  /** Statslåneränta vid utgången av november föregående år. */
  slrRate: number
  /** Justerat resultat enligt IL 33 kap. 5 §, inklusive återföringar vid upphörande. */
  surplus: number
  desiredAmount?: number
  savedAllocation?: number
}

export interface RantefordelningComputation {
  kapitalunderlag: number
  slrRate: number
  positiveRate: number
  positiveBase: number
  /** Maximalt belopp att räntefördela till kapital. Voluntarily. */
  positiveAmount: number
  negativeRate: number
  negativeBase: number
  /** Obligatorisk negativ räntefördelning (< -500 000). */
  negativeAmount: number
}

/**
 * Compute räntefördelning for an enskild firma. Returns at most one of
 * positive or negative — the two are mutually exclusive based on sign of
 * kapitalunderlag.
 *
 * NEVER produces a journal entry — räntefördelning is a tax-only mechanism
 * (Inkomstdeklaration 1, kapitalinkomst-fältet).
 */
export function calculateRantefordelning(
  input: RantefordelningInput,
): EfDeclarationItem | null {
  const slrRate = input.slrRate
  // Published SLRs are in basis points. Multiply before dividing so e.g.
  // 1 000 × 8.55 % gives 85.50 rather than 85.49999999999999.
  const positivePoints = Math.round((Math.max(0, slrRate) + POSITIVE_RANTEFORDELNING_ADD) * 10000)
  const negativePoints = Math.round((Math.max(0.005, slrRate) + NEGATIVE_RANTEFORDELNING_ADD) * 10000)
  const positiveRate = positivePoints / 10000
  const negativeRate = negativePoints / 10000

  const saved = input.savedAllocation ?? 0
  const negative = input.kapitalunderlag < NEGATIVE_THRESHOLD
    ? Math.round(Math.abs(input.kapitalunderlag) * negativePoints / 10000) : 0
  const currentPositive = Math.round(Math.max(0, input.kapitalunderlag) * positivePoints / 10000)
  const negativeAmount = Math.max(0, negative - saved)
  const available = Math.max(0, currentPositive + saved - negative)
  const positiveAmount = Math.min(input.desiredAmount ?? 0, Math.max(0, input.surplus), available)
  if (negativeAmount === 0 && positiveAmount === 0) return null

  const computation: RantefordelningComputation = {
    kapitalunderlag: input.kapitalunderlag,
    slrRate,
    positiveRate,
    positiveBase: Math.max(0, input.kapitalunderlag),
    positiveAmount,
    negativeRate,
    negativeBase: negative ? Math.abs(input.kapitalunderlag) : 0,
    negativeAmount,
  }

  if (positiveAmount > 0) {
    return {
      kind: 'rantefordelning_positive',
      label: 'Positiv räntefördelning (frivillig)',
      description: `Årets ränta är ${(positiveRate * 100).toFixed(2)} %. Avdraget begränsas av tillgängligt fördelningsbelopp och justerat överskott enligt 33 kap. 5 § IL. Kontrollera även INK1 punkt 11.1.`,
      amount: computation.positiveAmount,
      ne_ruta: 'R30',
      computation: computation as unknown as Record<string, unknown>,
      warnings: [],
    }
  }

  return {
    kind: 'rantefordelning_negative',
    label: 'Negativ räntefördelning (obligatorisk)',
    description: `${(negativeRate * 100).toFixed(2)} % på kapitalunderskott. Tillägg efter avräkning av sparat fördelningsbelopp. Kontrollera även INK1 punkt 11.2.`,
    amount: computation.negativeAmount,
    ne_ruta: 'R31',
    computation: computation as unknown as Record<string, unknown>,
    warnings: [
      'Negativ räntefördelning är obligatorisk när kapitalunderlaget är mer negativt än -500 000 kr.',
    ],
  }
}
