import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ensureInitialized } from '@/lib/init'
import { withRouteContext, type RouteContext } from '@/lib/api/with-route-context'
import { validateBody } from '@/lib/api/validate'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { createServiceClient } from '@/lib/supabase/server'
import { requireYearEndAccess, yearEndAccessDeniedResponse } from '@/lib/year-end/access'

ensureInitialized()

type PeriodParams = { params: Promise<{ id: string }> }
const proposal = z.object({
  // The RPC only proposes a nonzero numeric(18,2). Keep exact öre even
  // above the largest integer JavaScript can represent safely.
  amount: z.string().regex(/^-?\d{1,16}\.\d{2}$/).regex(/[1-9]/),
  date: z.string().date(),
})
const confirmation = proposal.strict()
const receipt = z.object({ entry_id: z.string().uuid() })
const domainErrors = new Set([
  'PRIOR_RESULT_UNAVAILABLE', 'PRIOR_RESULT_REVIEW', 'PRIOR_RESULT_CHANGED', 'PRIOR_RESULT_DENIED',
])

async function priorResult(ctx: RouteContext, id: string, request: Request | null) {
  const { companyId, user, requestId, log } = ctx
  if (!z.string().uuid().safeParse(id).success) return errorResponseFromCode('VALIDATION_ERROR', log, { requestId })

  const service = createServiceClient()
  const access = await requireYearEndAccess(service, companyId, user.id, id, {
    operation: request ? 'period.year_end_prior_result_write' : 'period.year_end_prior_result_read',
    requestId,
    requireWrite: true,
  })
  if (!access.allowed) {
    if (access.reason === 'unauthorized') return errorResponseFromCode('PRIOR_RESULT_DENIED', log, { requestId })
    return yearEndAccessDeniedResponse('year_end.projects', access.reason)
  }

  // Only POST can supply the confirmation pair. GET never accepts amounts
  // or dates from query parameters, even when both are present.
  const body = request ? await validateBody(request, confirmation) : null
  if (body && !body.success) {
    return errorResponseFromCode('VALIDATION_ERROR', log, {
      requestId,
      messageSv: 'Bekräfta förslagets belopp med två decimaler och bokföringsdatum i formatet ÅÅÅÅ-MM-DD.',
    })
  }
  const { data, error } = await service.rpc('year_end_prior_result', {
    p_company_id: companyId,
    p_fiscal_period_id: id,
    p_user_id: user.id,
    p_confirm_amount: body?.data.amount ?? null,
    p_confirm_date: body?.data.date ?? null,
  })
  if (error?.message === 'YE_PERMISSION_DENIED') return errorResponseFromCode('PRIOR_RESULT_DENIED', log, { requestId })
  if (error && domainErrors.has(error.message)) return errorResponseFromCode(error.message, log, { requestId })

  const result = (request ? receipt : proposal).safeParse(data)
  if (error || !result.success) {
    return errorResponseFromCode('INTERNAL_ERROR', log, {
      requestId,
      messageSv: request
        ? 'Det gick inte att bekräfta omföringen. Kontrollera verifikationerna för konto 2099 innan du försöker igen.'
        : 'Det gick inte att hämta föregående års resultat. Försök igen senare.',
    })
  }
  return NextResponse.json({ data: result.data }, {
    status: request ? 201 : 200,
    headers: { 'Cache-Control': 'private, no-store' },
  })
}

export const GET = withRouteContext<PeriodParams>(
  'period.year_end_prior_result_read',
  async (_request, ctx, { params }) => priorResult(ctx, (await params).id, null),
  { allowRequestedCompany: true, requireWrite: true },
)

export const POST = withRouteContext<PeriodParams>(
  'period.year_end_prior_result_write',
  async (request, ctx, { params }) => priorResult(ctx, (await params).id, request),
  { allowRequestedCompany: true, requireWrite: true },
)
