import { countedRows as fetchArchiveRows } from '@/lib/supabase/counted-rows'
import type { SupabaseClient } from '@supabase/supabase-js'
import JSZip from 'jszip'
import { createHash } from 'node:crypto'
import { generateSIEExport } from './sie-export'
import { generateTrialBalance } from './trial-balance'
import { generateIncomeStatement } from './income-statement'
import { generateBalanceSheet } from './balance-sheet'
import { generateGeneralLedger } from './general-ledger'
import { generateJournalRegister } from './journal-register'
import { REVIEW_EU_MESSAGE } from '@/lib/vat/triangulation'
import { calculateVatDeclaration } from './vat-declaration'
import { getAuditLog } from '@/lib/core/audit/audit-service'
import { getBranding } from '@/lib/branding/service'
import type { AuditLogEntry } from '@/types'

export type FullArchiveOptions =
  | { scope: 'period'; period_id: string; include_documents?: boolean }
  | { scope: 'all'; include_documents?: boolean }

export type ArchiveScope = FullArchiveOptions['scope']

interface DocumentManifestEntry {
  document_id: string
  file_name: string
  storage_path: string
  sha256_hash: string
  journal_entry_id: string | null
  fiscal_period_id: string | null
  version: number
  digitization_date: string | null
  upload_source: string | null
  mime_type: string | null
  file_size_bytes: number | null
  // New fields (added to make ZIP entries sortable by verifikatnummer)
  voucher_number: string | null
  entry_date: string | null
  zip_path: string | null
  status: 'downloaded' | 'missing' | 'error'
  error?: string
}

interface FiscalPeriodRow {
  id: string
  period_start: string
  period_end: string
  opening_balance_entry_id: string | null
}

interface CompanyInfo {
  company_name: string | null
  org_number: string | null
  moms_period: string | null
  entity_type?: string | null
}

interface DocumentRow {
  id: string
  file_name: string
  storage_path: string
  journal_entry_id: string | null
  sha256_hash: string
  version: number
  digitization_date: string | null
  upload_source: string | null
  mime_type: string | null
  file_size_bytes: number | null
  // Joined from journal_entries via journal_entry_id. May be null when the
  // entry is a draft (no voucher_number yet) or when the doc is orphaned.
  // PostgREST returns a single row as an object, not an array, when the FK
  // is many-to-one — but we tolerate both shapes defensively.
  journal_entries?:
    | { voucher_number: number | null; voucher_series: string | null; entry_date: string | null }
    | { voucher_number: number | null; voucher_series: string | null; entry_date: string | null }[]
    | null
}

interface PeriodReports {
  trialBalance: unknown
  incomeStatement: unknown
  balanceSheet: unknown
  generalLedger: unknown
  journalRegister: unknown
  vatDeclaration: Awaited<ReturnType<typeof calculateVatDeclaration>> | null
}

const REPORT_CONCURRENCY = 3
// Keep headroom for fixed reports, company registers and source files.
// ZIP uses STORE. Two-line entries appear in both ledgers and SIE. Audit
// rows include before/after state. Variable text and line counts make these
// estimates, so the route checks the actual buffer as well.
const ARCHIVE_OVERHEAD_BYTES = 8 * 1024 * 1024
const BYTES_PER_VOUCHER = 1536
const BYTES_PER_AUDIT_RECORD = 2048
const BYTES_PER_DOCUMENT_MANIFEST_ENTRY = 1024

/**
 * Generate a full archive ZIP for a company.
 *
 * `scope: 'period'` produces the single-period archive used by account/company
 * deletion flows: `bokforing.se`, flat `rapporter/*.json`, `dokument/*`, and
 * `revision/*`.
 *
 * `scope: 'all'` produces the "säkerhetsbackup" covering the entire company
 * history: one SIE4 file per period under `sie/`, per-period `rapporter/`
 * subfolders, a flat `dokument/` with manifest tagged by fiscal_period_id,
 * and an unfiltered `revision/behandlingshistorik.json`.
 */
