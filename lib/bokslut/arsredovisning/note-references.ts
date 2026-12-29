import type { NoteEntry, ArsredovisningData } from './types'
import type { CategoryRollforward } from './anlaggningstillgangar-note'
import { K2_BR_MAPPINGS } from '../ixbrl/k2-mapper'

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
export const assetPosts = K2_BR_MAPPINGS.filter((m) =>
  m.ranges.some((r) => r.start >= '1000' && r.start < '1300'),
)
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
          return note.asset_rollforward?.some((row) =>
            account ? assetAccount(row) === account : concept && assetPostFor(row)?.concept === concept,
          )
        case 'Materiella anläggningstillgångar':
          return account && /^1[12]/.test(account)
        case 'Uppskjutna skatter':
          return account === '2240' || account === '8940'
        default:
          return false
      }
    })
    .map((note) => note.number)
}

export function labelWithNotes(data: ArsredovisningData, label: string) {
  const concept = data.formal_report?.nodes.find(
    (node) => node.visible && node.kind !== 'section' && node.label === label,
  )?.taxonomyConcept
  const account = data.accounting_framework === 'k3' ? /^(\d{4}) /.exec(label)?.[1] : undefined
  const refs = noteNumbers(data.noter, concept, account)
  return refs.length ? label + ' (Not ' + refs.join(', ') + ')' : label
}
