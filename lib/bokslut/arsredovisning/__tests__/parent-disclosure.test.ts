import { expect, it } from 'vitest'
import { validData } from './annual-fixture'
import { runAnnualReportPreflight } from '../preflight'
import { ArsredovisningPDF } from '../arsredovisning-pdf'

const state = { period_closed: true, ledger_locked: true, closing_entry_id: 'closed' }
const parent = {
  parent_company_name: 'Holding AB',
  parent_company_org_number: '556012-5790',
  parent_company_city: 'Lund',
}
const note = {
  title: 'Koncernförhållanden',
  body: 'Moderföretag: Holding AB. Organisationsnummer: 556012-5790. Säte: Lund.',
}
function subsidiary(answer?: boolean) {
  const data = validData()
  data.framework_assessment = { ...data.framework_assessment!, groupRole: 'subsidiary', hasConsolidatingParent: answer }
  return data
}
function blocked(data: ReturnType<typeof validData>) {
  const { issues } = runAnnualReportPreflight(data, state)
  expect(issues.find(issue => issue.code === 'PARENT_DISCLOSURE')).toMatchObject({
    severity: 'blocking', requires_reopen: false,
  })
  expect(() => ArsredovisningPDF({ data, isDraft: false })).toThrow(/moderföretag/i)
  expect(() => ArsredovisningPDF({ data, isDraft: true })).not.toThrow()
}

it('Å4 asks about consolidated accounts only when relevant, including an intermediate parent', () => {
  for (const data of [validData(), subsidiary(false)]) {
    expect(runAnnualReportPreflight(data, state).preflight_status).toBe('passed')
  }
  blocked(subsidiary())
  const intermediate = subsidiary()
  intermediate.framework_assessment!.groupRole = 'parent'
  blocked(intermediate)
})

it('Å4 requires all three details for the smallest consolidating parent and the matching note', () => {
  const data = subsidiary(true)
  Object.assign(data.disclosures, parent)
  blocked(data)
  data.noter.push({ number: data.noter.length + 1, ...note })
  expect(runAnnualReportPreflight(data, state).preflight_status).toBe('passed')
  expect(() => ArsredovisningPDF({ data, isDraft: false })).not.toThrow()
  for (const field of Object.keys(parent) as (keyof typeof parent)[]) {
    const partial = structuredClone(data)
    partial.disclosures[field] = ' '
    blocked(partial)
  }
  const wrongNumber = structuredClone(data)
  wrongNumber.disclosures.parent_company_org_number = '556012-5791'
  wrongNumber.noter.at(-1)!.body = note.body.replace('5790', '5791')
  blocked(wrongNumber)
  data.noter.at(-1)!.body = 'Moderföretag: Holding AB.'
  blocked(data)
})

it('Å4 rejects contradictory parent details and a stale note after a negative answer', () => {
  const data = subsidiary(false)
  data.noter.push({ number: data.noter.length + 1, ...note })
  blocked(data)
  const standalone = validData()
  standalone.disclosures.parent_company_city = 'Lund'
  blocked(standalone)
})

it.each(['5560125790', '556012-5790', '165560125790'])('Å4 rejects the reporting company as its own parent (%s)', orgNumber => {
  const data = subsidiary(true)
  data.company.org_number = orgNumber
  Object.assign(data.disclosures, parent)
  data.noter.push({ number: data.noter.length + 1, ...note })
  blocked(data)
})

it.each(['parent_company_name','parent_company_city'] as const)('Å4 rejects invisible %s', field => {
  const data = subsidiary(true)
  Object.assign(data.disclosures, parent, { [field]: '\u200b\u2060' })
  data.noter.push({ number: 2, ...note, body: note.body.replace(parent[field], data.disclosures[field]!) })
  blocked(data)
})
