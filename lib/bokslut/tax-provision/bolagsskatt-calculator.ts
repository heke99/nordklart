import type { SupabaseClient } from '@supabase/supabase-js'
import { generateIncomeStatement } from '@/lib/reports/income-statement'
import { roundOre, sumOre } from '@/lib/money'
import { currentTax } from '@/lib/reports/ink2/tax-review'
import type { ProposedDisposition } from '../types'

/** Bolagsskatt rate. 20.6 % since 2021 (gäller räkenskapsår påbörjat efter 31 dec 2020). */
export const BOLAGSSKATT_RATE = 0.206

export interface BolagsskattInput {
  /** Canonical projected result. When omitted, the posted income statement is used. */
  resultBeforeTax?: number
  /** Net debit already posted on 8910 in the period. */
  taxAlreadyBooked?: number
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
  const taxAmount = currentTax(taxableResult, taxRate)
  const taxAlreadyBooked = input.taxAlreadyBooked ?? 0
  const outstanding = roundOre(taxAmount - taxAlreadyBooked)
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

  if (taxAlreadyBooked !== 0 && (outstanding <= 0 || taxAlreadyBooked < 0)) {
    const matched = outstanding === 0
    return {
      kind: 'bolagsskatt',
      label: `Bolagsskatt ${taxRateLabel}`,
      description: `Beräknad skatt ${taxAmount} kr. Redan bokfört på 8910 är ${taxAlreadyBooked} kr.`,
      amount: 0,
      lines: [],
      warnings: matched ? [] : ['Stäm av saldot på 8910 mot beräknad skatt innan bokslutet slutförs. Ingen automatisk rättelse görs.'],
      computation: { ...computation, taxAlreadyBooked, outstanding },
    }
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
    description: taxAlreadyBooked
      ? `Beräknad skatt ${taxAmount} kr minskad med ${taxAlreadyBooked} kr som redan bokförts på 8910.`
      : 'Skatt på årets skattemässiga resultat. Debet 8910, kredit 2512.',
    amount: outstanding,
    lines: [
      {
        account_number: '8910',
        debit_amount: outstanding,
        credit_amount: 0,
        line_description: `Bolagsskatt ${taxRateLabel} på ${taxableResultClamped} kr`,
      },
      {
        account_number: '2512',
        debit_amount: 0,
        credit_amount: outstanding,
        line_description: 'Beräknad inkomstskatt',
      },
    ],
    warnings: [],
    computation: { ...computation, taxAlreadyBooked, outstanding },
  }
}

/** Shared taxable result before the final rounding for corporation tax. */
export function taxBasis(resultBeforeTax: number, manualAdjustments?: BolagsskattInput['manualAdjustments']) {
  const adjustments = manualAdjustments ?? {}
  const nonDeductibleExpenses = adjustments.nonDeductibleExpenses ?? 0
  const nonTaxableIncome = adjustments.nonTaxableIncome ?? 0
  const schablonintaktPeriodiseringsfond = adjustments.schablonintaktPeriodiseringsfond ?? 0
  const otherAdjustments = adjustments.other ?? 0

  // Resolve öre precision before applying either the reserve cap or the
  // statutory ten-krona floor. Two one-öre adjustments can otherwise turn
  // exactly 100 000 kr into 99 999.99999999999 kr.
  const taxableResult = sumOre([
    resultBeforeTax,
    nonDeductibleExpenses,
    -nonTaxableIncome,
    schablonintaktPeriodiseringsfond,
    otherAdjustments,
  ])

  return { nonDeductibleExpenses, nonTaxableIncome, schablonintaktPeriodiseringsfond, otherAdjustments, taxableResult }
}
