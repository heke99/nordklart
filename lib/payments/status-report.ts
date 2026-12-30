import type { Pain002ParseResult } from './pain002-parser'

type Payment = { end_to_end_id: string; status?: string; [key: string]: unknown }

/** Keep terminal rows and derive file status from the entire original list. */
export function applyStatusReport(original: Payment[], report: Pain002ParseResult) {
  const unknown: (string | null)[] = []
  const byId = new Map<string, typeof report.transactions[number]>()
  const ids = new Set(original.map(p => p.end_to_end_id))
  if (!original.length || ids.size !== original.length || original.some(p => !p.end_to_end_id)) return null
  for (const tx of report.transactions) {
    const id = tx.originalEndToEndId
    if (!id || !ids.has(id) || tx.status === 'unknown') {
      unknown.push(id)
      continue
    }
    const previous = byId.get(id)
    if (previous && previous.status !== tx.status) return null
    byId.set(id, tx)
  }
  // An explicit group status applies to every row only for a group-only report.
  const groupOnly = !report.transactions.length && report.rawGroupStatus &&
    ['accepted', 'pending', 'settled', 'rejected'].includes(report.groupStatus)
  if (!groupOnly && !byId.size) return null

  const payments = original.map(payment => {
    const tx = byId.get(payment.end_to_end_id)
    const next = tx?.status ?? (groupOnly ? report.groupStatus : null)
    if (!next || payment.status === 'settled' || payment.status === 'rejected' ||
        (payment.status === 'accepted' && next === 'pending')) return payment
    return { ...payment, status: next, reason_code: tx?.reasonCode ?? null, reason_text: tx?.reasonText ?? null }
  })
  const states = payments.map(p => p.status)
  const status = states.every(s => s === 'settled') ? 'settled'
    : states.every(s => s === 'rejected') ? 'rejected'
    : states.every(s => s === 'accepted' || s === 'settled') ? 'accepted'
    : states.some(s => s === 'rejected' || s === 'partially_accepted') ? 'partially_accepted'
    : 'pending'
  return { payments, status, unknown }
}
