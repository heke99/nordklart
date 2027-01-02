import { afterEach, expect, it, vi } from 'vitest'
import { SieDownloadButton } from '../SieDownloadButton'

const busy = vi.fn()
const error = vi.fn()
let unmount: () => void
vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof import('react')>(),
  useEffect(effect: () => () => void) { unmount = effect() },
  useRef: () => ({ current: null }),
  useState: (initial: unknown) => [initial, initial === false ? busy : error],
}))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/components/ui/button', () => ({ Button: 'button' }))

afterEach(() => {
  unmount()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function mount(excludeClosing = true) {
  vi.useFakeTimers()
  const fetch = vi.fn<typeof globalThis.fetch>()
  vi.stubGlobal('fetch', fetch)
  const link = { click: vi.fn(), href: '', download: '' }
  vi.stubGlobal('document', { createElement: () => link })
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:export')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const button = SieDownloadButton({ periodId: 'period', excludeClosing, disabled: false })
  const click = button.props.children[0].props.onClick as () => Promise<void>
  return { fetch, link, click }
}

it.each([
  [{ code: 'CONFLICT' }, 'export_sie_failed'],
  [{ error: { code: 'CONFLICT' } }, 'export_sie_failed'],
  [{ code: 'SIE_EXPORT_CHANGED' }, 'export_sie_changed'],
  [{ error: { code: 'SIE_EXPORT_CHANGED' } }, 'export_sie_changed'],
  [{}, 'export_sie_changed'],
])('F17 distinguishes the SIE conflict from other 409 errors (%j)', async (body, message) => {
  const { fetch, click, link } = mount()
  fetch.mockResolvedValueOnce(Response.json(body, { status: 409 }))
  await click()
  expect(error).toHaveBeenLastCalledWith(message)
  expect(busy).toHaveBeenLastCalledWith(false)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(link.click).not.toHaveBeenCalled()
})

it('F17 lets the user retry with the same period and closing option, ignoring duplicate clicks', async () => {
  const { fetch, click, link } = mount()
  fetch.mockResolvedValueOnce(Response.json({ code: 'SIE_EXPORT_CHANGED' }, { status: 409 }))
  await click()
  expect(error).toHaveBeenLastCalledWith('export_sie_changed')
  expect(fetch).toHaveBeenCalledTimes(1)
  fetch.mockResolvedValueOnce(new Response('#FORMAT PC8\r\n', { headers: { 'Content-Type': 'application/octet-stream' } }))
  await Promise.all([click(), click()])
  expect(error).toHaveBeenLastCalledWith(null)
  expect(busy).toHaveBeenLastCalledWith(false)
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(
    Array(2).fill('/api/reports/sie-export?period_id=period&exclude_closing=true'),
  )
  expect(link.click).toHaveBeenCalledTimes(1)
  expect(link.download).toBe('export_period.se')
  vi.advanceTimersByTime(30000)
  expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:export')
})

it('F17 discards a late conflict if the user changes the selection during the response', async () => {
  const { fetch, click, link } = mount()
  const response = Response.json({}, { status: 409 })
  vi.spyOn(response, 'json').mockImplementation(async () => {
    unmount()
    return { code: 'SIE_EXPORT_CHANGED' }
  })
  fetch.mockResolvedValueOnce(response)
  await click()
  expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true)
  expect(error.mock.calls).toEqual([[null]])
  expect(link.click).not.toHaveBeenCalled()
})

it('S10 includes the closing voucher when the user clears the exclusion checkbox', async () => {
  const { fetch, click, link } = mount(false)
  fetch.mockResolvedValueOnce(new Response('#FORMAT PC8\r\n', { headers: { 'Content-Type': 'application/octet-stream' } }))
  await click()
  expect(fetch.mock.calls[0][0]).toBe('/api/reports/sie-export?period_id=period&exclude_closing=false')
  expect(link.click).toHaveBeenCalledOnce()
})
