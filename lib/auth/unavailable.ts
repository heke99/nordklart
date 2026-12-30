// A failed user lookup can stop a request without establishing that the
// session expired. Match the same provider responses on pages and APIs.
export function isAuthUnavailable(error?: { name: string; message: string; status?: number } | null) {
  return !!error && (
    error.name === 'AuthRetryableFetchError' ||
    error.status === 429 || (error.status ?? 0) >= 500 ||
    (!error.status && error.message === 'fetch failed')
  )
}
