import type { SupabaseClient } from '@supabase/supabase-js'
import { getCompanyEntityType } from '@/lib/company/entity-type'
import { buildProjectedLedger } from '@/lib/core/bookkeeping/projected-ledger'
import { getYearEndRuleset } from '@/lib/core/bookkeeping/year-end-staging'
import { calculateBolagsskatt, taxBasis } from './tax-provision/bolagsskatt-calculator'
import { calculateSarskildLoneskatt } from './tax-provision/sarskild-loneskatt-calculator'
import { NON_DEDUCTIBLE_COST_ACCOUNTS } from '@/lib/reports/ink2/ink2-engine'
import {
  listExistingPeriodiseringsfonder,
  proposeAvsattning,
  proposeAteforing,
} from './reserves/periodiseringsfond-service'
import type { DispositionsProposal, ProposedDisposition } from './types'
import { sumOre } from '@/lib/money'
import type { ProjectedLedger } from '@/lib/core/bookkeeping/projected-ledger'

// The projected balance includes posted tax, e.g. when importing a SIE
// after a provisional closing. Undo that expense for the reserve and tax
// bases, then book only the remaining tax. Never mutate the original entry.
export function projectedTaxInput(projected: ProjectedLedger) {
  const taxAlreadyBooked = projected.debitMovementInRange('8910', '8910')
  return {
    resultBeforeTax: sumOre([projected.resultBeforeTax(), taxAlreadyBooked]),
    taxAlreadyBooked,
  }
}

export function automaticTaxAdjustments(projected: ProjectedLedger, schablonintaktPeriodiseringsfond: number) {
  return {
    schablonintaktPeriodiseringsfond,
    nonDeductibleExpenses: NON_DEDUCTIBLE_COST_ACCOUNTS.reduce(
      (sum, account) => sum + Math.max(0, projected.debitBalance(account)),
      0,
    ),
  }
}

/**
 * Shared core of the GET /bokslutsdispositioner endpoint, lifted out so the
 * MCP tool can call the same builder without duplicating the proposal logic.
 * The API route and the MCP tool both hand its output to the caller, who
 * picks which proposals to commit via the POST endpoint.
 */
export async function buildDispositionsProposal(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
): Promise<DispositionsProposal> {
  const { data: period, error: periodError } = await supabase
    .from('fiscal_periods')
    .select('id, name, period_start, period_end')
    .eq('id', fiscalPeriodId)
    .eq('company_id', companyId)
    .single()
  if (periodError || !period) {
    throw new Error('Fiscal period not found')
  }

  // Canonical legal form (B13) — companies.entity_type, no silent AB fallback.
  const entityType = (await getCompanyEntityType(
    supabase,
    companyId,
  )) as DispositionsProposal['entityType']

  if (entityType !== 'aktiebolag') {
    // Non-AB entities (enskild firma, handelsbolag, etc.) do not produce
    // bookable bokslutsdispositioner — bolagsskatt, periodiseringsfond and
    // SLP are AB-only mechanisms. EF tax mechanisms (egenavgifter,
    // räntefördelning, periodiseringsfond-EF, expansionsfond) are
    // declaration-only and surface through the dedicated
    // /api/bookkeeping/fiscal-periods/[id]/ef-declaration endpoint and the
    // EfDeclarationSection in the wizard — they never produce journal
    // entries, so they have no place in this list.
    const projected = await buildProjectedLedger(supabase, companyId, fiscalPeriodId, {
      excludeGroups: ['disposition'],
    })
    return {
      entityType,
      fiscalPeriod: period,
      netResultBefore: projected.resultBeforeTax(),
      proposals: [],
    }
  }

  const fiscalYear = parseInt(period.period_end.slice(0, 4), 10)
  const [ruleset, projected] = await Promise.all([
    getYearEndRuleset(supabase, fiscalYear),
    buildProjectedLedger(supabase, companyId, fiscalPeriodId, {
      excludeGroups: ['disposition'],
    }),
  ])
  const { resultBeforeTax } = projectedTaxInput(projected)

  const proposals: ProposedDisposition[] = []

  const existingFonder = await listExistingPeriodiseringsfonder(supabase, companyId, period.period_end, fiscalPeriodId)
  const ateforing = proposeAteforing(existingFonder, {
    period,
    schablonintaktRate: ruleset.schablonintakt_rate,
  })
  proposals.push(...ateforing.proposals)
  for (const proposal of ateforing.proposals) projected.applyLines(proposal.lines)

  const slp = await calculateSarskildLoneskatt(supabase, companyId, fiscalPeriodId, {
    pensionCostsBooked: projected.debitMovementInRange('7410', '7419'),
    slpAlreadyBooked: projected.debitMovementInRange('7533', '7533'),
    rate: ruleset.slp_rate,
  })
  if (slp) {
    proposals.push(slp)
    // An unresolved pension tax difference changes both the reserve cap and
    // corporation tax. Do not present those as ready for approval.
    if (!slp.lines.length) {
      return { entityType, fiscalPeriod: period, netResultBefore: resultBeforeTax, rulesetVersion: ruleset.version, proposals }
    }
    projected.applyLines(slp.lines)
  }

  const adjustments = automaticTaxAdjustments(projected, ateforing.schablonintaktAmount)
  const taxableBeforeAvsattning = taxBasis(projectedTaxInput(projected).resultBeforeTax, adjustments).taxableResult
  const avsattning = proposeAvsattning({
    skattemassigtResultatBeforeAvsattning: taxableBeforeAvsattning,
    fiscalYear,
    rate: ruleset.periodiseringsfond_rate,
  })
  if (avsattning) {
    proposals.push(avsattning)
    projected.applyLines(avsattning.lines)
  }

  const bolagsskatt = await calculateBolagsskatt(supabase, companyId, fiscalPeriodId, {
    ...projectedTaxInput(projected),
    taxRate: ruleset.corporate_tax_rate,
    manualAdjustments: adjustments,
  })
  if (bolagsskatt) {
    proposals.push(bolagsskatt)
    if (bolagsskatt.lines.length > 0) projected.applyLines(bolagsskatt.lines)
  }

  // K3 29.37: legal entities carry untaxed reserves gross. No extra 2240 entry.
  return {
    entityType,
    fiscalPeriod: period,
    netResultBefore: resultBeforeTax,
    rulesetVersion: ruleset.version,
    proposals,
  }
}