export async function generateFullArchive(
  supabase: SupabaseClient,
  companyId: string,
  options: FullArchiveOptions
): Promise<ArrayBuffer> {
  const company = await fetchCompany(supabase, companyId)
  const periods =
    options.scope === 'all'
      ? await fetchAllPeriods(supabase, companyId)
      : [await fetchSinglePeriod(supabase, companyId, options.period_id)]

  if (periods.length === 0) {
    throw new Error('No fiscal periods found')
  }

  const zip = new JSZip()

  if (options.scope === 'all') {
    const sieFolder = zip.folder('sie')!
    const rapporterFolder = zip.folder('rapporter')!

    for (let i = 0; i < periods.length; i += REPORT_CONCURRENCY) {
      const batch = periods.slice(i, i + REPORT_CONCURRENCY)
      await Promise.all(
        batch.map(async (period) => {
          const sie = await generateSIEExport(supabase, companyId, {
            fiscal_period_id: period.id,
            company_name: company.company_name || 'Unknown',
            org_number: company.org_number,
            entity_type: company.entity_type,
          })
          sieFolder.file(`${periodLabel(period)}.se`, sie)

          const reports = await generatePeriodReports(supabase, companyId, period)
          const periodFolder = rapporterFolder.folder(periodLabel(period))!
          writeReports(periodFolder, reports)
        })
      )
    }
  } else {
    const period = periods[0]
    const sie = await generateSIEExport(supabase, companyId, {
      fiscal_period_id: period.id,
      company_name: company.company_name || 'Unknown',
      org_number: company.org_number,
      entity_type: company.entity_type,
    })
    zip.file('bokforing.se', sie)

    const reports = await generatePeriodReports(supabase, companyId, period)
    const rapporter = zip.folder('rapporter')!
    writeReports(rapporter, reports)
  }

  if (options.include_documents !== false) {
    await writeDocuments(zip, supabase, companyId, periods, options.scope)
  }

  if (options.scope === 'all') {
    await writeSieSourceFiles(zip, supabase, companyId, options.include_documents !== false)
    await writeMasterData(zip, supabase, companyId)
  }

  const revision = zip.folder('revision')!

  const auditFilters = archiveAuditRange(options.scope === 'period' ? periods[0] : undefined)
  const auditEntries = await fetchAllAuditEntries(supabase, companyId, auditFilters)
  revision.file('behandlingshistorik.json', JSON.stringify(auditEntries, null, 2))

  const systemDoc = await buildSystemDoc(supabase, companyId, periods, options.scope)
  revision.file('systemdokumentation.json', JSON.stringify(systemDoc, null, 2))

  return zip.generateAsync({ type: 'arraybuffer' })
}

function archiveAuditRange(period?: FiscalPeriodRow) {
  return period ? { from_date: period.period_start, to_date: `${period.period_end}T23:59:59.999Z` } : {}
}

function archiveCount(value: unknown): number {
  const count = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
    throw new Error('Kunde inte beräkna arkivets storlek.')
  }
  return count
}

/** Count on the server. No arrays of voucher IDs are transferred. */
export async function estimateArchiveSize(
  supabase: SupabaseClient,
  companyId: string,
  scope: ArchiveScope,
  periodId?: string,
  includeDocuments = true,
): Promise<{ total_bytes: number; document_bytes: number; document_count: number }> {
  if (scope === 'period' && !periodId) throw new Error('period_id is required for scope=period')
  const period = scope === 'period' ? await fetchSinglePeriod(supabase, companyId, periodId!) : undefined
  const range = archiveAuditRange(period)
  const entries = supabase.from('journal_entries').select('id', { head: true, count: 'exact' })
    .eq('company_id', companyId).in('status', ['posted', 'reversed'])
  if (period) entries.eq('fiscal_period_id', period.id)
  const audit = supabase.from('audit_log').select('id', { head: true, count: 'exact' })
    .eq('company_id', companyId)
  if (range.from_date && range.to_date) audit.gte('created_at', range.from_date).lte('created_at', range.to_date)

  const [vouchers, history, documents] = await Promise.all([
    entries, audit,
    includeDocuments ? supabase.rpc('archive_document_totals', {
      p_company_id: companyId, p_period_id: period?.id ?? null,
    }) : null,
  ])
  if (vouchers.error || history.error || documents?.error) throw new Error('Kunde inte beräkna arkivets storlek.')
  const documentBytes = includeDocuments ? archiveCount(documents?.data?.[0]?.document_bytes) : 0
  const count = includeDocuments ? archiveCount(documents?.data?.[0]?.document_count) : 0
  const total = ARCHIVE_OVERHEAD_BYTES + documentBytes + count * BYTES_PER_DOCUMENT_MANIFEST_ENTRY
    + archiveCount(vouchers.count) * BYTES_PER_VOUCHER + archiveCount(history.count) * BYTES_PER_AUDIT_RECORD
  return { total_bytes: archiveCount(total), document_bytes: documentBytes, document_count: count }
}

