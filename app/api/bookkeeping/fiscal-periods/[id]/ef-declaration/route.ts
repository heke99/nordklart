import { buildEfPreview } from '@/lib/bokslut/enskild-firma/ef-declaration-preview'
import { efQueryInput } from '@/lib/bokslut/enskild-firma/ef-input'
import { NextResponse } from 'next/server'
import { withRouteContext } from '@/lib/api/with-route-context'
import { errorResponse, errorResponseFromCode } from '@/lib/errors/get-structured-error'
import { generateNEDeclaration } from '@/lib/reports/ne-bilaga/ne-engine'
import { requireYearEndAccess, yearEndAccessDeniedResponse } from '@/lib/year-end/access'

/**
 * GET /api/bookkeeping/fiscal-periods/:id/ef-declaration
 *
 * Backing route for EfDeclarationSection. Returns a production-safe NE preview:
 * R1–R11 from bookkeeping plus blockers until the EF questionnaire/R12–R48
 * data is complete. This prevents a half-finished NE from being presented as
 * a finished declaration while keeping the SIE→preview workflow usable.
 */
export const GET = withRouteContext(
  'tax_declaration.ef_preview',
  async (request, ctx, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params
    const { user, supabase, companyId, log, requestId } = ctx
    const opLog = log.child({ periodId: id })

    try {
      const access = await requireYearEndAccess(supabase, companyId, user.id, id, {
        operation: 'tax_declaration.ef_preview',
        requestId,
      })
      if (!access.allowed) return yearEndAccessDeniedResponse('year_end.projects', access.reason)

      const input = efQueryInput(new URL(request.url).searchParams)
      if (!input) {
        return NextResponse.json({error:'Ogiltiga NE-uppgifter. Kontrollera kategori och ange belopp i hela kronor.'}, {status:400})
      }
      const declaration = await generateNEDeclaration(supabase, companyId, id)
      return NextResponse.json({ data: { ...declaration, ...buildEfPreview(declaration, input) } }, {
        headers: { 'Cache-Control': 'private, no-store' },
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      if (/not found/i.test(message)) return errorResponseFromCode('PERIOD_NOT_FOUND', opLog, { requestId })
      return errorResponse(err, opLog, { requestId })
    }
  },
  { allowRequestedCompany: true },
)
