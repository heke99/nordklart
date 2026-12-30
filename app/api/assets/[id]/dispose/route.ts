import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withRouteContext } from '@/lib/api/with-route-context'
import { roundOre } from '@/lib/money'
import { AssetInputError, disposalVatError } from '@/lib/bokslut/assets/amounts'
import { errorResponse, errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { validateBody } from '@/lib/api/validate'
import { disposeAsset } from '@/lib/bokslut/assets/asset-service'

const VAT_TREATMENTS = [
  'standard_25',
  'reduced_12',
  'reduced_6',
  'reverse_charge',
  'export',
  'exempt',
] as const

const money = z.number().nonnegative().lt(1e13).refine(n => roundOre(n) === n)

const DisposeAssetSchema = z
  .object({
    disposed_at: z.iso.date(),
    /** Gross proceeds (INCL VAT when applicable). */
    disposed_proceeds: money,
    proceeds_account: z.string().regex(/^\d{4}$/).optional(),
    fiscal_period_id: z.string().uuid(),
    /** Output VAT on the proceeds. Defaults to 0 (sale was momsfri). */
    proceeds_vat: money.optional(),
    /** Required when proceeds_vat > 0 so the engine can resolve a 26xx account. */
    vat_treatment: z.enum(VAT_TREATMENTS).optional(),
    /** Precomputed jämkning amount (ML 8a kap 7 §). Caller supplies; engine
     *  books a 2641 credit + loss-account debit. */
    jamkning_amount: money.optional(),
    /** Audit metadata. */
    jamkning_remaining_months: z.number().int().nonnegative().optional(),
    jamkning_total_months: z.number().int().positive().optional(),
    jamkning_original_input_vat: money.optional(),
    // accumulated_depreciation is intentionally NOT accepted from the client —
    // disposeAsset sums depreciation_schedules server-side so callers cannot
    // inflate the book-value calculation.
  })
  .superRefine((value, ctx) => {
    const message = disposalVatError(value.disposed_proceeds, value.proceeds_vat ?? 0, value.vat_treatment)
    if (message) ctx.addIssue({ code: 'custom', path: ['proceeds_vat'], message })
  })

export const POST = withRouteContext(
  'assets.dispose',
  async (request, ctx, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params
    const { user, supabase, companyId, log, requestId } = ctx
    const validation = await validateBody(request, DisposeAssetSchema)
    if (!validation.success) return validation.response
    try {
      const result = await disposeAsset(supabase, companyId, user.id, id, validation.data)
      return NextResponse.json({ data: result })
    } catch (err) {
      if (err instanceof AssetInputError) {
        return errorResponseFromCode(err.code, log, { requestId, messageSv: err.message })
      }
      return errorResponse(err, log, { requestId })
    }
  },
  { requireWrite: true },
)