async function fetchCompany(supabase: SupabaseClient, companyId: string): Promise<CompanyInfo> {
  const { data } = await supabase
    .from('company_settings')
    .select('company_name, org_number, moms_period, entity_type')
    .eq('company_id', companyId)
    .single()

  if (!data) {
    throw new Error('Company settings not found')
  }
  return data as CompanyInfo
}

async function fetchSinglePeriod(
  supabase: SupabaseClient,
  companyId: string,
  periodId: string
): Promise<FiscalPeriodRow> {
  const { data } = await supabase
    .from('fiscal_periods')
    .select('id, period_start, period_end, opening_balance_entry_id')
    .eq('id', periodId)
    .eq('company_id', companyId)
    .single()

  if (!data) {
    throw new Error('Fiscal period not found')
  }
  return data as FiscalPeriodRow
}

async function fetchAllPeriods(
  supabase: SupabaseClient,
  companyId: string
): Promise<FiscalPeriodRow[]> {
  const rows = await fetchArchiveRows<FiscalPeriodRow>(({ from, to }) =>
    supabase
      .from('fiscal_periods')
      .select('id, period_start, period_end, opening_balance_entry_id', { count: 'exact' })
      .eq('company_id', companyId)
      .order('period_start', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to)
  )
  return rows
}

async function generatePeriodReports(
  supabase: SupabaseClient,
  companyId: string,
  period: FiscalPeriodRow
): Promise<PeriodReports> {
  const [trialBalance, incomeStatement, balanceSheet, generalLedger, journalRegister] =
    await Promise.all([
      generateTrialBalance(supabase, companyId, period.id),
      generateIncomeStatement(supabase, companyId, period.id),
      generateBalanceSheet(supabase, companyId, period.id),
      generateGeneralLedger(supabase, companyId, period.id),
      generateJournalRegister(supabase, companyId, period.id),
    ])

  const startDate = new Date(period.period_start)
  // Annual VAT for an archive must cover the whole räkenskapsår, which may be
  // extended/shortened — pass the fiscal period so the span isn't truncated to
  // the calendar year that period_start happens to fall in.
  const vatDeclaration = await calculateVatDeclaration(
    supabase,
    companyId,
    'yearly',
    startDate.getFullYear(),
    1,
    'accrual',
    { fiscalPeriodId: period.id }
  )

  return { trialBalance, incomeStatement, balanceSheet, generalLedger, journalRegister, vatDeclaration }
}

function writeReports(folder: JSZip, reports: PeriodReports): void {
  folder.file('saldobalans.json', JSON.stringify(reports.trialBalance, null, 2))
  folder.file('resultatrakning.json', JSON.stringify(reports.incomeStatement, null, 2))
  folder.file('balansrakning.json', JSON.stringify(reports.balanceSheet, null, 2))
  folder.file('huvudbok.json', JSON.stringify(reports.generalLedger, null, 2))
  folder.file('grundbok.json', JSON.stringify(reports.journalRegister, null, 2))
  if (reports.vatDeclaration) {
    const review = reports.vatDeclaration.reconciliation?.eu_accounts_to_review
    if (review?.length) {
      folder.file('momsdeklaration-kontroll.txt', `Konto ${review.join(', ')}. ${REVIEW_EU_MESSAGE}\n`)
    }
    folder.file('momsdeklaration.json', JSON.stringify(reports.vatDeclaration, null, 2))
  }
}

