import type { SupabaseClient } from '@supabase/supabase-js'
import { roundOre } from '@/lib/money'
import { pensionDeclaration } from '@/lib/reports/ink2/pension'
import { fetchPeriodAccountNets } from '@/lib/reports/period-account-nets'
import { listTaxDeclarationAdjustments } from '@/lib/tax-declaration/adjustments'
import type { ProposedDisposition } from '../types'

/** Lag (1991:687) om särskild löneskatt på pensionskostnader, 1–2 §§. */
export const SLP_RATE = 0.2426

export interface SlpComputation {
  pensionCostsBooked: number
  manualAdjustment: number
  base: number
  rate: number
  slpAmount: number
  slpAlreadyBooked: number
  difference: number
  negativeBasis: number
  basisSource: 'INK2' | 'ledger'
}

/**
 * Use the approved net basis, including exclusions and prior negative amounts,
 * rather than adding it to premiums. 8022 is a separate cost disclosure.
 * 7533 is a period expense. The liability on 2514 may include prior years.
 */
export async function calculateSarskildLoneskatt(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
  options: {
    manualAdjustment?: number
    pensionCostsBooked?: number
    slpAlreadyBooked?: number
    rate?: number
  } = {},
): Promise<ProposedDisposition | null> {
  const [accounts, adjustments] = await Promise.all([
    options.pensionCostsBooked == null || options.slpAlreadyBooked == null
      ? fetchPeriodAccountNets(supabase, companyId, fiscalPeriodId, { excludeYearEndClosing: true })
      : new Map<string, number>(),
    listTaxDeclarationAdjustments(supabase, companyId, fiscalPeriodId, 'INK2'),
  ])
  const manualAdjustment = options.manualAdjustment ?? 0
  const rate = options.rate ?? SLP_RATE
  const pensionCostsBooked = options.pensionCostsBooked ?? roundOre([...accounts].reduce(
    (total, [number, amount]) => /^741\d$/.test(number) ? total + amount : total, 0,
  ))
  const slpAlreadyBooked = roundOre(options.slpAlreadyBooked ?? accounts.get('7533') ?? 0)
  if (![manualAdjustment, rate, pensionCostsBooked, slpAlreadyBooked].every(Number.isFinite) || rate <= 0) {
    throw new Error('Kontrollera underlag och procentsats för särskild löneskatt.')
  }
  const rows = adjustments.filter(row => ['7132', '7133', '8022'].includes(row.field_code))
  const pending = rows.some(row => row.requires_review && !row.approved_at)
  const reviewed = rows.some(row => row.field_code !== '8022' && (!row.requires_review || row.approved_at))
  const declaration = pensionDeclaration(new Map([
    ['7410', roundOre(pensionCostsBooked + manualAdjustment)],
    ['7533', slpAlreadyBooked],
  ]), rows)
  const base = declaration.fields['7132']
  const negativeBasis = declaration.fields['7133']
  const difference = roundOre(Math.round(base * rate) - slpAlreadyBooked)
  const rateLabel = `${roundOre(rate * 100).toLocaleString('sv-SE')} %`
  const review = []
  if (pending || declaration.conflict) {
    review.push('Granska väntande eller motstridiga pensionsunderlag i INK2.')
  } else if (reviewed && manualAdjustment !== 0) {
    review.push('Ändra det granskade underlaget i INK2 i stället för att lägga till en manuell justering.')
  } else if (rows.length && !reviewed) {
    review.push('Pensionskostnad 8022 är inte ett skatteunderlag. Stäm av 7132 och 7133 i INK2.')
  } else if (slpAlreadyBooked < 0) {
    review.push('Konto 7533 har ett kreditsaldo. Kontrollera återföringar och period innan du bokar.')
  } else if (difference < 0) {
    review.push(`Det är ${-difference} kr mer bokfört på 7533 än beräknat. Stäm av underlaget mot 7533 och 2514 innan du rättar.`)
  } else if (!reviewed && negativeBasis > 0) {
    review.push(`Negativt underlag ${negativeBasis} kr. Kontrollera avdrag och föregående års negativa underlag i INK2.`)
  }
  const needsReconciliation = review.length > 0
  if (!needsReconciliation && difference === 0) return null

  const slpAmount = needsReconciliation ? 0 : difference
  const computation: SlpComputation = {
    pensionCostsBooked: roundOre(pensionCostsBooked),
    manualAdjustment, base, rate, slpAmount, slpAlreadyBooked, difference, negativeBasis,
    basisSource: reviewed ? 'INK2' : 'ledger',
  }
  if (needsReconciliation) {
    return {
      kind: 'sarskild_loneskatt',
      label: 'Stäm av särskild löneskatt',
      description: 'Ingen bokning eller återföring görs automatiskt.',
      amount: 0, lines: [], warnings: review, computation: { ...computation },
    }
  }

  return {
    kind: 'sarskild_loneskatt',
    label: `Särskild löneskatt på pensionskostnader (${rateLabel})`,
    description: `Underlag ${base} kr. Redan bokfört på 7533 är ${slpAlreadyBooked} kr. Bokför skillnaden i debet 7533, kredit 2514.`,
    amount: slpAmount,
    lines: [
      {
        account_number: '7533',
        debit_amount: slpAmount,
        credit_amount: 0,
        line_description: `SLP ${rateLabel} på ${base} kr pensionskostnader`,
      },
      {
        account_number: '2514',
        debit_amount: 0,
        credit_amount: slpAmount,
        line_description: 'Beräknad särskild löneskatt på pensionskostnader',
      },
    ],
    warnings: reviewed ? [] : ['Preliminärt underlag. Kontrollera premier, tillägg, avdrag och negativt underlag från föregående år innan du godkänner.'],
    computation: { ...computation },
  }
}
