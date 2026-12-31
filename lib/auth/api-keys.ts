import crypto from 'crypto'
import { createClient } from '@supabase/supabase-js'

const KEY_PREFIX = 'nordklart_sk_'
const REFRESH_TOKEN_PREFIX = 'nordklart_rt_'

// ── API Key Scopes ──────────────────────────────────────────

export const API_KEY_SCOPES = {
  'transactions:read':  { label: 'Transaktioner — läs',  description: 'Lista transaktioner, mallförslag, kategoriförslag (3 verktyg)' },
  'transactions:write': { label: 'Transaktioner — skriv', description: 'Kategorisera, av-kategorisera, kvittomatchning, koppling mot faktura (4 verktyg)' },
  'customers:read':     { label: 'Kunder — läs',         description: 'Lista kunder (1 verktyg)' },
  'customers:write':    { label: 'Kunder — skriv',       description: 'Skapa kunder (1 verktyg)' },
  'invoices:read':      { label: 'Fakturor — läs',       description: 'Lista fakturor (1 verktyg)' },
  'invoices:write':     { label: 'Fakturor — skriv',     description: 'Skapa, skicka, markera betald/skickad (4 verktyg)' },
  'suppliers:read':     { label: 'Leverantörer — läs',   description: 'Lista leverantörer och leverantörsfakturor, hitta verifikat-kandidater (3 verktyg)' },
  'suppliers:write':    { label: 'Leverantörer — skriv', description: 'Skapa leverantörer; godkänn, kreditera, betal-länka och hantera leverantörsfakturor (6 verktyg)' },
  'reports:read':       { label: 'Rapporter — läs',      description: 'Kontoplan, huvudbok, balansräkning, resultaträkning, moms, KPI, reskontra, perioder, bankavstämning, SIE-export (12 verktyg)' },
  'bookkeeping:write':  { label: 'Bokföring — skriv',    description: 'Stänga/låsa perioder, ingående balans, bokslut, SIE-import, voucher-gap-förklaringar' },
  'payroll:read':       { label: 'Löner — läs',          description: 'Lista anställda, lönekörningar, lönejournal (3 verktyg)' },
  'payroll:write':      { label: 'Löner — skriv',        description: 'Skapa lönekörning, beräkna, generera AGI (3 verktyg)' },
  // v1 REST API — added Phase 1
  'companies:read':     { label: 'Företag — läs',        description: 'Lista och visa företagsprofiler som API-nyckeln har tillgång till' },
  'events:read':        { label: 'Händelser — läs',      description: 'Polla händelseloggen (event_log) som webhook-fallback' },
  'webhooks:manage':    { label: 'Webhooks — hantera',   description: 'Skapa, lista, uppdatera och radera webhook-prenumerationer' },
  'operations:read':    { label: 'Operationer — läs',    description: 'Hämta status för långkörande operationer (importer, bokslut, omvärdering)' },
  'documents:read':     { label: 'Dokument — läs',       description: 'Lista och hämta dokumentbilagor' },
  'documents:write':    { label: 'Dokument — skriv',     description: 'Ladda upp och koppla dokument till verifikationer' },
  'compliance:read':    { label: 'Compliance — läs',     description: 'Pre-flight-kontroller: momsstängning, bokslutsberedskap, voucher-gap, IB/UB-kontinuitet' },
  'agent:read':         { label: 'Agent — läs',          description: 'Specialiserad bokföringsassistent: profil, laddade specialister/atomer, minnen (briefing + skill-katalog)' },
  'agent:write':        { label: 'Agent — skriv',        description: 'Spara och ta bort agentens minnen om företaget (remember_fact, forget_fact)' },
  'pending_operations:read':    { label: 'Stagade operationer — läs',     description: 'Lista pending_operations (staged writes awaiting approval)' },
  'pending_operations:approve': { label: 'Stagade operationer — godkänn', description: 'Godkänn eller avvisa stagade operationer via API/MCP — agenten ersätter web-UI:s granskning' },
  'year_end:read':     { label: 'Bokslut — läs',         description: 'Läsa bokslutsprojekt, kontroller, engångsköpsaccess och exportstatus' },
  'year_end:write':    { label: 'Bokslut — skriv',       description: 'Starta bokslutsprojekt och skapa bokslutsaccess via API' },
  'tax:read':          { label: 'Skatteverket — läs',    description: 'Läsa moms-/skatteinlämningar, signeringsstatus, kvittenser och deadlines' },
  'tax:write':         { label: 'Skatteverket — skriv',  description: 'Förbereda och uppdatera Skatteverket-inlämningar via API' },
  'bankgiro:read':     { label: 'Bankgiro — läs',        description: 'Läsa Bankgiro/Autogiro-ansökningar, mandat, collections och avstämning' },
  'bankgiro:write':    { label: 'Bankgiro — skriv',      description: 'Skapa Bankgiro/Autogiro-ansökningar och providerstatus via API' },
  'webhook_events:read': { label: 'Webhook-events — läs', description: 'Läsa Nordklarts webhook-eventkatalog' },
  'articles:read':     { label: 'Artiklar — läs',         description: 'Lista och läsa artikelregistret' },
  'articles:write':    { label: 'Artiklar — skriv',       description: 'Skapa, uppdatera och arkivera artiklar' },
  'bank:read':         { label: 'Bankkopplingar — läs',   description: 'Läsa bankkopplingar, synkstatus och synkhistorik' },
  'audit:read':        { label: 'Granskningslogg — läs',  description: 'Läsa granskningsloggen (audit_log) för företaget' },
  'financing:read':    { label: 'Fakturafinansiering — läs',  description: 'Läsa finansieringsansökningar, erbjudanden och utbetalningar' },
  'financing:write':   { label: 'Fakturafinansiering — skriv', description: 'Skapa, acceptera och avbryta finansieringsansökningar via API' },
} as const

