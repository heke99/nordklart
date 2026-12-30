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

// A successful HTTP response may still be partial. Check the fields shown
// by the dashboard before replacing the previous list or enabling actions.
function validBalance(value: SkatteverketSaldoResponse) {
  return Number.isFinite(value?.saldoSkatteverket) && Number.isFinite(value.saldoKronofogden)
    && Number.isFinite(value.rantaSkatteverket) && Number.isFinite(value.rantaKronofogden)
    && typeof value.ocrNummer === 'string' && typeof value.nastaAvstamningsdatum === 'string'
    && typeof value.senastUppdaterad === 'string' && Number.isFinite(Date.parse(value.senastUppdaterad))
    && Array.isArray(value.informationstext) && value.informationstext.every(item => typeof item === 'string')
}

function validEntries(rows: StoredSkattekontoTransaction[], status: StoredSkattekontoTransaction['status']) {
  return Array.isArray(rows) && rows.every(row => typeof row?.id === 'string' && row.id.length > 0
    && row.status === status && Number.isFinite(row.belopp_skatteverket)
    && typeof row.transaktionsdatum === 'string' && typeof row.transaktionstext === 'string'
    && (row.forfallodatum == null || typeof row.forfallodatum === 'string')
    && (row.journal_entry_id === null || typeof row.journal_entry_id === 'string'))
}

/** Read-only. Never replay a submission when checking service availability. */
export async function readSkv<K extends keyof Reads>(path: K): Promise<
  { data: Reads[K]; error: null } | { data: null; error: SkvReadError }
> {
  try {
    const res = await fetch('/api/extensions/ext/skatteverket/' + path, { signal: AbortSignal.timeout(15000), cache: 'no-store' })
    if (res.status === 401) return { data: null, error: 'unauthorized' }
    if (res.status === 403) return { data: null, error: 'forbidden' }
    const body = await res.json()
    if (res.status === 503 && body?.code === 'EXTENSION_DISABLED') return { data: null, error: 'disabled' }
    if (!res.ok || !body || body.error) return { data: null, error: 'unavailable' }
    const valid = path === 'status'
      ? (body.environment === undefined || body.environment === 'prod' || body.environment === 'test') &&
        (body.disabled === undefined || typeof body.disabled === 'boolean') &&
        typeof body.connected === 'boolean' && (!body.connected ||
        (typeof body.scope === 'string' && typeof body.expiresAt === 'string' &&
         Number.isFinite(Date.parse(body.expiresAt)) && typeof body.expired === 'boolean' && typeof body.canRefresh === 'boolean'))
      : path === 'skattekonto/saldo'
        ? body.data === null || validBalance(body.data)
        : validEntries(body.data?.booked, 'booked') && validEntries(body.data?.upcoming, 'upcoming')
          && validEntries(body.data?.overdue, 'upcoming')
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
