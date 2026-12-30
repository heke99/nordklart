import type { RouteContext } from '@/lib/api/with-route-context'
import { errorResponseFromCode } from '@/lib/errors/get-structured-error'

class ListReadUnavailable extends Error {}

// Inspect the SDK response before countedRows reduces errors to their
// message. A database exception may contain the same text as a socket error.
export async function readListPage<T extends {
  status: number
  error: { code: string; message: string } | null
}>(query: PromiseLike<T>): Promise<T> {
  const result = await query
  const { status, error } = result
  if (error && (
    [502, 503, 504, 520].includes(status) ||
    (status === 0 && !error.code && /^(TypeError|FetchError): (fetch failed|terminated)$/.test(error.message))
  )) {
    throw new ListReadUnavailable(status ? `Upstream HTTP ${status}` : 'List transport interrupted')
  }
  return result
}

export function listUnavailableResponse(error: unknown, { log, requestId }: RouteContext) {
  if (!(error instanceof ListReadUnavailable)) return null
  const response = errorResponseFromCode('DATABASE_QUERY_FAILED', log, {
    requestId, status: 503, reason: error.message,
  })
  response.headers.set('Retry-After', '5')
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}