async function writeDocuments(
  zip: JSZip,
  supabase: SupabaseClient,
  companyId: string,
  periods: FiscalPeriodRow[],
  scope: ArchiveScope
): Promise<void> {
  const dokument = zip.folder('dokument')!
  const manifest: DocumentManifestEntry[] = []

  try {
    const documents = await fetchArchiveRows<DocumentRow>(({ from, to }) =>
      supabase
        .from('document_attachments')
        .select(
          'id, file_name, storage_path, journal_entry_id, sha256_hash, version, digitization_date, upload_source, mime_type, file_size_bytes, journal_entries:journal_entry_id(voucher_number, voucher_series, entry_date)',
          { count: 'exact' },
        )
        .eq('company_id', companyId)
        .not('journal_entry_id', 'is', null)
        .order('id', { ascending: true }).range(from, to)
    )

    if (documents.length > 0) {
      const entryIdToPeriodId = await buildEntryToPeriodMap(supabase, companyId, periods, scope)

      const inScopeDocuments =
        scope === 'period'
          ? documents.filter((d) => d.journal_entry_id && entryIdToPeriodId.has(d.journal_entry_id))
          : documents.filter((d) => d.journal_entry_id) // all-mode: keep every linked doc

      // Track used paths so we can disambiguate collisions (two documents with
      // identical voucher prefix + filename) by appending a short id suffix.
      const usedPaths = new Set<string>()

      for (const doc of inScopeDocuments) {
        const fiscalPeriodId = doc.journal_entry_id
          ? entryIdToPeriodId.get(doc.journal_entry_id) ?? null
          : null

        const entryInfo = extractJoinedEntry(doc.journal_entries)
        const voucherLabel = formatVoucherLabel(entryInfo)
        const zipPath = buildDocumentZipPath(doc, voucherLabel, entryInfo?.entry_date ?? null, usedPaths)

        const baseManifest: Omit<DocumentManifestEntry, 'status'> = {
          document_id: doc.id,
          file_name: doc.file_name,
          storage_path: doc.storage_path,
          sha256_hash: doc.sha256_hash,
          journal_entry_id: doc.journal_entry_id,
          fiscal_period_id: fiscalPeriodId,
          version: doc.version,
          digitization_date: doc.digitization_date,
          upload_source: doc.upload_source,
          mime_type: doc.mime_type,
          file_size_bytes: doc.file_size_bytes,
          voucher_number: voucherLabel,
          entry_date: entryInfo?.entry_date ?? null,
          zip_path: zipPath,
        }

        try {
          const { data: fileData, error } = await supabase.storage
            .from('documents')
            .download(doc.storage_path)

          if (error || !fileData) {
            manifest.push({
              ...baseManifest,
              status: 'error',
              error: error?.message || 'Download returned no data',
            })
            continue
          }

          const buffer = await fileData.arrayBuffer()
          if (doc.file_size_bytes != null && doc.file_size_bytes !== buffer.byteLength) {
            throw new Error('Bilagans storlek stämmer inte med registret.')
          }
          const hash = createHash('sha256').update(new Uint8Array(buffer)).digest('hex')
          if (hash !== doc.sha256_hash?.toLowerCase()) {
            throw new Error('Bilagans kontrollsumma stämmer inte med registret.')
          }
          // zipPath is fully qualified (`dokument/<year>/<voucher>_<file>` etc.),
          // so write at the archive root — calling `dokument.file(zipPath)`
          // would double-prefix to `dokument/dokument/...`.
          zip.file(zipPath, buffer)
          manifest.push({ ...baseManifest, status: 'downloaded' })
        } catch (err) {
          manifest.push({
            ...baseManifest,
            status: 'error',
            error: err instanceof Error ? err.message : 'Unknown error',
          })
        }
      }
    }
  } catch (error) {
    throw new Error('Dokumentregistret kunde inte läsas.', { cause: error })
  }
  if (manifest.some(row => row.status !== 'downloaded')) {
    if (scope === 'all') throw new Error('Alla dokument kunde inte hämtas.')
    zip.file('OFULLSTÄNDIGT.txt', 'Dokument saknas. Läs dokument/manifest.json och försök igen.')
  }

  dokument.file('manifest.json', JSON.stringify(manifest, null, 2))
}

