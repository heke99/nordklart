import { readCashPayments } from './cash-payments'
import type { SupabaseClient } from '@supabase/supabase-js'
import { generateTrialBalance } from './trial-balance'
import type { TrialBalanceRow } from '@/types'
import { roundOre } from '@/lib/money'

/**
 * Kassaflödesanalys (Cash Flow Statement) — indirect method per BFNAR 2012:1 ch 7.
 *
 * Three sections:
 *   - Löpande verksamhet (Operating activities)
 *   - Investeringsverksamhet (Investing activities)
 *   - Finansieringsverksamhet (Financing activities)
 *
 * The indirect method starts from "Resultat efter finansiella poster", adds
 * back non-cash items (avskrivningar, periodiseringar), and adjusts for
 * working-capital movements. The sum across all three sections must equal
 * the actual change in cash & bank (19xx) balance over the period.
 *
 * Account-class mapping (BAS 2026):
 *   14xx  Lager / varulager                          → operating (Δ inventory)
 *   15xx  Kortfristiga fordringar (kundfordringar)   → operating (Δ receivables)
 *   24xx  Kortfristiga skulder (leverantörsskulder)  → operating (Δ payables)
 *   26xx  Moms och punktskatter                      → operating (Δ VAT)
 *   29xx  Upplupna kostnader/förutbetalda intäkter   → operating (Δ accruals)
 *   2510  Skatteskuld (income tax)                   → operating (skatt betald)
 *
 *   10xx-13xx  Anläggningstillgångar (capital goods) → investing
 *
 *   20xx  Eget kapital (nyemission, utdelning)       → financing
 *   23xx  Långfristiga skulder (lån)                 → financing
 *
 *   19xx  Kassa och bank                             → reconciliation (target)
 *
 * The reconciliation invariant: total_cash_flow MUST equal
 *   closing(19xx) - opening(19xx)
 * within 1 öre. Any mismatch signals a bookkeeping invariant violation
 * (e.g., journal entry posted to an account class we haven't mapped) and is
 * surfaced as a warning in the report so a human can investigate.
 */

export type KassaflodesanalysReport = {
  fiscal_period_id: string
  period_start: string
  period_end: string
  lopande: {
    resultat_efter_finansiella_poster: number
    avskrivningar: number
    ovriga_ej_kassaflodesposter: number
    delta_kortfristiga_fordringar: number
    delta_varulager: number
    delta_kortfristiga_skulder: number
    skatt_betald: number
    skatt_aterbetald: number
    justering_realisationsresultat: number
    erhallen_ranta: number
    betald_ranta: number
    erhallen_utdelning: number
    total: number
  }
  investerings: {
    forvarv_anlaggningar: number
    avyttring_anlaggningar: number
    total: number
  }
  finansierings: {
    delta_lan: number
    upptagna_lan: number
    amorteringar: number
    utdelningar: number
    nyemission: number
    /** Koncernbidrag, aktieägartillskott, egna uttag/insättningar (EF) m.m. */
    ovriga_finansiering: number
    total: number
  }
  total_cash_flow: number
  reconciliation: {
    opening_cash_1xxx: number
    closing_cash_1xxx: number
    delta_actual: number
    delta_calculated: number
    mismatch_amount: number
    is_reconciled: boolean
  }
}

// Normalize -0 → 0 so callers (and tests) never observe a signed zero.
// roundOre(0) happens to be 0, but roundOre(-0.001)
// returns -0 because Math.round preserves the sign of zero.
const r2 = (n: number) => {
  const rounded = roundOre(n)
  return rounded === 0 ? 0 : rounded
}

/**
 * Returns the signed balance change for an account between IB and UB.
 *
 * For asset accounts (debit-normal): positive = increase, negative = decrease
 * For liability/equity accounts (credit-normal): positive = increase
 *
 * We always compute `(closing_debit - closing_credit) - (opening_debit - opening_credit)`,
 * which gives the signed *debit-side* movement. Callers negate as needed for
 * credit-normal accounts.
 */
function debitSideDelta(row: TrialBalanceRow): number {
  const opening = (row.opening_debit || 0) - (row.opening_credit || 0)
  const closing = (row.closing_debit || 0) - (row.closing_credit || 0)
  return closing - opening
}

