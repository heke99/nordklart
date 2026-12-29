import { reportErrorText } from './report-error'
import type { ReportSourceLine } from './source-lines'

type JournalLine = ReportSourceLine & { journal_entry_line_id: string }

/** The expansion loader caches its first result. Only return complete reports. */
async function fetchAllSources(path: string, params: URLSearchParams) {
  const query = new URLSearchParams(params)
  query.delete('cursor')
  const lines: JournalLine[] = []
  let previousId = ''
  let expected: number | undefined
  const invalid = 'Verifikationsrader saknas eller har ändrats. Hämta rapporten på nytt.'
  for (;;) {
    const response = await fetch(path + '?' + query.toString())
    const json = await response.json()
    if (!response.ok) throw new Error(reportErrorText(json.error, 'Kunde inte hämta verifikat'))
    const page = json.data
    if (!Array.isArray(page?.lines) || !Number.isSafeInteger(page.remaining) || page.remaining < 0 ||
        (expected !== undefined && expected !== page.lines.length + page.remaining)) {
      throw new Error(invalid)
    }
    for (const line of page.lines) {
      const id = line?.journal_entry_line_id
      if (typeof id !== 'string' || id <= previousId) throw new Error(invalid)
      previousId = id
      lines.push(line)
    }
    if (page.remaining === 0 && page.next_cursor === null) break
    if (!page.remaining || !page.lines.length || page.next_cursor !== previousId) throw new Error(invalid)
    query.set('cursor', previousId)
    expected = page.remaining
  }
  lines.sort((a, b) => a.date.localeCompare(b.date) ||
    a.voucher_series.localeCompare(b.voucher_series) || a.voucher_number - b.voucher_number)
  return { lines, next_cursor: null }
}

export function fetchVatSources(ruta: string, params: URLSearchParams) {
  return fetchAllSources('/api/reports/vat-declaration/ruta/' + encodeURIComponent(ruta) + '/sources', params)
}

export function fetchTrialBalanceSources(accountNumber: string, periodId: string) {
  return fetchAllSources('/api/reports/trial-balance/account/' + encodeURIComponent(accountNumber) + '/sources',
    new URLSearchParams({ fiscal_period_id: periodId }))
}
