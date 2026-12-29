import type { EfDeclarationItem } from './types'

/** EF får sätta av max 30 % av överskott (vs 25 % för AB). */
export const PFOND_EF_RATE = 0.30
/** Same 6-year mandatory reversal as AB (IL 30 kap 7 §). */
export const PFOND_EF_MAX_HOLD_YEARS = 6

export interface EfPfondAvsattningInput {
  /** Skattemässigt överskott efter alla andra justeringar. */
  surplus: number
  /** Året då avsättningen görs. */
  fiscalYear: number
  /** Önskat belopp; uteblivet val innebär ingen avsättning. */
  desiredAmount?: number
}

export function proposeEfPfondAvsattning(input: EfPfondAvsattningInput): EfDeclarationItem | null {
  const base = Math.max(0, Math.floor(input.surplus))
  const max = Math.floor(base * PFOND_EF_RATE)
  const desired = Math.max(0, Math.floor(input.desiredAmount ?? 0))
  const amount = Math.min(desired, max)
  if (amount === 0) return null

  const warnings: string[] = []
  if (desired > max) {
    warnings.push(
      `Begärt belopp (${desired} kr) översteg 30 %-taket. Avsättningen begränsades till ${max} kr.`,
    )
  }

  return {
    kind: 'periodiseringsfond_avsattning',
    label: `Periodiseringsfond ${input.fiscalYear} — avsättning`,
    description: `Max 30 % av skattemässigt överskott. Sätts av i NE-bilaga R34 (uppskjuten skatt). Bokförs inte.`,
    amount,
    ne_ruta: 'R34',
    computation: {
      surplus: input.surplus,
      rate: PFOND_EF_RATE,
      maxAmount: max,
      desiredAmount: desired,
      actualAmount: amount,
      fiscalYear: input.fiscalYear,
    },
    warnings,
  }
}

export interface EfExistingFond {
  /** Vilket år fonden avsattes. */
  cohort_year: number
  /** Aktuellt saldo (positivt). */
  balance: number
}

export interface EfPfondAteforingInput {
  existingFonder: EfExistingFond[]
  closingYear: number
  /** Per-cohort återföringsbelopp (kan vara delar av saldot). Mandatory
   *  cohorts återförs alltid till fullo. */
  returns?: Record<number, number>
  /** Total R32, including any mandatory reversal. */
  totalReturn?: number
  /** IL 30 kap. 9 §. Confirmed cessation without transfer. */
  ceased?: boolean
}

export function proposeEfPfondAteforing(
  input: EfPfondAteforingInput,
): EfDeclarationItem[] {
  const items: EfDeclarationItem[] = []
  const funds = [...input.existingFonder].sort((a,b) => a.cohort_year - b.cohort_year)
  // IL 30 kap. 7 §. Allocate even legacy per-cohort requests oldest first.
  let remaining = input.totalReturn ?? funds.reduce((sum, fond) => {
    const requested = input.returns?.[fond.cohort_year] ?? 0
    return sum + (fond.cohort_year + PFOND_EF_MAX_HOLD_YEARS <= input.closingYear
      ? fond.balance : Math.min(Math.max(0, requested), fond.balance))
  }, 0)
  for (const fond of funds) {
    const isMandatory = input.ceased === true || fond.cohort_year + PFOND_EF_MAX_HOLD_YEARS <= input.closingYear
    const amount = isMandatory ? fond.balance : Math.min(Math.max(0, remaining), fond.balance)
    remaining -= amount
    if (amount === 0) continue
    items.push({
      kind: 'periodiseringsfond_ateforing',
      label: `Periodiseringsfond ${fond.cohort_year} — återföring`,
      description: `Ingående saldo ${fond.balance} kr. Återföring i R32 ${amount} kr. Kvar ${fond.balance - amount} kr.`,
      amount,
      ne_ruta: 'R32',
      computation: {
        cohort_year: fond.cohort_year,
        opening_balance: fond.balance,
        return_amount: amount,
        was_mandatory: isMandatory,
      },
      warnings: input.ceased
        ? ['Hela fonden återförs eftersom verksamheten har upphört.']
        : isMandatory
        ? [`Periodiseringsfond ${fond.cohort_year} har nått 6-årsgränsen och måste återföras.`]
        : [],
    })
  }
  return items
}
