import { certificateRole, invalidCertificateRole, invalidSignerRoles, signerRoles } from './signing-roles'
import type { ArsredovisningData } from './types'
import { stockholmToday } from '@/lib/dates/stockholm'
import { isSwedishHolidayISO } from '@/lib/tax/swedish-holidays'

export function isCalendarDate(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

function shiftDays(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10)
}

function workday(date: string, direction: 1 | -1) {
  while ([0, 6].includes(new Date(date).getUTCDay()) || isSwedishHolidayISO(date)) {
    date = shiftDays(date, direction)
  }
  return date
}

// Lag (1930:173) 1–2 §§. Never chain deadlines from a previously adjusted date.
function monthDeadline(date: string, months: number) {
  if (!isCalendarDate(date)) throw new RangeError('Ogiltigt kalenderdatum')
  const [year, month, day] = date.split('-').map(Number)
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate()
  const nominal = new Date(Date.UTC(year, month + months - 1, Math.min(day, last)))
  return workday(nominal.toISOString().slice(0, 10), 1)
}

export function agmDeadline(periodEnd: string) {
  return monthDeadline(periodEnd, 6)
}

// Preserve full notice and availability intervals. A preceding business day is
// a planning recommendation, never a new statutory cutoff.
export function annualDeadlines(periodEnd: string, meeting: string) {
  if (!isCalendarDate(meeting) || meeting <= periodEnd) return null
  const before = (weeks: number) => {
    const date = shiftDays(meeting, -7 * weeks)
    return { date, planBy: workday(date, -1) }
  }
  return {
    latestMeeting: agmDeadline(periodEnd),
    sixWeeks: before(6),
    fourWeeks: before(4),
    threeWeeks: before(3),
    twoWeeks: before(2),
    filing: monthDeadline(meeting, 1),
    feeThreshold: monthDeadline(periodEnd, 7),
  }
}

export function signatureDay(value?: string | null) {
  if (!value) return null
  if (isCalendarDate(value)) return value
  // Date alone normalizes 29 February in a non-leap year to 1 March.
  // An instant without a zone would also depend on the viewer's time zone.
  if (!isCalendarDate(value.slice(0, 10)) ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null
  const instant = new Date(value)
  return Number.isFinite(instant.valueOf()) ? stockholmToday(instant) : null
}

export function validSignatureDay(
  value: string | null | undefined,
  periodEnd: string,
  today = stockholmToday(),
) {
  const day = signatureDay(value)
  return day && day > periodEnd && day <= today ? day : null
}

export function signatureCaption(value: string | null | undefined, periodEnd: string) {
  if (!value) return ' - ej signerad'
  const day = validSignatureDay(value, periodEnd)
  return day ? ' - signerad ' + day : ' - ogiltig underskriftsdag'
}

export function annualDateError(
  periodEnd: string,
  report: string,
  meeting: string,
  adopted: boolean,
  certificate: string,
  signed: string[],
  today = stockholmToday(),
) {
  if (
    [report, meeting, certificate, ...signed].some(
      (d) => d && (!isCalendarDate(d) || d <= periodEnd || d > today),
    )
  ) {
    return 'Ange verkliga datum efter balansdagen och senast i dag. Planerad stämma anges separat.'
  }
  if ((adopted && !meeting) || (certificate && !adopted)) {
    return 'Ange stämmodagen vid fastställelse. Bekräfta fastställelsen innan intyget dateras.'
  }
  if (
    (report && meeting && report > meeting) ||
    (meeting && certificate && meeting > certificate) ||
    signed.some((d) => (report && d < report) || (meeting && d > meeting))
  ) {
    return 'Kontrollera datumordningen för årsredovisningen, underskrifterna, stämman och intyget.'
  }
  return null
}

/** The certificate in a PDF is a statement of fact. Direct renderers and
 * historical drafts must enforce the same chronology as finalization. */
export function annualPdfDates(data: ArsredovisningData, isDraft: boolean, today = stockholmToday()) {
  const fb = data.forvaltningsberattelse
  const { period_start, period_end } = data.fiscal_period
  const signedDays = data.signatures.flatMap(signer => {
    const day = signer.status === 'signed' && validSignatureDay(signer.signed_at, period_end, today)
    return day ? [day] : []
  })
  const report = fb.report_date ?? ''
  const meeting = fb.agm_date ?? ''
  const certificate = fb.certificate_signed_at ?? ''
  const reportValid = report && isCalendarDate(report) && report > period_end && report <= today
    && signedDays.every(day => report <= day)
  const dateError = annualDateError(period_end, report, meeting, fb.agm_accounts_adopted === true,
    certificate, signedDays, today)
  const roleProblem = !signerRoles(data.signatures).valid ? invalidSignerRoles
    : !certificateRole(fb.certificate_signer_role) ? invalidCertificateRole : null
  const ready = Boolean(
    !roleProblem && !dateError && (reportValid || (!report && period_start < '2024-07-01'))
    && signedDays.length > 0 && signedDays.length === data.signatures.length
    && meeting && fb.agm_accounts_adopted === true && fb.agm_result_disposition_decision?.trim()
    && certificate && fb.certificate_signer_name?.trim() && fb.certificate_signer_role?.trim(),
  )
  const problem = 'Fastställelseintyget kan inte bekräftas. ' +
    (dateError ?? roleProblem ?? 'Kontrollera årsredovisningens datum, underskrifterna, stämmobeslutet och intygsuppgifterna.')
  if (!isDraft && !ready) throw new Error(problem)
  return {
    report: reportValid ? report : null,
    certificate: ready ? certificate : null,
    meeting: ready ? meeting : null,
    problem: ready ? null : problem,
  }
}
