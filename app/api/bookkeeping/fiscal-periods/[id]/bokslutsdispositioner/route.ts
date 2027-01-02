import { getCompanyEntityType } from '@/lib/company/entity-type'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponse, errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { validateBody } from '@/lib/api/validate'
import { calculateBolagsskatt, taxBasis, type BolagsskattInput } from '@/lib/bokslut/tax-provision/bolagsskatt-calculator'
import { calculateSarskildLoneskatt } from '@/lib/bokslut/tax-provision/sarskild-loneskatt-calculator'
import {
  proposeAvsattning,
  proposeAteforing,
  reversalIssue,
} from '@/lib/bokslut/reserves/periodiseringsfond-service'
import { proposeOveravskrivningar } from '@/lib/bokslut/reserves/overavskrivningar-service'
import {
  buildDispositionsProposal,
} from '@/lib/bokslut/dispositions-proposal-builder'
import { projectedBasis, projectedTaxContext } from '@/lib/bokslut/tax-provision/reconciliation'
import type { TaxContext } from '@/lib/reports/ink2/tax-basis'
import { currentTax } from '@/lib/reports/ink2/tax-review'
import type { ProposedDisposition } from '@/lib/bokslut/types'
import { requireYearEndAccess, yearEndAccessDeniedResponse } from '@/lib/year-end/access'
import { createServiceClient } from '@/lib/supabase/server'
import {
  getYearEndRuleset,
  listStagedYearEndAdjustments,
  stageYearEndAdjustments,
  type StageYearEndAdjustmentInput,
  type YearEndRuleset,
} from '@/lib/core/bookkeeping/year-end-staging'
import {
  buildProjectedLedger,
  type ProjectedLedger,
} from '@/lib/core/bookkeeping/projected-ledger'

/**
 * Canonical bokslut order. Each calculator re-reads the trial balance to
 * derive its base, so earlier items must post before later items see their
 * effect: återföring → överavskrivningar → SLP → avsättning → bolagsskatt.
 * The POST handler enforces this order regardless of how the client sends
 * its items array, so the avsättning 25 % cap can never be evaluated
 * against a stale (pre-återföring) net result.
 */
const DISPOSITION_ORDER: Record<string, number> = {
  periodiseringsfond_ateforing: 0,
  overavskrivningar: 1,
  periodiseringsfond_avsattning: 3,
  sarskild_loneskatt: 2,
  bolagsskatt: 4,
}

// ============================================================
// GET — return proposal snapshot with defaults
// ============================================================
export const GET = withRouteContext(
  'period.bokslutsdispositioner_preview',
  async (_request, ctx, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params
    const { user, supabase, companyId, log, requestId } = ctx
    const opLog = log.child({ periodId: id })

    try {
      const access = await requireYearEndAccess(supabase, companyId, user.id, id, {
        operation: 'period.bokslutsdispositioner_preview',
        requestId,
      })
      if (!access.allowed) return yearEndAccessDeniedResponse('year_end.projects', access.reason)
      const [data, stagedAdjustments, history] = await Promise.all([
        buildDispositionsProposal(supabase, companyId, id),
        listStagedYearEndAdjustments(supabase, companyId, id),
        supabase
          .from('year_end_staged_adjustments')
          .select('id', { count: 'exact', head: true })
          .eq('company_id', companyId)
          .eq('fiscal_period_id', id)
          .eq('adjustment_group', 'disposition'),
      ])
      if (history.error) throw new Error(history.error.message)
      return NextResponse.json({
        data: {
          ...data,
          groupTouched: (history.count ?? 0) > 0,
          stagedAdjustments: stagedAdjustments.filter(
            (adjustment) => adjustment.adjustment_group === 'disposition',
          ),
        },
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      if (/not found/i.test(message)) {
        return errorResponseFromCode('PERIOD_NOT_FOUND', opLog, { requestId })
      }
      opLog.error('bokslutsdispositioner preview failed', err as Error)
      return errorResponse(err, opLog, { requestId })
    }
  },
  { allowRequestedCompany: true },
)

// ============================================================
// POST — commit a list of dispositions chosen by the user
// ============================================================
const ItemSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('bolagsskatt'),
    manualAdjustments: z
      .object({
        nonDeductibleExpenses: z.number().optional(),
        nonTaxableIncome: z.number().optional(),
        schablonintaktPeriodiseringsfond: z.number().optional(),
        other: z.number().optional(),
      })
      .optional(),
  }),
  z.object({
    kind: z.literal('sarskild_loneskatt'),
    manualAdjustment: z.number().optional(),
  }),
  z.object({
    kind: z.literal('periodiseringsfond_avsattning'),
    desiredAmount: z.number().optional(),
  }),
  z.object({
    kind: z.literal('periodiseringsfond_ateforing'),
    returns: z.record(z.string(), z.number()).default({}),
  }),
  z.object({
    kind: z.literal('overavskrivningar'),
    additionalAmount: z.number(),
    /** Asset category for BAS account selection — defaults to maskiner &
     *  inventarier (8853/2153), the dominant K2 case. */
    category: z
      .enum(['machinery_equipment', 'building', 'immaterial', 'group'])
      .optional(),
  }),
])