export type ApiKeyScope = keyof typeof API_KEY_SCOPES

export const ALL_SCOPES: ApiKeyScope[] = Object.keys(API_KEY_SCOPES) as ApiKeyScope[]

/** The read-only scopes assigned to keys with no explicit scopes (legacy/null). */
export const DEFAULT_SCOPES: ApiKeyScope[] = [
  'transactions:read',
  'customers:read',
  'invoices:read',
  'suppliers:read',
  'reports:read',
]

/**
 * Default scope grant for OAuth-issued keys when the client did not pass an
 * explicit `scope` parameter at /authorize. Read-only by design — every
 * write or approval scope must be requested explicitly by the client AND
 * affirmatively ticked by the user on the consent screen.
 *
 * Rationale (do not weaken without a documented security decision):
 *   - GDPR Art. 25(2) data-protection-by-default: the minimum-necessary
 *     access set must be the silent baseline.
 *   - ISO 27001:2022 A.5.18 / A.8.2 / SOC 2 CC6.3: privileged capabilities
 *     (write, approve) must not be bundled into a default grant.
 *   - Segregation of Duties (findStageApproveConflict below): granting any
 *     STAGING_SCOPES member together with `pending_operations:approve` on a
 *     single key lets an automated agent both stage AND commit financial
 *     postings without a human-in-the-loop review. Keeping the default
 *     read-only prevents this combination from being silently issued.
 *   - BFL 5 kap 5§ / BFNAR 2013:2 behandlingshistorik: write paths that
 *     create or modify verifikationer must be opt-in at the authorization
 *     layer; conversational acknowledgement at the agent layer is not an
 *     auditable substitute.
 */
export const DEFAULT_OAUTH_SCOPES: ApiKeyScope[] = [
  'transactions:read',
  'customers:read',
  'invoices:read',
  'suppliers:read',
  'reports:read',
  'companies:read',
  'events:read',
  'operations:read',
  'documents:read',
  'compliance:read',
  'payroll:read',
  'pending_operations:read',
  'year_end:read',
  'tax:read',
  'bankgiro:read',
  'webhook_events:read',
  'articles:read',
  'bank:read',
  'audit:read',
  'financing:read',
]

/**
 * Scopes advertised in the RFC 8414 authorization-server metadata document
 * (/.well-known/oauth-authorization-server). Restricted to the same set that
 * /authorize will grant by default — destructive scopes still work when
 * requested explicitly, they just aren't enumerated for unauthenticated
 * callers (defense-in-depth against scope-escalation reconnaissance).
 */
