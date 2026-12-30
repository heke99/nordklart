import { z } from 'zod'
import { requireAuth } from '@/lib/auth/require-auth'
import { CompanyAccessDenied, setActiveCompany } from '@/lib/company/context'

const selection = z.object({ companyId: z.string().uuid() }).strict()
const headers = { 'Cache-Control': 'private, no-store' }

// Keep this under /agency so the same session and onboarding checks run
// as on the list. A route handler can set cookies without rendering that list.
export async function POST(request: Request) {
  const site = request.headers.get('sec-fetch-site')
  const sameOrigin = site === null
    ? request.headers.get('origin') === new URL(request.url).origin
    : site === 'same-origin'
  if (!sameOrigin ||
      request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return new Response(null, { status: 403, headers })
  }

  const auth = await requireAuth()
  if (auth.error) return auth.error
  const body = selection.safeParse(await request.json().catch(() => null))
  if (!body.success) return new Response(null, { status: 400, headers })

  const { companyId } = body.data
  try {
    await setActiveCompany(auth.supabase, auth.user.id, companyId)
    return Response.json({ companyId }, { headers })
  } catch (error) {
    return Response.json(
      { code: error instanceof CompanyAccessDenied ? 'company_denied' : 'switch_failed' },
      { status: error instanceof CompanyAccessDenied ? 403 : 503, headers },
    )
  }
}
