import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ensureInitialized } from '@/lib/init'
import { withRouteContext } from '@/lib/api/with-route-context'
import { validateBody } from '@/lib/api/validate'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { requireYearEndAccess, yearEndAccessDeniedResponse } from '@/lib/year-end/access'
import { createServiceClient } from '@/lib/supabase/server'
import {
  INVENTORY_CHANGE_ACCOUNTS,
  InventoryValuationError,
  valueInventoryBatch,
} from '@/lib/bokslut/inventory/inventory-valuation'
import {
  bookInventoryAdjustment,
  InventoryAdjustmentError,
  loadInventorySnapshot,
} from '@/lib/bokslut/inventory/book-inventory-adjustment'

ensureInitialized()

/**
 * Lagerinventering for fiscal year `[id]`. GET: booked balance of each
 * inventory account at the balance date. POST: book the lagerförändring that
 * brings each counted account to its value (IL 17 kap. 3–4 §§), as one
 * voucher dated the balance date. Re-posting the same count is a no-op, and
 * two concurrent counts cannot both post (commit_inventory_adjustment).
 */

const GroupSchema = z.object({
  cost: z.number().nonnegative(),
  net_realizable_value: z.number().nonnegative().nullable().optional(),
})
const CountSchema = GroupSchema.extend({
  account: z.enum(Object.keys(INVENTORY_CHANGE_ACCOUNTS) as [string, ...string[]]),
  additional_groups: z.array(GroupSchema).max(500).optional(),
  method: z.enum(['lowest_value', 'alternative_97']).default('lowest_value'),
})

const BodySchema = z.object({
  expected_version: z.guid(),
  complete_eligible_inventory: z.boolean().optional(),
  counts: z.array(CountSchema).min(1).max(Object.keys(INVENTORY_CHANGE_ACCOUNTS).length),
})

async function loadPeriod(supabase: ReturnType<typeof createServiceClient>, companyId: string, id: string) {
  const { data, error } = await supabase
    .from('fiscal_periods')
    .select('id, period_end, is_closed, locked_at')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()
  if (error) throw error
  return data as { id: string; period_end: string; is_closed: boolean; locked_at: string | null } | null
}

export const GET = withRouteContext<{ params: Promise<{ id: string }> }>(
  'period.year_end_inventory_read',
  async (_request, ctx, { params }) => {
    const { id } = await params
    const service = createServiceClient()
    const access = await requireYearEndAccess(service, ctx.companyId, ctx.user.id, id, {
      operation: 'period.year_end_inventory_read',
      requestId: ctx.requestId,
    })
    if (!access.allowed) return yearEndAccessDeniedResponse('year_end.projects', access.reason)
    const period = await loadPeriod(ctx.supabase, ctx.companyId, id)
    if (!period) return errorResponseFromCode('FISCAL_PERIOD_NOT_FOUND', ctx.log, { requestId: ctx.requestId })
    const snapshot = await loadInventorySnapshot(service, ctx.companyId, id)
    return NextResponse.json({
      data: {
        balance_date: snapshot.balance_date,
        version: snapshot.version,
        accounts: Object.entries(INVENTORY_CHANGE_ACCOUNTS).map(([account, meta]) => ({
          account,
          label: meta.label,
          change_account: meta.changeAccount,
          booked_balance: snapshot.balances[account] ?? 0,
        })),
      },
    })
  },
  { allowRequestedCompany: true },
)

export const POST = withRouteContext<{ params: Promise<{ id: string }> }>(
  'period.year_end_inventory',
  async (request, ctx, { params }) => {
    const { id } = await params
    const service = createServiceClient()
    const access = await requireYearEndAccess(service, ctx.companyId, ctx.user.id, id, {
      operation: 'period.year_end_inventory',
      requestId: ctx.requestId,
      requireWrite: true,
    })
    if (!access.allowed) return yearEndAccessDeniedResponse('year_end.projects', access.reason)
    const validation = await validateBody(request, BodySchema)
    if (!validation.success) return validation.response

    const period = await loadPeriod(ctx.supabase, ctx.companyId, id)
    if (!period) return errorResponseFromCode('FISCAL_PERIOD_NOT_FOUND', ctx.log, { requestId: ctx.requestId })
    if (period.is_closed || period.locked_at) {
      return errorResponseFromCode('PERIOD_LOCKED', ctx.log, { requestId: ctx.requestId })
    }

    const accounts = validation.data.counts.map((c) => c.account)
    if (new Set(accounts).size !== accounts.length) {
      return errorResponseFromCode('VALIDATION_ERROR', ctx.log, {
        requestId: ctx.requestId,
        messageSv: 'Varje lagerkonto får bara förekomma en gång.',
        messageEn: 'Each inventory account may appear only once.',
      })
    }

    try {
      const alternative97 = validation.data.counts.some((c) => c.method === 'alternative_97')
      if (alternative97 && !validation.data.complete_eligible_inventory) {
        throw new InventoryValuationError('Bekräfta att hela varulagret ingår och att inga undantagna tillgångar omfattas.')
      }
      const valuations = valueInventoryBatch(validation.data.counts.map((c) => ({
        account: c.account,
        cost: c.cost,
        netRealizableValue: c.net_realizable_value,
        additionalGroups: c.additional_groups?.map((g) => ({ cost: g.cost, netRealizableValue: g.net_realizable_value })),
        method: c.method,
      })))
      const entry = await bookInventoryAdjustment(
        {
          supabase: ctx.supabase,
          service,
          companyId: ctx.companyId,
          userId: ctx.user.id,
          fiscalPeriodId: id,
          balanceDate: period.period_end,
          expectedVersion: validation.data.expected_version,
          alternative97,
        },
        valuations,
      )
      return NextResponse.json({ data: { journal_entry: entry, valuations } }, { status: entry ? 201 : 200 })
    } catch (error) {
      if (error instanceof InventoryValuationError) {
        return errorResponseFromCode('VALIDATION_ERROR', ctx.log, { requestId: ctx.requestId, messageSv: error.message })
      }
      if (error instanceof InventoryAdjustmentError) {
        return errorResponseFromCode(error.code, ctx.log, { requestId: ctx.requestId, reason: error.details })
      }
      throw error
    }
  },
  { allowRequestedCompany: true, requireWrite: true },
)
