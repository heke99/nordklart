const ACTIVE = new Set([
  'created', 'validating', 'locking', 'posting_adjustments', 'posting_closing_entry',
  'creating_next_period', 'creating_opening_balance', 'verifying_continuity',
  'closing_period', 'committing', 'closing', 'reopening',
])

/** Runs are newest first. Historical attempts must not restart polling. */
export function latestRunIsActive(runs: { status: string }[]) {
  return ACTIVE.has(runs[0]?.status)
}

/** A read returns true only for active work. Never overlap reads. */
export function watchYearEndRuns(
  read: (signal: AbortSignal) => Promise<boolean>,
  tab: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> = document,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let current: AbortController | undefined
  const stop = () => {
    clearTimeout(timer)
    current?.abort()
  }
  const load = async () => {
    if (tab.hidden) return
    const request = new AbortController()
    current = request
    const active = await read(request.signal)
    if (active && !request.signal.aborted && !tab.hidden) timer = setTimeout(load, 2000)
  }
  const resume = () => {
    stop()
    if (!tab.hidden) timer = setTimeout(load, 0)
  }
  tab.addEventListener('visibilitychange', resume)
  resume()
  return () => {
    stop()
    tab.removeEventListener('visibilitychange', resume)
  }
}
