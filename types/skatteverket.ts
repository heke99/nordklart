/**
 * Skatteverket data shapes used by core UI (the /transactions page lives
 * in core, but renders skattekonto rows alongside bank tx). The DB table
 * `skattekonto_transactions` lives in core migrations even when the
 * skatteverket extension is disabled — the extension only owns the API
 * that populates it. Keeping these types in core means components can
 * render the table's shape without depending on the extension module.
 *
 * Disabled integrations return 503 separately from an empty account.
 */

/** Row shape for the `skattekonto_transactions` table (DB → app). */
export interface StoredSkattekontoTransaction {
  id: string
  company_id: string
  transaktionsidentitet: number | null
  dedup_key: string
  transaktionsdatum: string
  forfallodatum: string | null
  ranteberakningsdatum: string | null
  transaktionstext: string
  belopp_skatteverket: number
  belopp_kronofogden: number | null
  status: 'booked' | 'upcoming'
  journal_entry_id: string | null
  journal_link_removed_at?: string | null
  journal_entry?: { status: 'draft' | 'posted' | 'reversed' | 'cancelled' } | null
  imported_at: string
  updated_at: string
}

/**
 * Single best candidate verifikat for an unmatched SKV row. Attached by
 * the `/skattekonto/transaktioner` endpoint when exactly one strong match
 * exists, so the UI can offer a one-click "koppla till A12" hint instead
 * of forcing the user to open the full Matcha-dialog.
 */
export interface SkattekontoMatchSuggestion {
  journal_entry_id: string
  voucher_number: number | null
  voucher_series: string | null
  entry_date: string
  description: string
  status: 'draft' | 'posted' | 'reversed'
}

/**
 * API response variant: stored row plus optional auto-match suggestion.
 * `match_suggestion` is optional because kommande/upcoming rows skip the
 * enrichment step entirely (no journal entry can match a future event).
 */
export interface SkattekontoTransactionWithSuggestion extends StoredSkattekontoTransaction {
  match_suggestion?: SkattekontoMatchSuggestion | null
}

/** Response from GET /skattekonton/{omfragad}/saldo */
export interface SkatteverketSaldoResponse {
  /** Next reconciliation date (YYYY-MM-DD) */
  nastaAvstamningsdatum: string
  /** Last update timestamp (ISO 8601) */
  senastUppdaterad: string
  /** Free-text info messages (max 200 chars each) */
  informationstext: string[]
  /** Current balance at Skatteverket (negative = debt) */
  saldoSkatteverket: number
  /** Balance moved to Kronofogden (negative = enforcement debt) */
  saldoKronofogden: number
  /** Preliminary interest accrued at Skatteverket */
  rantaSkatteverket: number
  /** Preliminary interest accrued at Kronofogden */
  rantaKronofogden: number
  /** OCR reference for paying the balance */
  ocrNummer: string
}
