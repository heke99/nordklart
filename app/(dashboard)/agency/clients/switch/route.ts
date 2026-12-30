import { z } from 'zod'
import { requireAuth } from '@/lib/auth/require-auth'
import { CompanyAccessDenied, setActiveCompany, type CompanySwitchStep } from '@/lib/company/context'
import { createLogger } from '@/lib/logger'

const selection = z.object({ companyId: z.string().uuid() }).strict()
const headers = { 'Cache-Control': 'private, no-store' }
const log = createLogger('agency-client-switch')
const slowMs = 3000
type Stage = 'input' | 'auth' | CompanySwitchStep | 'response'

// Never expose a raw code, message or cause in the switch log. SQLSTATE
// 57014 includes explicit cancellations, not just statement timeouts.
const failureCodes = {
  PGRST000: 'postgrest_connection', PGRST001: 'postgrest_connection', PGRST002: 'postgrest_connection',
  PGRST003: 'postgrest_pool_timeout', PGRST116: 'postgrest_row_count',
  PGRST200: 'postgrest_schema', PGRST202: 'postgrest_schema', PGRST204: 'postgrest_schema', PGRST205: 'postgrest_schema',
  '57014': 'sql_cancelled', '53300': 'sql_connection_limit', '55P03': 'sql_lock',
  '40001': 'sql_serialization', '40P01': 'sql_deadlock', '42501': 'sql_permission',
  '23505': 'sql_unique', '23502': 'sql_constraint', '23503': 'sql_constraint', '23514': 'sql_constraint',
  '08001': 'sql_connection', '08003': 'sql_connection', '08006': 'sql_connection',
  '57P01': 'sql_connection', '57P02': 'sql_connection', '57P03': 'sql_connection',
  ABORT_ERR: 'aborted', ETIMEDOUT: 'timeout', UND_ERR_CONNECT_TIMEOUT: 'timeout',
  UND_ERR_HEADERS_TIMEOUT: 'timeout', UND_ERR_BODY_TIMEOUT: 'timeout',
  ECONNRESET: 'transport', ECONNREFUSED: 'transport', EPIPE: 'transport', UND_ERR_SOCKET: 'transport',
} as const
type FailureCategory = (typeof failureCodes)[keyof typeof failureCodes] | 'auth_response' | 'unknown'

function classifyFailure(error: unknown): FailureCategory {
  try {
    // Node fetch may put the transport code on the immediate cause.
    for (let depth = 0; depth < 2 && error && typeof error === 'object'; depth++) {
      const failure = error as { code?: unknown; name?: unknown; message?: unknown; cause?: unknown }
      const code = failure.code
      if (typeof code === 'string' && Object.hasOwn(failureCodes, code)) return failureCodes[code as keyof typeof failureCodes]
      if (failure.name === 'TimeoutError') return 'timeout'
      if (failure.name === 'AbortError') return 'aborted'
      // postgrest-js flattens fetch failures and clears their code.
      if (code === '' && typeof failure.message === 'string') {
        if (failure.message === 'TypeError: fetch failed') return 'transport'
        if (failure.message.startsWith('TimeoutError: ')) return 'timeout'
        if (failure.message.startsWith('AbortError: ')) return 'aborted'
      }
      error = failure.cause
    }
  } catch {
    // A failing property getter must not change the original response.
  }
  return 'unknown'
}

// Keep all measurements local to this invocation. Server timings stop when
// the Response is assembled. They cannot establish delivery to the browser.
function measureSwitch(signal: AbortSignal) {
  const requestId = `req_${crypto.randomUUID()}`
  const started = performance.now()
  let entered = started
  let stage: Stage = 'input'
  let preferenceSaved: boolean | null = false
  let reported = false
  const times: Partial<Record<Stage, number>> = {}

  function enter(next: Stage) {
    const now = performance.now()
    times[stage] = (times[stage] ?? 0) + now - entered
    stage = next
    entered = now
    if (next === 'save') preferenceSaved = null
    if (next === 'cookie') preferenceSaved = true
  }

  function report(phase: 'slow' | 'aborted' | 'finished', status: number | null, at: Stage, category?: FailureCategory) {
    const now = performance.now()
    const elapsed = (key: Stage) => {
      const ms = key === stage ? (times[key] ?? 0) + now - entered : times[key]
      return ms == null ? null : Math.round(ms)
    }
    reported = true
    try {
      // Only server-generated identifiers, fixed categories and timings.
      // Never pass a request, user, selected company or caught error here.
      log.warn('Agency client switch', {
        requestId, phase, stage: at, status, preferenceSaved,
        ...(status === 503 && { failureCategory: category ?? 'unknown' }),
        durationMs: Math.round(now - started), inputMs: elapsed('input'), authMs: elapsed('auth'),
        companyMs: elapsed('company'), saveMs: elapsed('save'), cookieMs: elapsed('cookie'),
        responseMs: elapsed('response'),
      })
    } catch {
      // Reporting must not turn a committed selection into a failed request.
    }
  }

  const timer = setTimeout(() => report('slow', null, stage), slowMs)
  const aborted = () => report('aborted', null, stage)
  if (signal.aborted) aborted()
  else signal.addEventListener('abort', aborted, { once: true })

  function respond(build: () => Response, category?: FailureCategory) {
    const previous = stage
    enter('response')
    const result = build()
    result.headers.set('X-Request-Id', requestId)
    if (!result.ok || reported || performance.now() - started >= slowMs) {
      report('finished', result.status, result.ok ? 'response' : previous, category)
    }
    return result
  }

  function dispose() {
    clearTimeout(timer)
    signal.removeEventListener('abort', aborted)
  }

  return { enter, respond, dispose }
}

// Keep this under /agency so the same session and onboarding checks run
// as on the list. A route handler can set cookies without rendering that list.
export async function POST(request: Request) {
  const { enter, respond, dispose } = measureSwitch(request.signal)
  try {
    const site = request.headers.get('sec-fetch-site')
    const sameOrigin = site === null
      ? request.headers.get('origin') === new URL(request.url).origin
      : site === 'same-origin'
    if (!sameOrigin ||
        request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
      return respond(() => new Response(null, { status: 403, headers }))
    }

    request.signal.throwIfAborted()
    enter('auth')
    const auth = await requireAuth()
    if (auth.error) return respond(() => auth.error, 'auth_response')
    request.signal.throwIfAborted()
    enter('input')
    const body = selection.safeParse(await request.json().catch(() => null))
    if (!body.success) return respond(() => new Response(null, { status: 400, headers }))

    const { companyId } = body.data
    await setActiveCompany(auth.supabase, auth.user.id, companyId, enter, request.signal)
    return respond(() => Response.json({ companyId }, { headers }))
  } catch (error) {
    const denied = error instanceof CompanyAccessDenied
    return respond(() => Response.json(
      { code: denied ? 'company_denied' : 'switch_failed' },
      { status: denied ? 403 : 503, headers },
    ), denied ? undefined : classifyFailure(error))
  } finally {
    dispose()
  }
}
