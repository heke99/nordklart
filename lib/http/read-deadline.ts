import { TimeoutError } from './fetch-with-timeout'

/**
 * Bound a read shared by several callers. Abort the underlying transport too,
 * but don't depend on cancellation being honoured before releasing readers.
 * Never use for writes: a timeout cannot tell whether a write committed.
 */
export async function withReadDeadline<T>(
  timeoutMs: number,
  read: (signal: AbortSignal) => PromiseLike<T>,
): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new TimeoutError('Database read timed out'))
      controller.abort()
    }, timeoutMs)
  })
  try {
    return await Promise.race([read(controller.signal), deadline])
  } finally {
    clearTimeout(timer)
  }
}