export const PUBLIC_OAUTH_METADATA_SCOPES: ApiKeyScope[] = [...DEFAULT_OAUTH_SCOPES]

/**
 * Scopes that allow staging a pending_operation. Used to detect a
 * segregation-of-duties conflict when paired with `pending_operations:approve`
 * on the same API key (ISO 27001:2022 A.5.3, SOC 2 CC6.1).
 *
 * Documented system control (BFNAR 2013:2 systemdokumentation): `agent:write`
 * is deliberately NOT a staging scope. The memory tools it gates
 * (nordklart_remember_fact/forget_fact) write advisory agent context — they
 * cannot create, mutate, or stage räkenskapsinformation, so memory-write +
 * approve on one key does not let an agent both stage and commit bookkeeping.
 * If a future memory surface ever feeds DIRECTLY into voucher generation
 * (rather than via a separately staged-and-approved operation), revisit this
 * classification.
 */
export const STAGING_SCOPES: ApiKeyScope[] = [
  'transactions:write',
  'customers:write',
  'invoices:write',
  'suppliers:write',
  'bookkeeping:write',
  'payroll:write',
  'documents:write',
  'year_end:write',
  'tax:write',
  'bankgiro:write',
  'articles:write',
]

/**
 * Detect a segregation-of-duties conflict between staging and approval scopes
 * on the same key. Returns the offending staging scope, or null when the
 * combination is clean. Callers may choose to block, warn, or record an
 * acknowledged risk acceptance.
 *
 * Granting both stage+approve to the same actor lets an automated agent both
 * stage AND commit financial postings without a human-in-the-loop review,
 * which is the explicit control surface for BFNAR 2013:2 (behandlingshistorik)
 * and BFL 5 kap 5§ traceability requirements.
 */
export function findStageApproveConflict(scopes: ApiKeyScope[]): ApiKeyScope | null {
  if (!scopes.includes('pending_operations:approve')) return null
  return scopes.find((s) => STAGING_SCOPES.includes(s)) ?? null
}

/** Scope domain groups for UI rendering */
export const SCOPE_GROUPS = [
  { domain: 'transactions',        label: 'Transaktioner',        read: 'transactions:read' as const,        write: 'transactions:write' as const },
  { domain: 'customers',           label: 'Kunder',               read: 'customers:read' as const,           write: 'customers:write' as const },
  { domain: 'invoices',            label: 'Fakturor',             read: 'invoices:read' as const,            write: 'invoices:write' as const },
  { domain: 'suppliers',           label: 'Leverantörer',         read: 'suppliers:read' as const,           write: 'suppliers:write' as const },
  { domain: 'reports',             label: 'Rapporter',            read: 'reports:read' as const,             write: null },
  { domain: 'bookkeeping',         label: 'Bokföring',            read: null,                                 write: 'bookkeeping:write' as const },
  { domain: 'payroll',             label: 'Löner',                read: 'payroll:read' as const,             write: 'payroll:write' as const },
  { domain: 'pending_operations',  label: 'Stagade operationer',  read: 'pending_operations:read' as const,  write: 'pending_operations:approve' as const },
  { domain: 'agent',               label: 'Agent',                read: 'agent:read' as const,               write: 'agent:write' as const },
  { domain: 'year_end',            label: 'Bokslut',              read: 'year_end:read' as const,            write: 'year_end:write' as const },
  { domain: 'tax',                 label: 'Skatteverket',         read: 'tax:read' as const,                 write: 'tax:write' as const },
  { domain: 'bankgiro',            label: 'Bankgiro',             read: 'bankgiro:read' as const,            write: 'bankgiro:write' as const },
  { domain: 'webhook_events',      label: 'Webhook-events',       read: 'webhook_events:read' as const,      write: null },
  { domain: 'articles',            label: 'Artiklar',             read: 'articles:read' as const,            write: 'articles:write' as const },
  { domain: 'bank',                label: 'Bankkopplingar',       read: 'bank:read' as const,                write: null },
  { domain: 'audit',               label: 'Granskningslogg',      read: 'audit:read' as const,               write: null },
  { domain: 'financing',           label: 'Fakturafinansiering',  read: 'financing:read' as const,           write: 'financing:write' as const },
] as const

