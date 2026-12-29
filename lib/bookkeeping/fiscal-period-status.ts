export const periodFlags = 'is_closed, ledger_locked, locked_at'

export function fiscalPeriodStatus(period: {
  is_closed: boolean
  ledger_locked: boolean
  locked_at: string | null
}) {
  if (period.ledger_locked || period.locked_at) return 'locked'
  return period.is_closed ? 'closed' : 'open'
}
