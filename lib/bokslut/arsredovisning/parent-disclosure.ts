import { normalizeOrgNumber } from '@/lib/company-lookup/normalize-org-number'
import type { ArsredovisningData, NoteEntry } from './types'

type Parent = Pick<ArsredovisningData['disclosures'],
  'parent_company_name' | 'parent_company_org_number' | 'parent_company_city'>

// ÅRL 5 kap. 21 §. This form only supports Swedish legal entities.
// Other identifiers must be handled outside Nordklart.
export const parentOrgNumber = /^\d{2}[2-9]\d{3}-\d{4}$/
export const parentNoteTitle = 'Koncernförhållanden'

export function parentDetails(answer: boolean | null | undefined, fields: Parent): Parent {
  return answer === false
    ? { parent_company_name: null, parent_company_org_number: null, parent_company_city: null }
    : fields
}

export function parentNoteBody(fields?: Parent | null, answer?: boolean | null) {
  if (answer === false || !fields) return null
  const parts: string[] = []
  const name = fields.parent_company_name?.trim()
  const number = fields.parent_company_org_number?.trim()
  const city = fields.parent_company_city?.trim()
  if (name) parts.push('Moderföretag: ' + name + '.')
  if (number) parts.push('Organisationsnummer: ' + number + '.')
  if (city) parts.push('Säte: ' + city + '.')
  return parts.join(' ') || null
}

const issue = (message: string) => ({ code: 'PARENT_DISCLOSURE', message })

export function parentNoteProblem(notes: NoteEntry[], expected: string | null) {
  const matches = notes.filter(note => !note.annotation && note.title === parentNoteTitle)
  if (expected ? matches.length !== 1 || matches[0].body !== expected : matches.length !== 0) {
    return issue('Noten om moderföretag stämmer inte med uppgifterna för året. Kontrollera koncernförhållandena.')
  }
}

export function parentDisclosureProblem(data: ArsredovisningData) {
  const role = data.framework_assessment?.groupRole
  const answer = data.framework_assessment?.hasConsolidatingParent
  const fields = data.disclosures
  const body = parentNoteBody(fields)
  if (role === 'standalone' || answer === false) {
    if (answer === true || body) return issue('Kontrollera koncernrollen och rensa motstridiga uppgifter om moderföretag.')
    return parentNoteProblem(data.noter, null)
  }
  if (answer !== true) {
    if (role || body) return issue('Ange om ett moderföretag upprättar koncernredovisning där bolaget ingår som dotterföretag.')
    return parentNoteProblem(data.noter, null)
  }
  const visible = (text?: string | null) => text?.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '').trim()
  if (!visible(fields?.parent_company_name) || !visible(fields?.parent_company_city) ||
      !parentOrgNumber.test(fields.parent_company_org_number ?? '')) {
    return issue('Ange namn, organisationsnummer och säte för moderföretaget som upprättar koncernredovisning för den minsta koncernen enligt ÅRL 5 kap. 21 §. Andra identifierare behöver hanteras utanför Nordklart.')
  }
  const parentNumber = normalizeOrgNumber(fields.parent_company_org_number)
  if (!parentNumber) {
    return issue('Kontrollsiffran i moderföretagets organisationsnummer stämmer inte.')
  }
  if (parentNumber === normalizeOrgNumber(data.company.org_number)) {
    return issue('Bolaget kan inte vara sitt eget moderföretag. Kontrollera organisationsnumret i koncernuppgifterna.')
  }
  return parentNoteProblem(data.noter, body)
}
