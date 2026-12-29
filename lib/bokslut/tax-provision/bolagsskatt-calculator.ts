import type { SupabaseClient } from '@supabase/supabase-js'
import { generateIncomeStatement } from '@/lib/reports/income-statement'
import { roundOre } from '@/lib/money'
import type { ProposedDisposition } from '../types'

/** Bolagsskatt rate. 20.6 % since 2021 (gäller räkenskapsår påbörjat efter 31 dec 2020). */
export const BOLAGSSKATT_RATE = 0.206

export interface BolagsskattInput {
  /** Canonical projected result. When omitted, the posted income statement is used. */
  resultBeforeTax?: number
  /** Versioned ruleset rate. Legacy non-year-end callers use the statutory fallback. */
  taxRate?: number
  /** Manual adjustments to taxable result that the calculator can't derive.
   *  Each is a SEK amount that ADDS to taxable result (so e.g. non-deductible
   *  representation costs are positive; non-taxable dividend income is negative). */
  manualAdjustments?: {
    /** e.g. ej avdragsgilla kostnader: representation > schablon, böter, gåvor. */
    nonDeductibleExpenses?: number
    /** e.g. skattefria intäkter: näringsbetingad utdelning. */
    nonTaxableIncome?: number
    /** Schablonintäkt on periodiseringsfond opening balance (statslåneräntan
     *  × ingående saldo). Computed by periodiseringsfond-service so callers
     *  can pass it through. */
    schablonintaktPeriodiseringsfond?: number
    /** Other adjustments — free-form. */
    other?: number
  }
}

export interface BolagsskattComputation {
  /** Net result from the income statement (already includes any class 88xx
   *  bokslutsdispositioner that the user posted before reaching this step). */
  resultBeforeTax: number
  nonDeductibleExpenses: number
  nonTaxableIncome: number
  schablonintaktPeriodiseringsfond: number
  otherAdjustments: number
  taxableResult: number
  /** Taxable result before tax — equals max(taxableResult, 0). */
  taxableResultClamped: number
  taxRate: number
  taxAmount: number
}

/**
 * Compute bolagsskatt 20.6 % on the company's taxable result.
 *
 * Reads income-statement result before tax and adds the manual adjustments
 * the user provided (non-deductible expenses, schablonintäkt, etc.). For a
 * juridisk person the beskattningsbara inkomsten is rounded DOWN to whole
 * tens of kronor (IL 1 kap. 7 §) before the rate is applied, and the tax is
 * rounded down to whole kronor.
 *
 * If the period shows a loss, no tax is proposed — Swedish AB accumulate
 * inrullat underskott for future offset, but that bookkeeping is handled
 * separately in NE/INK2 rather than as a current-year provision.
 */
export async function calculateBolagsskatt(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
  input: BolagsskattInput = {},
): Promise<ProposedDisposition | null> {
  const resultBeforeTax = input.resultBeforeTax ?? (
    await generateIncomeStatement(supabase, companyId, fiscalPeriodId)
  ).net_result

  const { nonDeductibleExpenses, nonTaxableIncome, schablonintaktPeriodiseringsfond, otherAdjustments, taxableResult } =
    taxBasis(resultBeforeTax, input.manualAdjustments)

  // Beskattningsbar inkomst for a juridisk person: rounded down to whole
  // tens of kronor (IL 1 kap. 7 §). Negative taxable result = no tax provision
  // (handled as inrullat underskott in INK2, not here).
  const taxableResultClamped = Math.max(0, Math.floor(taxableResult / 10) * 10)
  const taxRate = input.taxRate ?? BOLAGSSKATT_RATE
  const taxAmount = Math.floor(roundOre(taxableResultClamped * taxRate))
  const taxRateLabel = `${roundOre(taxRate * 100).toLocaleString('sv-SE')} %`

  const computation: BolagsskattComputation = {
    resultBeforeTax,
    nonDeductibleExpenses,
    nonTaxableIncome,
    schablonintaktPeriodiseringsfond,
    otherAdjustments,
    taxableResult,
    taxableResultClamped,
    taxRate,
    taxAmount,
  }

  if (taxAmount === 0) {
    // No tax proposal for loss-year — but expose computation so the UI can show
    // why nothing was booked.
    return {
      kind: 'bolagsskatt',
      label: `Bolagsskatt ${taxRateLabel}`,
      description:
        taxableResult <= 0
          ? 'Ingen skatt — året visar förlust eller noll resultat. Underskottet rullas in i nästa år (hanteras i INK2).'
          : 'Skattemässigt resultat blev noll efter justeringar. Ingen skatt att boka.',
      amount: 0,
      lines: [],
      warnings: [],
      computation: computation as unknown as Record<string, unknown>,
    }
  }

  return {
    kind: 'bolagsskatt',
    label: `Bolagsskatt ${taxRateLabel}`,
    description: `Skatt på årets skattemässiga resultat. Debet 8910, kredit 2512.`,
    amount: taxAmount,
    lines: [
      {
        account_number: '8910',
        debit_amount: taxAmount,
        credit_amount: 0,
        line_description: `Bolagsskatt ${taxRateLabel} på ${taxableResultClamped} kr`,
      },
      {
        account_number: '2512',
        debit_amount: 0,
        credit_amount: taxAmount,
        line_description: 'Beräknad inkomstskatt',
      },
    ],
    warnings: [],
    computation: computation as unknown as Record<string, unknown>,
  }
}

/** Shared taxable result before the final rounding for corporation tax. */
export function taxBasis(resultBeforeTax: number, manualAdjustments?: BolagsskattInput['manualAdjustments']) {
  const adjustments = manualAdjustments ?? {}
  const nonDeductibleExpenses = adjustments.nonDeductibleExpenses ?? 0
  const nonTaxableIncome = adjustments.nonTaxableIncome ?? 0
  const schablonintaktPeriodiseringsfond = adjustments.schablonintaktPeriodiseringsfond ?? 0
  const otherAdjustments = adjustments.other ?? 0

  const taxableResult =
    resultBeforeTax +
    nonDeductibleExpenses -
    nonTaxableIncome +
    schablonintaktPeriodiseringsfond +
    otherAdjustments

  return { nonDeductibleExpenses, nonTaxableIncome, schablonintaktPeriodiseringsfond, otherAdjustments, taxableResult }
}
