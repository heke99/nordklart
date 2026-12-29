import { afterEach, expect, it, vi } from 'vitest'
import { latestRunIsActive, watchYearEndRuns } from '../run-monitor'

afterEach(() => { vi.useRealTimers() })

it.each(['closed', 'failed', 'recovery_required', 'superseded', 'reopened', 'open'])(
  'E5 stops at %s despite stale older attempts', status => {
    expect(latestRunIsActive([{ status }, { status: 'locking' }])).toBe(false)
  },
)

it('E5 polls only visible active work and stops after completion', async () => {
  vi.useFakeTimers()
  const tab = Object.assign(new EventTarget(), { hidden: false })
  const read = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValue(false)
  const stop = watchYearEndRuns(read, tab)
  await vi.advanceTimersByTimeAsync(2000)
  expect(read).toHaveBeenCalledTimes(2)
  tab.hidden = true
  tab.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(7000)
  expect(read).toHaveBeenCalledTimes(2)
  tab.hidden = false
  tab.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(7000)
  expect(read).toHaveBeenCalledTimes(3)
  stop()
  tab.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(3000)
  expect(read).toHaveBeenCalledTimes(3)
})

it('E5 never overlaps slow requests and cancels abandoned reads', async () => {
  vi.useFakeTimers()
  const tab = Object.assign(new EventTarget(), { hidden: false })
  const read = vi.fn((_signal: AbortSignal) => new Promise<boolean>(() => {}))
  const stop = watchYearEndRuns(read, tab)
  await vi.advanceTimersByTimeAsync(8000)
  expect(read).toHaveBeenCalledOnce()
  stop()
  expect(read.mock.calls[0][0].aborted).toBe(true)
})