const PostBodySchema = z.object({
  items: z.array(ItemSchema),
  expectedAmounts: z.record(z.string(), z.number()).optional(),
}).superRefine(({ items }, ctx) => {
  const kinds = new Set<string>()
  for (const [index, item] of items.entries()) {
    if (kinds.has(item.kind)) {
      ctx.addIssue({
        code: 'custom',
        path: ['items', index, 'kind'],
        message: `Dispositionstypen ${item.kind} får bara förekomma en gång i batchen.`,
      })
    }
    kinds.add(item.kind)
  }
})

export const POST = withRouteContext(
  'period.bokslutsdispositioner_post',
  async (request, ctx, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params
    const { user, supabase, companyId, log, requestId } = ctx
    const opLog = log.child({ periodId: id })

    const validation = await validateBody(request, PostBodySchema)
    if (!validation.success) return validation.response

    try {
      const access = await requireYearEndAccess(supabase, companyId, user.id, id, {
        operation: 'period.bokslutsdispositioner_post',
        requestId,
        requireWrite: true,
      })
      if (!access.allowed) return yearEndAccessDeniedResponse('year_end.projects', access.reason)
      if (await getCompanyEntityType(supabase, companyId) !== 'aktiebolag') {
        return NextResponse.json({error:'Dessa bokslutsdispositioner gäller aktiebolag.'}, {status:422})
      }
      const serviceDb = createServiceClient()

      const { data: period, error: periodError } = await supabase
        .from('fiscal_periods')
        .select('id, name, period_start, period_end, is_closed, locked_at, closing_entry_id')
        .eq('id', id)
        .eq('company_id', companyId)
        .single()
      if (periodError || !period) {
        return errorResponseFromCode('PERIOD_NOT_FOUND', opLog, { requestId })
      }
      if (period.is_closed || period.closing_entry_id || period.locked_at) {
        return errorResponseFromCode('PERIOD_LOCKED', opLog, { requestId })
      }

      const fiscalYear = parseInt(period.period_end.slice(0, 4), 10)
      const ruleset = await getYearEndRuleset(supabase, fiscalYear)
      const projected = await buildProjectedLedger(supabase, companyId, id, {
        excludeGroups: ['disposition'],
      })

      const { context } = await projectedTaxContext(supabase, companyId, id, period, ruleset.schablonintakt_rate)
      const existing = context.funds

      // Process items in canonical bokslut order regardless of client array
      // ordering — each computation pulls the current income statement, so
      // återföring must post before avsättning sees its cap base; över-
      // avskrivningar must post before bolagsskatt; SLP reduces the avsättning cap.
      const sortedItems = [...validation.data.items].sort(
        (a, b) => DISPOSITION_ORDER[a.kind] - DISPOSITION_ORDER[b.kind],
      )

      const kinds = new Set(sortedItems.map(item => item.kind))
      const reversal = sortedItems.find(item => item.kind === 'periodiseringsfond_ateforing')
      if (reversal || kinds.has('periodiseringsfond_avsattning') || kinds.has('bolagsskatt')) {
        const issue = reversalIssue(existing, reversal?.returns)
        if (issue) return NextResponse.json({error:issue}, {status:422})
      }
      const tax = sortedItems.find(item => item.kind === 'bolagsskatt')
      if (!kinds.has('sarskild_loneskatt') &&
          (kinds.has('periodiseringsfond_avsattning') || kinds.has('bolagsskatt'))) {
        const slp = await calculateSarskildLoneskatt(supabase, companyId, id, {
          pensionCostsBooked: projected.debitMovementInRange('7410', '7419'),
          slpAlreadyBooked: projected.debitMovementInRange('7533', '7533'),
          rate: ruleset.slp_rate,
        })
        if (slp) {
          return NextResponse.json({
            error: !slp.lines.length ? slp.warnings.join(' ') : 'Hantera särskild löneskatt före fondavsättning och bolagsskatt.',
          }, { status: 422 })
        }
      }

      const stagedItems: StageYearEndAdjustmentInput[] = []
      const recalculated: Record<string,number> = {}
      for (const item of sortedItems) {
        const proposal = await computeProposal(
          item,
          supabase,
          companyId,
          id,
          fiscalYear,
          ruleset,
          projected,
          context,
          tax?.manualAdjustments,
        )
        recalculated[item.kind] = proposal?.amount ?? 0
        if (!proposal) continue
        if (proposal.kind === 'sarskild_loneskatt' && !proposal.lines.length) {
          return NextResponse.json({ error: proposal.warnings.join(' ') }, { status: 422 })
        }
        if (proposal.lines.length < 2 || proposal.amount <= 0) continue

        stagedItems.push({
          stable_key: proposal.kind,
          adjustment_kind: proposal.kind,
          description: `Bokslutsdisposition: ${proposal.label}`,
          entry_date: period.period_end,
          journal_lines: proposal.lines,
          calculation_payload: { request: item, proposal, tax_year: fiscalYear },
          ruleset_version: ruleset.version,
        })
        projected.applyLines(proposal.lines)
      }

      const final = projectedBasis(projected, context)
      if (sortedItems.length && final.review.problems.length) {
        return NextResponse.json({error: final.review.problems.join(' ')}, {status:422})
      }
      const expected = validation.data.expectedAmounts
      if (expected && sortedItems.some(item => expected[item.kind] !== recalculated[item.kind])) {
        return NextResponse.json({
          error: 'Beloppen ändrades när dina val räknades om. Kontrollera dem före sparande.',
          recalculated,
        }, {status:409})
      }
      if (tax && expected && currentTax(final.taxable, ruleset.corporate_tax_rate) !== final.bookedTax) {
        return NextResponse.json({
          error: 'Stäm av 8910 mot beräknad skatt och de valda dispositionerna innan du sparar.',
        }, {status:422})
      }
      const staged = await stageYearEndAdjustments(
        serviceDb,
        companyId,
        id,
        user.id,
        'disposition',
        stagedItems,
      )
      return NextResponse.json({ data: { staged, ruleset } })
    } catch (err) {
      opLog.error('bokslutsdispositioner post failed', err as Error)
      return errorResponse(err, opLog, { requestId })
    }
  },
  { allowRequestedCompany: true, requireWrite: true },
)

