// A busy server can reuse a keep-alive socket just as its peer closes it.
// Retry only the idempotent user read, never a refresh, mutation or HTTP error.
export const userLookupFetch: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, init)
  } catch (error) {
    const code = error instanceof Error ? (error.cause as { code?: string } | undefined)?.code : null
    if ((code !== 'UND_ERR_SOCKET' && code !== 'ECONNRESET') ||
        typeof input !== 'string' || (init?.method ?? 'GET') !== 'GET' ||
        init?.body || init?.signal?.aborted || !input.split('?')[0].endsWith('/auth/v1/user')) {
      throw error
    }
    // A signal opts out of Next's request memoization for this retry.
    const timeout = AbortSignal.timeout(5000)
    return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout })
  }
}