/**
 * PostgREST returns a many-to-one embedded resource as either an object or an
 * array depending on schema introspection (FK is unique vs not). Normalize.
 */
function extractJoinedEntry(
  raw: DocumentRow['journal_entries']
): { voucher_number: number | null; voucher_series: string | null; entry_date: string | null } | null {
  if (!raw) return null
  if (Array.isArray(raw)) return raw[0] ?? null
  return raw
}

/**
 * Format the voucher label as `<series><number>` (e.g. `A23`, `B12`). Returns
 * null if the entry is a draft (no voucher_number assigned yet), in which case
 * the doc is treated as orphaned in the ZIP layout.
 */
function formatVoucherLabel(
  entry: { voucher_number: number | null; voucher_series: string | null } | null
): string | null {
  if (!entry || entry.voucher_number == null) return null
  const series = entry.voucher_series ?? ''
  return `${series}${entry.voucher_number}`
}

/**
 * Build the in-ZIP path for a document.
 *
 *   - Linked to a posted entry with a date: `dokument/<year>/<voucher>_<file>`
 *   - Linked to a posted entry without a date (defensive): `dokument/_okant-ar/<voucher>_<file>`
 *   - Orphan (no entry) or draft (no voucher_number): `dokument/_okopplade/<file>`
 *
 * Collisions are resolved by appending `_<short-id>` before the file extension.
 */
function buildDocumentZipPath(
  doc: { id: string; file_name: string },
  voucherLabel: string | null,
  entryDate: string | null,
  usedPaths: Set<string>
): string {
  const safeName = sanitizeFileName(doc.file_name || `${doc.id}.bin`)

  let folder: string
  let prefix: string
  if (voucherLabel) {
    const year = entryDate ? new Date(entryDate).getUTCFullYear() : NaN
    folder = Number.isFinite(year) ? `dokument/${year}` : 'dokument/_okant-ar'
    prefix = `${voucherLabel}_`
  } else {
    folder = 'dokument/_okopplade'
    prefix = ''
  }

  const candidate = `${folder}/${prefix}${safeName}`
  const pathKey = (path: string) => path.normalize('NFC').toLowerCase()
  if (!usedPaths.has(pathKey(candidate))) {
    usedPaths.add(pathKey(candidate))
    return candidate
  }

  // Collision — disambiguate with a short id suffix before the extension.
  const dotIdx = safeName.lastIndexOf('.')
  const stem = dotIdx > 0 ? safeName.slice(0, dotIdx) : safeName
  const ext = dotIdx > 0 ? safeName.slice(dotIdx) : ''
  const suffix = doc.id.slice(0, 8)
  let disambiguated = `${folder}/${prefix}${stem}_${suffix}${ext}`
  // Short UUID prefixes can coincide, and an original name can already
  // contain the suffix. JSZip silently replaces an existing entry.
  let index = 2
  while (usedPaths.has(pathKey(disambiguated))) {
    disambiguated = `${folder}/${prefix}${stem}_${suffix}_${index++}${ext}`
  }
  usedPaths.add(pathKey(disambiguated))
  return disambiguated
}

interface SieImportRow {
  id: string
  filename: string | null
  file_hash: string | null
  file_storage_path: string | null
  org_number: string | null
  company_name: string | null
  sie_type: number | null
  fiscal_year_start: string | null
  fiscal_year_end: string | null
  accounts_count: number | null
  transactions_count: number | null
  status: string | null
  fiscal_period_id: string | null
  imported_at: string | null
  created_at: string | null
}

