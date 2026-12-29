import type { SkatteverketSaldoResponse, SkattekontoTransactionWithSuggestion, StoredSkattekontoTransaction } from '@/extensions/general/skatteverket/types'

interface Reads {
  status: ({
    connected: false
  } | {
    connected: true
    expired: boolean
    canRefresh: boolean
    scope: string
    expiresAt: string
  }) & { environment?: 'test' | 'prod'; disabled?: boolean }
  'skattekonto/saldo': { data: SkatteverketSaldoResponse | null; fetchedAt: string | null; lastSyncedAt: string | null }
  'skattekonto/transaktioner': { data: {
    booked: SkattekontoTransactionWithSuggestion[]
    overdue: StoredSkattekontoTransaction[]
    upcoming: StoredSkattekontoTransaction[]
  } }
}

export const skvReadErrors = {
  disabled: 'Skatteverkets integration är inte aktiverad i den här miljön.',
  unavailable: 'Uppgifterna från Skatteverket kunde inte hämtas.',
  unauthorized: 'Kontrollera anslutningen till Skatteverket i skatteinställningarna.',
  forbidden: 'Du saknar behörighet att läsa uppgifterna från Skatteverket.',
}
export type SkvReadError = keyof typeof skvReadErrors

/** Read-only. Never replay a submission when checking service availability. */
export async function readSkv<K extends keyof Reads>(path: K): Promise<
  { data: Reads[K]; error: null } | { data: null; error: SkvReadError }
> {
  try {
    const res = await fetch('/api/extensions/ext/skatteverket/' + path, { signal: AbortSignal.timeout(15000) })
    if (res.status === 401) return { data: null, error: 'unauthorized' }
    if (res.status === 403) return { data: null, error: 'forbidden' }
    const body = await res.json()
    if (res.status === 503 && body?.code === 'EXTENSION_DISABLED') return { data: null, error: 'disabled' }
    if (!res.ok || !body || body.error) return { data: null, error: 'unavailable' }
    const valid = path === 'status'
      ? typeof body.connected === 'boolean' && (!body.connected ||
        (typeof body.scope === 'string' && typeof body.expiresAt === 'string' &&
         typeof body.expired === 'boolean' && typeof body.canRefresh === 'boolean'))
      : path === 'skattekonto/saldo'
        ? body.data === null || (body.data && typeof body.data === 'object' && !Array.isArray(body.data))
        : ['booked', 'upcoming', 'overdue'].every(key => Array.isArray(body.data?.[key]))
    if (!valid) return { data: null, error: 'unavailable' }
    return { data: body, error: null }
  } catch {
    return { data: null, error: 'unavailable' }
  }
}

/** At Skatteverket "booked" describes their transaction, not our voucher. */
export function voucherStatusLabel(row: Pick<StoredSkattekontoTransaction, 'journal_entry_id' | 'journal_entry' | 'journal_link_removed_at'>) {
  if (!row.journal_entry_id) return row.journal_link_removed_at ? 'Länk borttagen' : 'Ej bokförd'
  switch (row.journal_entry?.status) {
    case 'posted': return 'Bokförd'
    case 'draft': return 'Utkast'
    case 'reversed': return 'Vänd'
    case 'cancelled': return 'Makulerad'
    default: return 'Status saknas'
  }
}