/**
 * Map MCP tool name → required scope. DEFAULT DENY: a tool that is neither
 * mapped here nor listed in UNSCOPED_TOOLS below is rejected by the MCP
 * dispatcher and hidden from tools/list. Coverage is enforced by
 * extensions/general/mcp-server/__tests__/tool-scope-coverage.test.ts.
 */
export const TOOL_SCOPE_MAP: Record<string, ApiKeyScope> = {
  // Transactions
  nordklart_list_uncategorized_transactions:     'transactions:read',
  nordklart_list_transactions_without_documents: 'transactions:read',
  nordklart_create_transactions:                 'transactions:write',
  nordklart_categorize_transaction:              'transactions:write',
  nordklart_receipt_matcher:                     'transactions:write',
  nordklart_get_counterparty_templates:          'transactions:read',
  nordklart_suggest_categories:                  'transactions:read',
  nordklart_match_transaction_to_invoice:        'transactions:write',
  nordklart_link_transaction_to_journal_entry:   'transactions:write',
  nordklart_match_batch_allocate:                'transactions:write',
  nordklart_bulk_book_transactions:              'transactions:write',
  nordklart_auto_match_period:                   'transactions:write',
  // Customers
  nordklart_list_customers:                  'customers:read',
  nordklart_create_customer:                 'customers:write',
  // Invoices
  nordklart_list_invoices:                   'invoices:read',
  nordklart_create_invoice:                  'invoices:write',
  nordklart_send_invoice:                    'invoices:write',
  nordklart_mark_invoice_as_paid:            'invoices:write',
  nordklart_mark_invoice_as_sent:            'invoices:write',
  // Suppliers
  nordklart_list_suppliers:                  'suppliers:read',
  nordklart_list_supplier_invoices:          'suppliers:read',
  // Reports
  nordklart_get_trial_balance:               'reports:read',
  nordklart_get_vat_report:                  'reports:read',
  nordklart_vat_review_widget:               'reports:read',
  nordklart_vat_close_check:                 'reports:read',
  nordklart_get_kpi_report:                  'reports:read',
  nordklart_get_income_statement:            'reports:read',
  nordklart_list_accounts:                   'reports:read',
  nordklart_get_balance_sheet:               'reports:read',
  nordklart_get_general_ledger:              'reports:read',
  nordklart_query_journal:                   'reports:read',
  nordklart_get_ar_ledger:                   'reports:read',
  nordklart_get_supplier_ledger:             'reports:read',
  nordklart_list_fiscal_periods:             'reports:read',
  nordklart_get_reconciliation_status:       'reports:read',
  // Document inbox
  nordklart_upload_document:                 'transactions:write',
  nordklart_list_inbox_items:                'transactions:read',
  nordklart_get_inbox_item:                  'transactions:read',
  nordklart_list_unmatched_documents:        'transactions:read',
  nordklart_get_document_content:            'transactions:read',
  nordklart_attach_document_to_transaction:  'transactions:write',
  // Payroll
  nordklart_list_employees:                  'payroll:read',
  nordklart_get_salary_run:                  'payroll:read',
  nordklart_get_salary_journal:              'payroll:read',
  nordklart_create_salary_run:               'payroll:write',
  nordklart_calculate_salary_run:            'payroll:write',
  nordklart_generate_agi:                    'payroll:write',
  // Bookkeeping write (Stream 1 Phase 1) — high-risk, always staged
  nordklart_close_period:                    'bookkeeping:write',
  nordklart_lock_period:                     'bookkeeping:write',
  nordklart_unlock_period:                   'bookkeeping:write',
  nordklart_run_year_end:                    'bookkeeping:write',
  nordklart_year_end_readiness:              'reports:read',
  nordklart_set_opening_balances:            'bookkeeping:write',
  nordklart_run_currency_revaluation:        'bookkeeping:write',
  nordklart_explain_voucher_gap:             'bookkeeping:write',
  nordklart_list_voucher_gaps:               'reports:read',
  // Transaction reversal (medium-risk)
  nordklart_uncategorize_transaction:        'transactions:write',
  // SIE export (read-only) + import (write)
  nordklart_export_sie:                      'reports:read',
  nordklart_audit_package:                   'reports:read',
  nordklart_import_sie:                      'bookkeeping:write',
  // Supplier CRUD
  nordklart_create_supplier:                 'suppliers:write',
  // Supplier invoice lifecycle
  nordklart_approve_supplier_invoice:        'suppliers:write',
  nordklart_credit_supplier_invoice:         'suppliers:write',
  nordklart_create_supplier_invoice_from_inbox: 'suppliers:write',
  nordklart_set_inbox_extracted_data:        'suppliers:write',
  // Supplier invoice payment via existing verifikat (no new bokföring)
  nordklart_find_voucher_candidates_for_supplier_invoice: 'suppliers:read',
  nordklart_link_supplier_invoice_to_voucher: 'suppliers:write',
  // Invoice conversion + crediting
  nordklart_convert_invoice:                 'invoices:write',
  nordklart_credit_invoice:                  'invoices:write',
  // Phase 4: arbitrary-line bookkeeping primitives (high-risk, always staged)
  nordklart_create_voucher:                  'bookkeeping:write',
  nordklart_correct_entry:                   'bookkeeping:write',
  nordklart_reverse_journal_entry:           'bookkeeping:write',
  // Agent surface (Phase 6 MCP parity): briefing tool exposes company-specific
  // profile + memory so it's scoped; nordklart_list_skills / nordklart_load_skill
  // stay unscoped (discovery + static Markdown bodies + globally-readable atom
  // registry — no per-company data).
  nordklart_get_agent_briefing:              'agent:read',
  // Agent memory write (previously UNMAPPED → callable by any key). Mapping to
  // agent:write; existing non-revoked keys are grandfathered in the
  // 20260619140000 migration so this does not regress them.
  nordklart_remember_fact:                   'agent:write',
  nordklart_forget_fact:                     'agent:write',
  // Pending operations approval (mirrors the /pending web UI)
  nordklart_list_pending_operations:         'pending_operations:read',
  nordklart_approve_pending_operation:       'pending_operations:approve',
  nordklart_reject_pending_operation:        'pending_operations:approve',
  // Invoice ↔ voucher linking (marks an invoice paid against an existing
  // posted verifikation — no new bokföring)
  nordklart_find_voucher_candidates_for_invoice: 'invoices:read',
  nordklart_link_invoice_to_voucher:             'invoices:write',
  // Underlag coverage
  nordklart_list_verifikat_without_documents:    'reports:read',
  // Skatteverket submissions
  nordklart_vat_declaration_validate:            'tax:read',
  nordklart_vat_declaration_status:              'tax:read',
  nordklart_vat_declaration_submit:              'tax:write',
  nordklart_agi_status:                          'tax:read',
  nordklart_agi_submit:                          'tax:write',
  // SIE import rollback (removes imported vouchers via storno pipeline)
  nordklart_undo_sie_import:                     'bookkeeping:write',
  // Year-end (read-only proposals/previews vs staged postings)
  nordklart_propose_dispositioner:               'year_end:read',
  nordklart_propose_accruals:                    'year_end:read',
  nordklart_propose_annual_depreciation:         'year_end:read',
  nordklart_post_annual_depreciation:            'bookkeeping:write',
  nordklart_preview_arsredovisning:              'year_end:read',
  nordklart_preview_ef_declaration:              'year_end:read',
}

