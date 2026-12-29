import type { EfDeclarationItem } from './types'

/** Expansionsfondsskatt 20.6 % (samma som bolagsskatten). */
const TAX_PER_MILLE = 206
export const EXPANSIONSFOND_TAX_RATE = TAX_PER_MILLE / 1000
/** Max avsättning = 125,94 % av kapitalunderlag (IL 34 kap). */
export const EXPANSIONSFOND_MAX_OF_KAPITALUNDERLAG = 1.2594

export interface ExpansionsfondInput {
  /** Justerat kapitalunderlag vid årets slut, IL 34 kap. */
  surplus: number // R35
  kapitalunderlag: number
  /** Tidigare kvarstående avsättning till expansionsfond — utgör utgångsläget
   *  för årets bedömning. */
  existingBalance?: number
  /** Önskad ändring (positivt = avsättning, negativt = återföring).
   *  Defaults to 0 (no change). */
  desiredChange?: number
}

export interface ExpansionsfondComputation {
  kapitalunderlag: number
  maxTotalBalance: number
  existingBalance: number
  desiredChange: number
  /** Begränsat ändringsbelopp efter takkontroll. */
  actualChange: number
  newBalance: number
  /** 20.6 % skatt på årets nettoökning. Tillgodoräknas vid framtida återföring. */
  taxOnChange: number
}

/**
 * Compute the change in expansionsfond.
 *
 * Mechanism: en enskild näringsidkare betalar 20,6 % expansionsfondsskatt på
 * avsatt belopp ENA året. När fonden återförs blir beloppet inkomst av
 * näringsverksamhet samma år som återföringen — men de 20,6 % redan betalat
 * tillgodoräknas mot årets skatt. Tax-only mechanism, NEVER booked.
 */
export function calculateExpansionsfondChange(
  input: ExpansionsfondInput,
): EfDeclarationItem | null {
  const maxTotalBalance = Math.floor(
    Math.max(0, input.kapitalunderlag) * 12594 / 10000,
  )
  const existingBalance = Math.max(0, Math.floor(input.existingBalance ?? 0))
  const desiredChange = Math.round(input.desiredChange ?? 0)
  // Existing excess must be released even if no increase was requested.
  const ceiling = Math.min(maxTotalBalance - existingBalance, Math.max(0, input.surplus))
  const actualChange = Math.max(-existingBalance, Math.min(desiredChange, ceiling))
  if (actualChange === 0) return null
  const newBalance = existingBalance + actualChange
  // Round the magnitude once. A reversal must credit the same amount
  // even when the tax ends in 50 öre (Math.round(-51.5) gives -51).
  const taxOnChange = Math.sign(actualChange) * Math.round(Math.abs(actualChange) * TAX_PER_MILLE / 1000)

  const warnings: string[] = []
  if (existingBalance > maxTotalBalance && actualChange < desiredChange) {
    warnings.push('Fondens saldo överstiger kapitaltaket och behöver minskas.')
  } else if (desiredChange > 0 && actualChange < desiredChange) {
    warnings.push(
      `Begärt belopp (${desiredChange} kr) översteg resultatet vid R35 eller utrymmet inom 125,94 % av kapitalunderlaget. Avsättningen begränsades till ${actualChange} kr.`,
    )
  }
  if (desiredChange < 0 && Math.abs(actualChange) < Math.abs(desiredChange)) {
    warnings.push(
      `Återföringen begränsades till befintligt saldo (${existingBalance} kr).`,
    )
  }

  const computation: ExpansionsfondComputation = {
    kapitalunderlag: input.kapitalunderlag,
    maxTotalBalance,
    existingBalance,
    desiredChange,
    actualChange,
    newBalance,
    taxOnChange,
  }

  return {
    kind: actualChange > 0 ? 'expansionsfond_avsattning' : 'expansionsfond_ateforing',
    label:
      actualChange > 0
        ? 'Expansionsfond — avsättning'
        : 'Expansionsfond — återföring',
    description:
      actualChange > 0
        ? `Avsättning ${actualChange} kr. Skatt 20,6 % (${Math.abs(taxOnChange)} kr) betalas i år.`
        : `Återföring ${Math.abs(actualChange)} kr. Tidigare betald skatt (${Math.abs(taxOnChange)} kr) tillgodoräknas.`,
    amount: Math.abs(actualChange),
    ne_ruta: actualChange > 0 ? 'R36' : 'R37',
    computation: computation as unknown as Record<string, unknown>,
    warnings,
  }
}