interface SieSourceManifestEntry {
  import_id: string
  filename: string | null
  storage_path: string | null
  sha256_hash: string | null
  sie_type: number | null
  fiscal_year_start: string | null
  fiscal_year_end: string | null
  imported_at: string | null
  status: 'downloaded' | 'missing' | 'skipped'
  zip_file_name: string | null
  error?: string
}

/**
 * Copy raw imported SIE files from the `sie-files` storage bucket into the
 * archive under `sie/original/`. Preserves the byte-identical source that the
 * user uploaded (vs the `sie/<period>.se` files which Nordklart re-generates from
 * the current journal entries).
 *
 * `sie/imports.json` and `sie/account_mappings.json` are written regardless of
 * `includeFiles` — they're small and critical for reconstructing the import
 * history. Blob download is gated behind `includeFiles` since the files can be
 * large and share the documents opt-out.
 */
async function writeSieSourceFiles(
  zip: JSZip,
  supabase: SupabaseClient,
  companyId: string,
  includeFiles: boolean
): Promise<void> {
  const sieFolder = zip.folder('sie')!

  try {
    const imports = await fetchArchiveRows<SieImportRow>(({ from, to }) =>
      supabase
        .from('sie_imports')
        .select(
          'id, filename, file_hash, file_storage_path, org_number, company_name, sie_type, fiscal_year_start, fiscal_year_end, accounts_count, transactions_count, status, fiscal_period_id, imported_at, created_at',
          { count: 'exact' },
        )
        .eq('company_id', companyId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    )

    sieFolder.file('imports.json', JSON.stringify(imports, null, 2))

    const manifest: SieSourceManifestEntry[] = []

    if (includeFiles && imports.length > 0) {
      const originalFolder = sieFolder.folder('original')!

      for (const imp of imports) {
        if (!imp.file_storage_path) {
          manifest.push({
            import_id: imp.id,
            filename: imp.filename,
            storage_path: null,
            sha256_hash: imp.file_hash,
            sie_type: imp.sie_type,
            fiscal_year_start: imp.fiscal_year_start,
            fiscal_year_end: imp.fiscal_year_end,
            imported_at: imp.imported_at,
            status: 'skipped',
            zip_file_name: null,
            error: 'No storage path on record',
          })
          continue
        }

        const zipFileName = `${imp.id}_${sanitizeFileName(imp.filename || `${imp.id}.se`)}`

        try {
          const { data: fileData, error } = await supabase.storage
            .from('sie-files')
            .download(imp.file_storage_path)

          if (error || !fileData) {
            manifest.push({
              import_id: imp.id,
              filename: imp.filename,
              storage_path: imp.file_storage_path,
              sha256_hash: imp.file_hash,
              sie_type: imp.sie_type,
              fiscal_year_start: imp.fiscal_year_start,
              fiscal_year_end: imp.fiscal_year_end,
              imported_at: imp.imported_at,
              status: 'missing',
              zip_file_name: null,
              error: error?.message || 'Download returned no data',
            })
            continue
          }

          const buffer = await fileData.arrayBuffer()
          originalFolder.file(zipFileName, buffer)
          manifest.push({
            import_id: imp.id,
            filename: imp.filename,
            storage_path: imp.file_storage_path,
            // file_hash identifies decoded SIE text. The archive stores the original bytes.
            sha256_hash: createHash('sha256').update(new Uint8Array(buffer)).digest('hex'),
            sie_type: imp.sie_type,
            fiscal_year_start: imp.fiscal_year_start,
            fiscal_year_end: imp.fiscal_year_end,
            imported_at: imp.imported_at,
            status: 'downloaded',
            zip_file_name: zipFileName,
          })
        } catch (err) {
          manifest.push({
            import_id: imp.id,
            filename: imp.filename,
            storage_path: imp.file_storage_path,
            sha256_hash: imp.file_hash,
            sie_type: imp.sie_type,
            fiscal_year_start: imp.fiscal_year_start,
            fiscal_year_end: imp.fiscal_year_end,
            imported_at: imp.imported_at,
            status: 'missing',
            zip_file_name: null,
            error: err instanceof Error ? err.message : 'Unknown error',
          })
        }
      }

      originalFolder.file('manifest.json', JSON.stringify(manifest, null, 2))
    }

    const mappings = await fetchArchiveRows<Record<string, unknown>>(({ from, to }) =>
      supabase
        .from('sie_account_mappings')
        .select('*', { count: 'exact' })
        .eq('company_id', companyId)
        .order('id', { ascending: true })
        .range(from, to)
    )
    sieFolder.file('account_mappings.json', JSON.stringify(mappings, null, 2))
    if (manifest.some(row => row.status === 'missing')) throw new Error('SIE-original saknas.')
  } catch (error) {
    throw new Error('SIE-underlaget kunde inte hämtas.', { cause: error })
  }
}

/**
 * Dump structured master data as JSON under `data/`. These records are implicit
 * in the SIE export (as journal entries) but not recoverable as domain objects
 * without this dump — critical for disaster recovery of a company's state.
 */
async function writeMasterData(
  zip: JSZip,
  supabase: SupabaseClient,
  companyId: string
): Promise<void> {
  const data = zip.folder('data')!

  const tables: Array<{ name: string; file: string; orderBy?: string; parent?: 'invoices' | 'supplier_invoices' | 'receipts' }> = [
    { name: 'customers', file: 'customers.json', orderBy: 'created_at' },
    { name: 'suppliers', file: 'suppliers.json', orderBy: 'created_at' },
    { name: 'invoices', file: 'invoices.json', orderBy: 'invoice_date' },
    { name: 'invoice_items', file: 'invoice_items.json', parent: 'invoices' },
    { name: 'invoice_payments', file: 'invoice_payments.json', orderBy: 'payment_date' },
    { name: 'supplier_invoices', file: 'supplier_invoices.json', orderBy: 'invoice_date' },
    { name: 'supplier_invoice_items', file: 'supplier_invoice_items.json', parent: 'supplier_invoices' },
    { name: 'receipts', file: 'receipts.json', orderBy: 'receipt_date' },
    { name: 'receipt_line_items', file: 'receipt_line_items.json', parent: 'receipts' },
    { name: 'transactions', file: 'transactions.json', orderBy: 'date' },
    { name: 'mapping_rules', file: 'mapping_rules.json' },
    { name: 'categorization_templates', file: 'categorization_templates.json' },
    { name: 'bank_file_imports', file: 'bank_file_imports.json', orderBy: 'created_at' },
    { name: 'company_settings', file: 'company_settings.json' },
  ]

  const manifest: Array<{file: string; rows: number; bytes: number}> = []
  for (const table of tables) {
    const rows = await fetchArchiveRows<unknown>(({ from, to }) => {
      const columns = table.parent ? `*,aggregate_parent:${table.parent}!inner(company_id)` as const : '*'
      const companyFilter = table.parent ? 'aggregate_parent.company_id' : 'company_id'
      let query = supabase.from(table.name).select(columns, { count: 'exact' }).eq(companyFilter, companyId)
      if (table.orderBy) query = query.order(table.orderBy, { ascending: true })
      return query.order('id', { ascending: true }).range(from, to)
    })
    if (table.parent) {
      for (const row of rows) {
        if (row && typeof row === 'object' && 'aggregate_parent' in row) delete row.aggregate_parent
      }
    }
    const contents = JSON.stringify(rows, null, 2)
    data.file(table.file, contents)
    manifest.push({file: table.file, rows: rows.length, bytes: Buffer.byteLength(contents, 'utf8')})
  }
  zip.file('revision/register.json', JSON.stringify(manifest, null, 2))
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120)
}