type PostItem = z.infer<typeof ItemSchema>

async function computeProposal(
  item: PostItem,
  supabase: Parameters<typeof calculateBolagsskatt>[0],
  companyId: string,
  fiscalPeriodId: string,
  fiscalYear: number,
  ruleset: YearEndRuleset,
  projected: ProjectedLedger,
  context: TaxContext,
  manualAdjustments?: BolagsskattInput['manualAdjustments'],
): Promise<ProposedDisposition | null> {
  const basis = projectedBasis(projected, context)
  const adjustments = { ...basis.manualAdjustments, ...manualAdjustments }
  switch (item.kind) {
    case 'bolagsskatt':
      return calculateBolagsskatt(supabase, companyId, fiscalPeriodId, {
        resultBeforeTax: basis.resultBeforeTax,
        taxAlreadyBooked: basis.bookedTax,
        taxRate: ruleset.corporate_tax_rate,
        manualAdjustments: adjustments,
      })
    case 'sarskild_loneskatt':
      return calculateSarskildLoneskatt(supabase, companyId, fiscalPeriodId, {
        manualAdjustment: item.manualAdjustment,
        pensionCostsBooked: projected.debitMovementInRange('7410', '7419'),
        slpAlreadyBooked: projected.debitMovementInRange('7533', '7533'),
        rate: ruleset.slp_rate,
      })
    case 'periodiseringsfond_avsattning': {
      // Re-derive the cap base from current state so the user can't sneak in
      // a higher desiredAmount than 25 % of actual skattemässigt resultat.
      const base = taxBasis(basis.resultBeforeTax, adjustments).taxableResult + basis.alreadyReserved
      return proposeAvsattning({
        skattemassigtResultatBeforeAvsattning: base,
        alreadyReserved: basis.alreadyReserved,
        desiredAmount: item.desiredAmount,
        fiscalYear,
        rate: ruleset.periodiseringsfond_rate,
      })
    }
    case 'periodiseringsfond_ateforing': {
      const result = proposeAteforing(context.funds, {
        returns: item.returns,
        schablonintaktRate: ruleset.schablonintakt_rate,
      })
      // Combine multiple cohort reversals into a single voucher with multiple
      // lines so we don't blow up voucher numbering — but each fond is its own
      // line pair already. Build a merged ProposedDisposition.
      if (result.proposals.length === 0) return null
      return mergeAteforingProposals(result.proposals)
    }
    case 'overavskrivningar':
      return proposeOveravskrivningar({
        additionalAmount: item.additionalAmount,
        category: item.category,
      })
  }
}

function mergeAteforingProposals(proposals: ProposedDisposition[]): ProposedDisposition {
  const lines = proposals.flatMap((p) => p.lines)
  const totalAmount = proposals.reduce((sum, p) => sum + p.amount, 0)
  const warnings = proposals.flatMap((p) => p.warnings)
  return {
    kind: 'periodiseringsfond_ateforing',
    label: 'Återföring periodiseringsfond',
    description: proposals.map((p) => p.label).join(', '),
    amount: totalAmount,
    lines,
    warnings,
  }
}
