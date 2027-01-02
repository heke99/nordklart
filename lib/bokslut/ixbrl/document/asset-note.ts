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
  previousBalanceDate?: string | null,
): string {
  const rows = note.asset_rollforward
  if (!model?.assetBasis || !rows?.length) return note.body
  const parts = [note.body]
  for (const post of assetPosts) {
    const group = rows.filter(row => assetPostFor(row) === post)
    if (!group.length) continue
    for (const column of ['previous', 'current'] as const) {
      const opening = column === 'previous'
      const date = opening ? previousBalanceDate : balanceDate
      if (!date) continue
      // The note prints opening cost and depreciation separately, even
      // for a single asset. At closing it prints net values by category.
      const values = opening ? group.flatMap(row => [row.ibAnskaffning, -row.ibAck, -(row.impairment?.opening ?? 0)])
        : group.map(row => row.ubRedovisat)
      const exact = sumOre(values)
      const total = roundAnnualReportAmount(exact)
      if (exact !== model.assetBasis[post.concept]?.[column] || total !== model.br[post.concept]?.[column]) continue
      const printed = values.reduce((sum, value) => sum + roundAnnualReportAmount(value), 0)
      if (printed === total) continue
      const registry = getRegistry(K2_AB_RISBS_2024_09_12.registryId)
      const label = getConcept(registry, post.concept)?.label ?? post.concept
      parts.push([
        opening ? label + ' (ingående värde)' : label,
        'Summa avrundade delposter: ' + formatAnnualReportAmount(printed) + ' kr',
        'Avrundningsdifferens: ' + formatAnnualReportAmount(total - printed) + ' kr',
        'Summa ' + date + ': ' + formatAnnualReportAmount(total) + ' kr',
      ].join('\n'))
    }
  }
  return parts.join('\n\n')
}