async function buildEntryToPeriodMap(
  supabase: SupabaseClient,
  companyId: string,
  periods: FiscalPeriodRow[],
  scope: ArchiveScope
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const periodIds = periods.map((p) => p.id)
  if (periodIds.length === 0) return map

  const entries = await fetchArchiveRows<{ id: string; fiscal_period_id: string }>(({ from, to }) => {
    let query = supabase
      .from('journal_entries')
      .select('id, fiscal_period_id', { count: 'exact' })
      .eq('company_id', companyId)
      .in('status', ['posted', 'reversed'])
    query = scope === 'period'
      ? query.eq('fiscal_period_id', periodIds[0])
      : query.in('fiscal_period_id', periodIds)
    return query.order('id', { ascending: true }).range(from, to)
  })

  for (const entry of entries) {
    map.set(entry.id, entry.fiscal_period_id)
  }
  return map
}

async function fetchAllAuditEntries(
  supabase: SupabaseClient,
  companyId: string,
  filters: { from_date?: string; to_date?: string }
): Promise<AuditLogEntry[]> {
  // The audit service takes pages, not offsets. If PostgREST imposes a
  // smaller cap, use its actual first page length for subsequent requests.
  let pageSize = 500
  return fetchArchiveRows<AuditLogEntry>(async ({ from }) => {
    if (from % pageSize !== 0) throw new Error('Sidstorleken för behandlingshistoriken ändrades.')
    const result = await getAuditLog(supabase, companyId, { ...filters, page: 1 + from / pageSize, pageSize })
    if (from === 0 && result.data.length > 0) pageSize = result.data.length
    return { ...result, error: null }
  })
}