/**
 * Deliberately unscoped meta/discovery tools — callable by ANY valid key.
 * Everything else MUST have a TOOL_SCOPE_MAP entry: the MCP dispatcher
 * fails closed (denies) tools that are neither mapped nor listed here, and
 * a unit test enforces full coverage of the tool inventory.
 */
export const UNSCOPED_TOOLS: ReadonlySet<string> = new Set([
  // Tool discovery/search — must work before any scope is known.
  'nordklart_search_tools',
  // Skill catalog + static Markdown bodies; globally readable atom registry.
  'nordklart_list_skills',
  'nordklart_load_skill',
  // Feedback capture — no company data read or written beyond the note.
  'nordklart_feedback',
])

export function validateScopes(scopes: unknown): ApiKeyScope[] | null {
  if (scopes === null || scopes === undefined) return null
  if (!Array.isArray(scopes)) return null
  const valid = scopes.filter((s): s is ApiKeyScope => s in API_KEY_SCOPES)
  return valid.length > 0 ? valid : null
}

/**
 * Create a Supabase service client that doesn't require cookies.
 * Used for API key validation (MCP, webhooks) where there's no browser session.
 *
 * Functionally equivalent to `createServiceClient()` in
 * `lib/supabase/server.ts` (both are stateless service-role clients that
 * bypass RLS), but built on plain `@supabase/supabase-js` so this module
 * stays importable outside a Next.js request scope (no `next/headers`).
 * Keep both in sync if the client configuration ever changes.
 */
