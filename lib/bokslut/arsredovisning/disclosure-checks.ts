import type { ArsredovisningData } from './types'
import { computeMedelantalAnstallda } from '@/lib/salary/medelantal'

export { agmDeadline } from './annual-deadlines'

export function staffingNote(
  employees: Parameters<typeof computeMedelantalAnstallda>[0],
  start: string,
  end: string,
) {
  const average = computeMedelantalAnstallda(employees, start, end)
  const employed = employees.some(
    (row) => row.employment_type !== 'board_member' && row.employment_start <= end && (!row.employment_end || row.employment_end >= start),
  )
  return {
    average,
    employed,
    body:
      average > 0
        ? `Under räkenskapsåret har medeltalet anställda uppgått till ${average}.`
        : employed
          ? 'Bolaget har haft anställda under räkenskapsåret. Medelantalet anställda avrundat till heltal är 0.'
          : 'Bolaget har inte haft några anställda under räkenskapsåret. Medelantalet anställda är 0.',
  }
}

export function disclosureText(value: string | null | undefined) {
  const text = value?.trim()
  return text && !text.startsWith('[') ? text : null
}

export function eventNote(text?: string | null) {
  return {
    title: 'Väsentliga händelser efter balansdagen',
    body: disclosureText(text) ?? '[Händelser efter balansdagen har inte verifierats.]',
  }
}

// Older snapshots can contain the narrative without its generated note.
// Keep that text visible, but never classify it as a current-year event.
export function unnotedSubsequentEvent(data: ArsredovisningData) {
  const text = data.forvaltningsberattelse.events_after_balance_sheet
  if (!text) return null
  const { title } = eventNote(text)
  return data.noter.some(note => !note.annotation && note.title === title && note.body.trim() === text.trim())
    ? null : text
}
