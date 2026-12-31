import { sumOre } from '@/lib/money'
import { formatAnnualReportAmount, roundAnnualReportAmount } from '../../arsredovisning/format'
import { assetPostFor, assetPosts } from '../../arsredovisning/note-references'
import { K2_AB_RISBS_2024_09_12 } from '../taxonomy/entry-points'
import { getConcept, getRegistry } from '../taxonomy/registry'
import type { IxbrlArsredovisningInput, IxbrlNote } from '../types'

/** One balance sheet post can contain several separately rounded asset
 * categories. Explain the difference only when both the exact balance and
 * the printed total agree with the note. Keep the archived source text intact. */
export function k2NoteBody(
  note: IxbrlNote,
  model: Pick<IxbrlArsredovisningInput, 'br' | 'assetBasis'> | null | undefined,
  balanceDate: string,
): string {
  const rows = note.asset_rollforward
  if (!model?.assetBasis || !rows || rows.length < 2) return note.body
  const parts = [note.body]
  for (const post of assetPosts) {
    const values = rows.filter(row => assetPostFor(row) === post).map(row => row.ubRedovisat)
    if (values.length < 2) continue
    const exact = sumOre(values)
    const total = roundAnnualReportAmount(exact)
    if (exact !== model.assetBasis[post.concept]?.current || total !== model.br[post.concept]?.current) continue
    const printed = values.reduce((sum, value) => sum + roundAnnualReportAmount(value), 0)
    if (printed === total) continue
    const registry = getRegistry(K2_AB_RISBS_2024_09_12.registryId)
    const label = getConcept(registry, post.concept)?.label ?? post.concept
    parts.push([
      label,
      'Summa avrundade delposter: ' + formatAnnualReportAmount(printed) + ' kr',
      'Avrundningsdifferens: ' + formatAnnualReportAmount(total - printed) + ' kr',
      'Summa ' + balanceDate + ': ' + formatAnnualReportAmount(total) + ' kr',
    ].join('\n'))
  }
  return parts.join('\n\n')
}