export function createServiceClientNoCookies() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    // Leave no session refresh interval behind when a request finishes.
    { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } },
  )
}

export function generateApiKey(): { key: string; hash: string; prefix: string } {
  const random = crypto.randomBytes(32).toString('base64url')
  const key = `${KEY_PREFIX}${random}`
  const hash = hashApiKey(key)
  const prefix = key.slice(0, KEY_PREFIX.length + 8)
  return { key, hash, prefix }
}

export function hashApiKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex')
}

export function generateRefreshToken(): { token: string; hash: string } {
  const random = crypto.randomBytes(32).toString('base64url')
  const token = `${REFRESH_TOKEN_PREFIX}${random}`
  const hash = crypto.createHash('sha256').update(token).digest('hex')
  return { token, hash }
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export function isRefreshToken(token: string): boolean {
  return token.startsWith(REFRESH_TOKEN_PREFIX)
}

export function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization')
  if (!authHeader?.startsWith('Bearer ')) return null
  return authHeader.slice(7)
}

/**
 * Validate an API key and enforce rate limiting.
 * Uses the DB RPC for atomic check + increment.
 * Returns the user_id, company_id, api_key_id, name, and effective scopes on
 * success, or an error with HTTP status.
 * null scopes in DB → DEFAULT_SCOPES (read-only).
 *
 * api_key_id and api_key_name are returned so callers (e.g. the MCP server)
 * can record actor attribution on pending_operations and audit_log.
 * They may be undefined when the deployed DB hasn't yet run the migration
 * that adds them to the RPC return shape.
 */
/**
 * Operating mode of the API key. 'live' keys see real company data; 'test' keys
 * are bound to deterministic sandbox companies. Keys created before the Phase 1
 * migration default to 'live' for backwards compatibility.
 */
export type ApiKeyMode = 'live' | 'test'

export async function validateApiKey(
  key: string
): Promise<
  | {
      userId: string
      companyId: string
      apiKeyId?: string
      apiKeyName?: string
      scopes: ApiKeyScope[]
      mode: ApiKeyMode
    }
  | { error: string; status: number }
> {
  if (isRefreshToken(key)) {
    return {
      error: 'Refresh token cannot be used as access token; exchange it at /api/mcp-oauth/token',
      status: 401,
    }
  }

  if (!key.startsWith(KEY_PREFIX)) {
    return { error: 'Invalid API key format', status: 401 }
  }

  const hash = hashApiKey(key)
  const supabase = createServiceClientNoCookies()

  const { data, error } = await supabase.rpc('validate_and_increment_api_key', {
    p_key_hash: hash,
  })

  if (error || !data || data.length === 0) {
    return { error: 'Invalid API key', status: 401 }
  }

  const row = data[0]

  if (row.rate_limited) {
    return { error: 'Rate limit exceeded', status: 429 }
  }

  return {
    userId: row.user_id,
    companyId: row.company_id,
    apiKeyId: row.api_key_id,
    apiKeyName: row.api_key_name,
    scopes: validateScopes(row.scopes) ?? DEFAULT_SCOPES,
    // `mode` may be undefined when the deployed DB hasn't yet run the Phase 1
    // migration that adds it to the RPC return. Default to 'live' so existing
    // keys behave unchanged.
    mode: (row.mode === 'test' ? 'test' : 'live') as ApiKeyMode,
  }
}

/**
 * Check if a given scope is allowed by the key's scopes.
 */
export function hasScope(keyScopes: ApiKeyScope[], required: ApiKeyScope): boolean {
  return keyScopes.includes(required)
}
