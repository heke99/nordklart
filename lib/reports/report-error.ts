/** A REST envelope may contain an object instead of a displayable string. */
export function reportErrorText(error: unknown, fallback: string): string {
  if (typeof error === 'string') return error.trim() || fallback
  if (error && typeof error === 'object') {
    for (const key of ['message_sv', 'message'] as const) {
      const value = (error as Record<string, unknown>)[key]
      if (typeof value === 'string' && value.trim()) return value
    }
  }
  return fallback
}
