import type { NoteEntry, ArsredovisningData } from './types'
import type { CategoryRollforward } from './anlaggningstillgangar-note'
import { purchaseConcepts, type PurchaseUse, K2_ASSET_NOTE_MAPPINGS, K2_BR_MAPPINGS, K2_RR_MAPPINGS } from '../ixbrl/k2-mapper'

// The checks and both renderers must agree on which post contains each asset.
// Older registers lack an explicit BAS account.
const defaultAccounts: Record<string, string> = {
  immaterial: '1010',
  building: '1110',
  land_improvement: '1150',
  machinery: '1210',
  equipment: '1220',
  vehicle: '1240',
  computer: '1250',
  other_tangible: '1280',
}
export const assetPosts = K2_ASSET_NOTE_MAPPINGS
const assetAccount = (row: CategoryRollforward) => row.account || defaultAccounts[row.category]
export function assetPostFor(row: CategoryRollforward) {
  const account = assetAccount(row)
  return assetPosts.find((post) =>
    post.ranges.some((range) => account >= range.start && account <= range.end),
  )
}

// K2 18.2. Only classify the generated notes, before user-entered notes are
// appended. A manual title alone cannot establish what a disclosure covers.
const order = [
  'Redovisnings- och värderingsprinciper',
  'Avskrivningar',
  'Medelantal anställda',
  'Uppskjutna skatter',
  'Anläggningstillgångar',
  'Materiella anläggningstillgångar',
  'Aktiekapital',
  'Långfristiga skulder',
]
export function prepareGeneratedNotes(notes: NoteEntry[]): NoteEntry[] {
  const rank = (note: NoteEntry) => {
    const index = order.indexOf(note.title)
    return index < 0 ? order.length : index
  }
  return [...notes]
    .sort((a, b) => rank(a) - rank(b))
    .map((note, i) => ({
      ...note,
      number: i + 1,
      ...(rank(note) < order.length ? { generated: true } : {}),
    }))
}

export function noteNumbers(notes: NoteEntry[], concept?: string | null, account?: string): number[] {
  return notes
    .filter((note) => {
      if (note.annotation) {
        return account ? note.annotation.account === account : !!concept && note.annotation.concept === concept
      }
      if (!note.generated) return false
      switch (note.title) {
        case 'Avskrivningar':
          return (
            concept === 'AvskrivningarNedskrivningarMateriellaImmateriellaAnlaggningstillgangar' ||
            account?.startsWith('78')
          )
        case 'Medelantal anställda':
          return concept === 'Personalkostnader' || (account && /^7[0-6]/.test(account))
        case 'Aktiekapital':
          return concept === 'Aktiekapital' || account === '2081'
        case 'Långfristiga skulder':
          return concept === 'LangfristigaSkulder' || account?.startsWith('23')
        case 'Anläggningstillgångar':
          if (concept === 'AvskrivningarNedskrivningarMateriellaImmateriellaAnlaggningstillgangar') {
            return note.asset_rollforward?.some(row => !!row.impairment?.change)
          }
          return note.asset_rollforward?.some((row) =>
            account ? assetAccount(row) === account : concept && assetPostFor(row)?.concept === concept,
          )
        case 'Materiella anläggningstillgångar':
          return account && /^1[12]/.test(account)
        case 'Uppskjutna skatter':
          return account === '2240' || account === '8940' || account === '1370' ||
            concept === 'SkattAretsResultat' || concept === 'OvrigaAvsattningar' || concept === 'AndraLangfristigaFordringar'
        default:
          return false
      }
    })
    .map((note) => note.number)
}

export function labelWithNotes(data: ArsredovisningData, label: string, rowConcept?: string | null) {
  const concept = rowConcept ?? data.formal_report?.nodes.find(
    (node) => node.visible && node.kind !== 'section' && node.label === label,
  )?.taxonomyConcept
  const account = data.accounting_framework === 'k3' ? /^(\d{4}) /.exec(label)?.[1] : undefined
  const refs = noteNumbers(data.noter, concept, account)
  return refs.length ? label + ' (Not ' + refs.join(', ') + ')' : label
}

export interface AnnualAnnotation {
  target_type: string
  target_id: string | null
  annotation_text: string
}

type Statements = Pick<ArsredovisningData, 'formal_report' | 'resultatrakning' | 'balansrakning'>

/** Order references by the actual statement rows, leaving general disclosures
 * last. Never interpret a journal ID or a free note title as a BAS account. */
export function attachAnnualAnnotations(
  notes: NoteEntry[],
  annotations: AnnualAnnotation[],
  statements: Statements,
  activeAccounts: ReadonlySet<string>,
  purchaseUse?: Record<string, PurchaseUse>,
): NoteEntry[] {
  if (!annotations.length) return notes
  const lines = [
    ...statements.resultatrakning,
    ...statements.balansrakning.assets,
    ...statements.balansrakning.equity_liabilities,
  ]
  const rows = lines.map(line => ({
    label: line.label,
    concept: line.taxonomyConcept ?? undefined,
    account: statements.formal_report ? undefined : /^(\d{4}) /.exec(line.label)?.[1],
  }))
  const all = [...notes]
  for (const { target_type, target_id, annotation_text } of annotations) {
    const target = target_id?.trim()
    const annotation: NonNullable<NoteEntry['annotation']> = {}
    if (target_type === 'account') {
      if (target && /^\d{4}$/.test(target)) {
        if (statements.formal_report && activeAccounts.has(target)) {
          const use = purchaseUse?.[target]
          const matches = [...K2_RR_MAPPINGS, ...K2_BR_MAPPINGS].filter(post =>
            (use ? post.concept === purchaseConcepts[use] : post.ranges.some(({ start, end }) => target >= start && target <= end))
            && rows.some(row => row.concept === post.concept),
          )
          if (matches.length === 1) annotation.concept = matches[0].concept
        } else if (rows.some(row => row.account === target)) {
          annotation.account = target
        }
      }
      if (!annotation.concept && !annotation.account) annotation.unresolved = true
    } else if (target_type === 'annual_report_section' && target) {
      // A section heading can be free text. Only explicit, unique financial
      // line labels may be used. Identical short/long-term labels need review.
      const matches = rows.filter(row => row.label === target && (row.concept || row.account))
      if (matches.length > 1) annotation.unresolved = true
      else if (matches.length === 1) {
        annotation.concept = matches[0].concept
        annotation.account = matches[0].account
      }
    }
    all.push({
      number: all.length + 1,
      title: target || 'Övrig upplysning',
      body: annotation_text,
      annotation,
    })
  }
  const rank = new Map<number, number>()
  for (const [index, row] of rows.entries()) {
    for (const number of noteNumbers(all, row.concept, row.account)) {
      if (!rank.has(number)) rank.set(number, index)
    }
  }
  const position = (note: NoteEntry) =>
    (!note.annotation && note.number === 1 && /redovisnings.*principer/i.test(note.title))
    || (note.generated && note.title === 'Avskrivningar')
      ? -1 : rank.get(note.number) ?? rows.length
  return all.sort((a, b) => position(a) - position(b))
    .map((note, i) => ({ ...note, number: i + 1 }))
}

export function annotationProblems(notes: NoteEntry[]) {
  return notes.filter(note => note.annotation?.unresolved).map(note => ({
    code: 'ANNUAL_NOTE_REFERENCE',
    message: `Not ${note.number} (${note.title}) saknar entydig koppling till en redovisad post. Kontrollera referensen i bokslutsunderlaget.`,
  }))
}
