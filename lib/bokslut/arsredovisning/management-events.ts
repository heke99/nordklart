import { normalizeAnnualReportText } from './format'
import type { ArsredovisningData } from './types'

/** One set of paragraphs for the PDF and the digital management report. */
export function managementEvents(report: ArsredovisningData['forvaltningsberattelse']) {
  return {
    events: normalizeAnnualReportText(report.important_events),
    turnover: report.turnover_comment
      ? 'Förändring av nettoomsättning - ' + normalizeAnnualReportText(report.turnover_comment)
      : '',
    // This field records a prepared statement, not an inference from equity.
    capital: report.kontrollbalans_required === true
      ? 'Kontrollbalansräkning har upprättats under räkenskapsåret enligt ABL 25 kap.'
      : '',
  }
}
