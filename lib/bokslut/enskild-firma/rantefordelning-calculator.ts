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
  /** Negative bases in other activities affect the threshold, never this firm's interest. */
  otherNegativeCapital?: number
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
  /** Utnyttjad positiv räntefördelning efter vald nivå och resultatgräns. */
  positiveAmount: number
  negativeRate: number
  negativeBase: number
  /** Obligatorisk negativ räntefördelning (< -500 000). */
  negativeAmount: number
}

export interface AllocationBalance {
  opening: number
  earned: number
  offset: number
  used: number
  closing: number
}

// IL 33 kap. 3–8 §§. The supplied adjusted capital already includes
// opening savings. Do not add them a second time to the interest basis.
export function calculateAllocation(input: RantefordelningInput): {
  item: EfDeclarationItem | null
  balance: AllocationBalance
} {
  const slrRate = input.slrRate
  // Published SLRs are in basis points. Multiply before dividing so e.g.
  // 1 000 × 8.55 % gives 85.50 rather than 85.49999999999999.
  const positivePoints = Math.round((Math.max(0, slrRate) + POSITIVE_RANTEFORDELNING_ADD) * 10000)
  const negativePoints = Math.round((Math.max(0.005, slrRate) + NEGATIVE_RANTEFORDELNING_ADD) * 10000)
  const positiveRate = positivePoints / 10000
  const negativeRate = negativePoints / 10000

  const saved = input.savedAllocation ?? 0
  const negative = input.kapitalunderlag < 0 &&
      input.kapitalunderlag + (input.otherNegativeCapital ?? 0) < NEGATIVE_THRESHOLD
    ? Math.round(Math.abs(input.kapitalunderlag) * negativePoints / 10000) : 0
  const currentPositive = Math.round(Math.max(0, input.kapitalunderlag) * positivePoints / 10000)
  const offset = Math.min(negative, saved)
  const negativeAmount = negative - offset
  const available = currentPositive + saved - offset
  const positiveAmount = Math.min(input.desiredAmount ?? 0, Math.max(0, input.surplus), available)
  // The balance can grow in a loss year even if both R30 and R31 are zero.
  const balance = {
    opening: saved,
    earned: currentPositive,
    offset,
    used: positiveAmount,
    closing: available - positiveAmount,
  }
  if (negativeAmount === 0 && positiveAmount === 0) return { item: null, balance }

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
  return { item: declarationItem(computation), balance }
}

/** Declaration only. A carry-forward on its own is never a deduction or a journal entry. */
export function calculateRantefordelning(input: RantefordelningInput): EfDeclarationItem | null {
  return calculateAllocation(input).item
}

function declarationItem(computation: RantefordelningComputation): EfDeclarationItem {
  const { positiveAmount, positiveRate, negativeRate } = computation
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
      'Negativ räntefördelning är obligatorisk när de negativa kapitalunderlagen tillsammans understiger -500 000 kr.',
    ],
  }
}
