import { normalizeAnnualReportText } from './format'
import type { ArsredovisningData } from './types'

/** One set of paragraphs for the PDF and the digital management report. */
export function managementEvents(report: ArsredovisningData['forvaltningsberattelse']) {
  return {
    events: normalizeAnnualReportText(report.important_events),
    turnover: report.turnover_comment
      ? 'Förändring av nettoomsättning - ' + normalizeAnnualReportText(report.turnover_comment)
      : '',
    // Older reports only recorded whether a statement had been prepared.
    capital: report.control_balance === 'required'
      ? 'Bolaget är skyldigt att upprätta en kontrollbalansräkning enligt 25 kap. 13 § aktiebolagslagen.'
      : report.control_balance === 'prepared' || report.kontrollbalans_required === true
        ? 'Kontrollbalansräkning har upprättats under räkenskapsåret enligt ABL 25 kap.'
        : '',
  }
}