async function buildSystemDoc(
  supabase: SupabaseClient,
  companyId: string,
  periods: FiscalPeriodRow[],
  scope: ArchiveScope
): Promise<Record<string, unknown>> {
  const [accounts, voucherSeries] = await Promise.all([
    fetchArchiveRows<{ account_number: string }>(({ from, to }) => supabase
      .from('chart_of_accounts')
      .select('account_number, account_name, account_type, is_active', { count: 'exact' })
      .eq('company_id', companyId)
      .order('account_number').order('id').range(from, to), row => row.account_number),
    fetchArchiveRows<{ voucher_series: string; last_number: number; fiscal_period_id: string }>(({ from, to }) => {
      let query = supabase.from('voucher_sequences')
        .select('voucher_series, last_number, fiscal_period_id', { count: 'exact' })
        .eq('company_id', companyId)
      if (scope === 'period') query = query.eq('fiscal_period_id', periods[0].id)
      return query.order('id').range(from, to)
    }, row => JSON.stringify([row.fiscal_period_id, row.voucher_series])),
  ])

  const branding = getBranding()
  return {
    system: {
      name: branding.appName.toLowerCase(),
      description: 'Bokforingssystem for enskild firma och aktiebolag',
      url: branding.appUrl,
    },
    kontoplan: {
      standard: 'BAS 2026',
      accounts,
    },
    verifikationsserier: voucherSeries.map(
      (vs) => ({
        serie: vs.voucher_series,
        senaste_nummer: vs.last_number,
        fiscal_period_id: vs.fiscal_period_id ?? null,
      })
    ),
    behorighetskontroll: {
      description: 'Rollbaserad atkomstkontroll med owner/admin/member/viewer',
      mfa_stod: true,
      rls_aktiv: true,
    },
    arkivering: {
      lagringstid_ar: 7,
      format: 'WORM (Write Once, Read Many)',
      integritetskontroll: 'SHA-256 hashning vid uppladdning, regelbunden verifiering',
      lagringsplats: 'Supabase Storage (krypterad)',
    },
    integrationer: {
      bank: 'Enable Banking (PSD2)',
      email: 'Resend',
      export_format: 'SIE4',
    },
    generated_at: new Date().toISOString(),
    fiscal_periods: periods.map((p) => ({
      id: p.id,
      start: p.period_start,
      end: p.period_end,
    })),
  }
}

function periodLabel(period: FiscalPeriodRow): string {
  return `${period.period_start}_${period.period_end}`
}
