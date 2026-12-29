import { computeMedelantalAnstallda } from '@/lib/salary/medelantal'

export function agmDeadline(periodEnd: string) {
  const [year, month, day] = periodEnd.split('-').map(Number)
  const last = new Date(Date.UTC(year, month + 6, 0)).getUTCDate()
  return new Date(Date.UTC(year, month + 5, Math.min(day, last))).toISOString().slice(0, 10)
}

export function staffingNote(
  employees: Parameters<typeof computeMedelantalAnstallda>[0],
  start: string,
  end: string,
) {
  const average = computeMedelantalAnstallda(employees, start, end)
  const employed = employees.some(
    (row) => row.employment_start <= end && (!row.employment_end || row.employment_end >= start),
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
