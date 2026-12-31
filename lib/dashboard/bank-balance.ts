import { sumOre } from '@/lib/money'

type Account = {
  iban?: string
  uid?: string
  enabled?: boolean
  balance?: number
  currency?: string
  balance_updated_at?: string
}

const incomplete = { error: 'Banksaldo saknas för ett eller flera konton. Synka banken igen.' }

export function dashboardBankBalance(
  connections: { accounts_data: unknown }[],
  now: number,
) {
  const seen = new Map<string, { account: Account; updated: number }>()
  for (const connection of connections) {
    if (!Array.isArray(connection.accounts_data)) return incomplete
    for (const account of connection.accounts_data as Account[]) {
      if (account?.enabled === false) continue
      const key = (typeof account?.iban === 'string' && account.iban.replace(/\s+/g, '').toUpperCase())
        || (typeof account?.uid === 'string' && account.uid.trim())
      if (!key) return incomplete
      if (account.currency !== 'SEK') {
        return { error: 'Totalsaldot kan bara visas när alla aktiva konton har valutan SEK.' }
      }
      // A sync may succeed without retrieving a balance. Only compare
      // timestamps belonging to the actual balance when deduplicating.
      const updated = Date.parse(account.balance_updated_at ?? '')
      const existing = seen.get(key)
      if (!existing || (Number.isFinite(updated) &&
        (!Number.isFinite(existing.updated) || updated > existing.updated))) {
        seen.set(key, { account, updated })
      }
    }
  }

  const balances: number[] = []
  let oldest = Infinity
  for (const { account, updated } of seen.values()) {
    if (typeof account.balance !== 'number' || !Number.isFinite(account.balance)) return incomplete
    balances.push(account.balance)
    oldest = Math.min(oldest, updated)
  }
  return {
    total: balances.length ? sumOre(balances) : null,
    asOf: Number.isFinite(oldest) ? new Date(oldest).toISOString() : null,
    stale: Number.isFinite(oldest) && now - oldest > 48 * 60 * 60 * 1000,
  }
}
