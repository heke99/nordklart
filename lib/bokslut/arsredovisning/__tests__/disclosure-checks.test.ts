import { it, expect } from 'vitest'
import { agmDeadline, disclosureText, eventNote, staffingNote } from '../disclosure-checks'

it.each([2025, 2026])('Å5/Å6 uses actual answers for %i and clamps the six-month deadline', (year) => {
  const events = 'Brand efter balansdagen. Bedömd skada 125 000 kr.'
  expect(eventNote(events).body).toBe(events)
  expect(eventNote(null).body).toContain('inte verifierats')
  expect(disclosureText(' ')).toBeNull()
  expect(disclosureText('[Händelser efter balansdagen har inte verifierats.]')).toBeNull()
  expect(disclosureText('Inga.')).toBe('Inga.')
  const start = year + '-01-01',
    end = year + '-12-31'
  const note = staffingNote(
    [{ employment_start: year + '-12-01', employment_end: null, employment_degree: 100 }],
    start,
    end,
  )
  expect(note).toMatchObject({ average: 0, employed: true })
  expect(note.body).not.toContain('inte haft')
  expect(staffingNote([], start, end).employed).toBe(false)
  expect(agmDeadline(end)).toBe(year + 1 + '-06-30')
})