export async function generateKassaflodesanalys(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string
): Promise<KassaflodesanalysReport> {
  // Fetch period info for the report header.
  const { data: period, error: periodError } = await supabase
    .from('fiscal_periods')
    .select('period_start, period_end, opening_balance_entry_id')
    .eq('id', fiscalPeriodId)
    .eq('company_id', companyId)
    .single()

  if (periodError) throw new Error(periodError.message)
  if (!period) throw new Error('Fiscal period not found')

  // Trial balance gives us opening + closing per account for the period.
  // We pass excludeYearEndClosing=true so that the working-capital movements
  // reflect actual transactional activity, not the year-end reclassification
  // entries that move resultaträkning balances into equity (8999 → 2099).
  // Without this filter, the closing entry for class 3-8 would inflate
  // "övriga ej-kassaflödesposter" and break the reconciliation.
  const [{ rows }, flows] = await Promise.all([
    generateTrialBalance(supabase, companyId, fiscalPeriodId, { excludeYearEndClosing: true }),
    readCashPayments(supabase, companyId, fiscalPeriodId, period.opening_balance_entry_id ?? null),
  ])

  const inPrefixes = (account: string, prefixes: string[]) => prefixes.some((p) => account.startsWith(p))
  const between = (account: string, from: string, to: string) => account >= from && account <= to
  const isShortTermLoan = (a: string) => between(a, '2410', '2419') || between(a, '2480', '2489') || a === '2893'

  const periodNet = (predicate: (account: string) => boolean) =>
    rows
      .filter((r) => predicate(r.account_number))
      .reduce((sum, r) => sum + ((r.period_debit || 0) - (r.period_credit || 0)), 0)
  const deltaOf = (predicate: (account: string) => boolean) =>
    rows.filter((r) => predicate(r.account_number)).reduce((sum, r) => sum + debitSideDelta(r), 0)

  // Resultat efter finansiella poster: classes 3–8 excluding bokslutsdispositioner
  // (88xx) and skatt/årets resultat (89xx). Income is negative on the debit side.
  const resultatEfterFinansiella = r2(
    -periodNet((a) => a >= '3000' && a <= '8799'),
  )

  // ─── Löpande verksamhet ────────────────────────────────────────────────
  // Av- och nedskrivningar (77xx–78xx) reduced the result without moving cash.
  const avskrivningar = r2(periodNet((a) => between(a, '7700', '7899')))

  // Avsättningar (22xx): an increase was expensed but not paid.
  const ovrigaEjKassaflodesposter = r2(-deltaOf((a) => a.startsWith('22') && a !== '2240'))

  // Working capital. Asset growth consumes cash; liability growth retains it.
  const deltaKortfristigaFordringar = r2(flows.receivableAdjustment - deltaOf((a) => inPrefixes(a, ['15', '16', '17']) && a !== '1640'))
  const deltaVarulager = r2(-deltaOf((a) => a.startsWith('14')))
  const deltaKortfristigaSkulder = r2(
    flows.payableAdjustment - deltaOf(
      (a) =>
        (inPrefixes(a, ['24', '26', '27', '28', '29']) || (a.startsWith('25') && !/^251[012789]/.test(a))) &&
        !isShortTermLoan(a) &&
        a !== '2898',
    ),
  )

  const skattBetald = r2(flows.taxPaid)
  const skattAterbetald = r2(flows.taxRefunded)
  const justeringRealisationsresultat = r2(flows.disposalAdjustment)
  // Interest and dividends received are disclosed as components of operating
  // cash flow. They are already present in the result and accrual changes.
  const totalLopande = r2(
    resultatEfterFinansiella + avskrivningar + justeringRealisationsresultat +
    ovrigaEjKassaflodesposter + deltaKortfristigaFordringar + deltaVarulager +
    deltaKortfristigaSkulder + skattBetald + skattAterbetald,
  )

  const forvarv = r2(flows.purchases)
  const avyttring = r2(flows.sales)
  const totalInvesterings = r2(forvarv + avyttring)

  const deltaLan = r2(flows.borrowing + flows.repayments)
  const utdelningar = r2(flows.dividendsPaid)
  const nyemission = r2(flows.issues)
  const ovrigaFinansiering = r2(flows.otherFinancing)
  const totalFinansierings = r2(deltaLan + utdelningar + nyemission + ovrigaFinansiering)

  // ─── Total cash flow ───────────────────────────────────────────────────
  const totalCashFlow = r2(totalLopande + totalInvesterings + totalFinansierings)

  // ─── Reconciliation against 19xx ───────────────────────────────────────
  const cash1xxxRows = rows.filter((r) => r.account_number.startsWith('19'))
  const openingCash = r2(
    cash1xxxRows.reduce(
      (sum, r) => sum + ((r.opening_debit || 0) - (r.opening_credit || 0)),
      0
    )
  )
  const closingCash = r2(
    cash1xxxRows.reduce(
      (sum, r) => sum + ((r.closing_debit || 0) - (r.closing_credit || 0)),
      0
    )
  )
  const deltaActual = r2(closingCash - openingCash)
  const mismatchAmount = r2(deltaActual - totalCashFlow)
  const grossMovementsMatch =
    r2(cash1xxxRows.reduce((n, row) => n + row.period_debit, 0)) === r2(flows.bankDebits) &&
    r2(cash1xxxRows.reduce((n, row) => n + row.period_credit, 0)) === r2(flows.bankCredits)
  const isReconciled = grossMovementsMatch && Math.abs(mismatchAmount) < 0.01

  return {
    fiscal_period_id: fiscalPeriodId,
    period_start: period.period_start,
    period_end: period.period_end,
    lopande: {
      resultat_efter_finansiella_poster: resultatEfterFinansiella,
      avskrivningar,
      ovriga_ej_kassaflodesposter: ovrigaEjKassaflodesposter,
      delta_kortfristiga_fordringar: deltaKortfristigaFordringar,
      delta_varulager: deltaVarulager,
      delta_kortfristiga_skulder: deltaKortfristigaSkulder,
      skatt_betald: skattBetald,
      skatt_aterbetald: skattAterbetald,
      justering_realisationsresultat: justeringRealisationsresultat,
      erhallen_ranta: r2(flows.interestReceived),
      betald_ranta: r2(flows.interestPaid),
      erhallen_utdelning: r2(flows.dividendsReceived),
      total: totalLopande,
    },
    investerings: {
      forvarv_anlaggningar: forvarv,
      avyttring_anlaggningar: avyttring,
      total: totalInvesterings,
    },
    finansierings: {
      delta_lan: deltaLan,
      upptagna_lan: r2(flows.borrowing),
      amorteringar: r2(flows.repayments),
      utdelningar,
      nyemission,
      ovriga_finansiering: ovrigaFinansiering,
      total: totalFinansierings,
    },
    total_cash_flow: totalCashFlow,
    reconciliation: {
      opening_cash_1xxx: openingCash,
      closing_cash_1xxx: closingCash,
      delta_actual: deltaActual,
      delta_calculated: totalCashFlow,
      mismatch_amount: mismatchAmount,
      is_reconciled: isReconciled,
    },
  }
}
