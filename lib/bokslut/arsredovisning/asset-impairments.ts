import { roundOre, sumOre } from '@/lib/money'
import type { TrialBalanceRow } from '@/types'
import { assetRollforwardBody, type CategoryRollforward } from './anlaggningstillgangar-note'
import type { NoteEntry } from './types'

const groups = [
  { costs: /^77[16]/, balances: /^10[1-79]8$/, category: 'immaterial' },
  { costs: /^77[27]/, balances: /^11[15]8$/, category: 'building' },
  { costs: /^77[38]1$/, balances: /^1218$/, category: 'machinery' },
  { costs: /^77[38]2$/, balances: /^1228$/, category: 'equipment' },
  { costs: /^77[38]3$/, balances: /^1298$/, category: 'other_tangible' },
]

// Match impairment and reversal to the contra-asset, independently of
// the net balance (which may already be zero). A difference can be a
// disposal or a custom chart and must be reconciled before publication.
export function assetImpairments(full: TrialBalanceRow[], preClosing: TrialBalanceRow[]) {
  const net = (row: TrialBalanceRow) => roundOre(row.closing_debit - row.closing_credit)
  const expense = (pattern: RegExp) => sumOre(preClosing.filter(row => pattern.test(row.account_number)).map(net))
  const movements = groups.map(({ balances, costs, category }) => {
    const rows = full.filter(row => balances.test(row.account_number))
    const changes = rows.map(row => {
      const account = row.account_number.slice(0, 3) + '0'
      const opening = roundOre(row.opening_credit - row.opening_debit)
      const closing = -net(row)
      const change = roundOre(closing - opening)
      const gross = full.find(r => r.account_number === account)
      // A simple same-year purchase completely impaired that year can
      // be substantiated by gross ledger movements alone. No guessed
      // acquisition dates, depreciation, or allocation across assets.
      const fullWriteOff = !!gross && change > 0 && opening === 0 &&
        !gross.opening_debit && !gross.opening_credit && !gross.period_credit &&
        gross.period_debit === change && net(gross) === change &&
        row.period_credit === change && !row.period_debit
      return { account, category: account === '1150' ? 'land_improvement' : category, opening, closing, change, fullWriteOff }
    }).filter(row => row.opening !== 0 || row.closing !== 0)
    return { changes, difference: roundOre(sumOre(changes.map(r => r.change)) - expense(costs)) }
  })
  // 7730/7780 can cover any of the three tangible equipment groups.
  const general = expense(/^77[38]0$/)
  const differences = movements.slice(2).map(row => row.difference)
  const changes = movements.flatMap(row => row.changes)
  const mismatch = movements.slice(0, 2).some(row => row.difference !== 0) ||
    sumOre(differences) !== general || differences.some(d => d !== 0 && Math.sign(d) !== Math.sign(general)) ||
    changes.some(row => row.opening < 0 || row.closing < 0)
  return { changes, mismatch }
}

export type AssetImpairments = ReturnType<typeof assetImpairments>

/** Apply only when the register points to one unambiguous roll-forward. */
export function includeAssetImpairments(notes: NoteEntry[], impairments: AssetImpairments) {
  if (impairments.mismatch || !impairments.changes.length) return
  const note = notes.find(n => n.asset_rollforward)
  const rows = note?.asset_rollforward ?? []
  for (const movement of impairments.changes) {
    const { account, category, opening, change, closing } = movement
    const matches = rows.filter(r => (r.account ? r.account.slice(0, 3) === account.slice(0, 3) : r.category === category))
    let row: CategoryRollforward | undefined = matches[0]
    if (!row && movement.fullWriteOff) {
      row = {
        category, account, ibAnskaffning: 0, tillkommande: change, avgaende: 0, ubAnskaffning: change,
        ibAck: 0, aretsAvskrivning: 0, avgaendeAck: 0, ubAck: 0, ubRedovisat: change,
      }
      rows.push(row)
    }
    if (!row || matches.length > 1 || row.avgaende || closing > row.ubRedovisat ||
        opening > roundOre(row.ibAnskaffning - row.ibAck)) {
      impairments.mismatch = true
      continue
    }
    row.impairment = { opening, change, closing }
    row.ubRedovisat = roundOre(row.ubRedovisat - closing)
  }
  if (!rows.length) return
  if (note) note.body = assetRollforwardBody(rows)
  else notes.push({ number: notes.length + 1, title: 'Anläggningstillgångar', asset_rollforward: rows, body: assetRollforwardBody(rows) })
}
