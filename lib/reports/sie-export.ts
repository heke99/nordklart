import { SieExportConflict } from '@/lib/reports/sie-conflict'
import { classifyAccount } from '@/lib/bookkeeping/account-classifier'
import { roundOre } from '@/lib/money'
import { isValidSruCode, sruCodeForAccount, type SruEntityType } from '@/lib/reports/sru/account-sru'
import type { SupabaseClient } from '@supabase/supabase-js'
import { countedRows } from '@/lib/supabase/counted-rows'
import { getBranding } from '@/lib/branding/service'
import { getOpeningBalances } from './opening-balances'
import type { SIEExportOptions, JournalEntry, JournalEntryLine, BASAccount } from '@/types'

// The whole current year stays in memory during export. Keep the two
// line projections in sync, including extra dimensions from SIE imports.
const lineFields = 'account_number,debit_amount,credit_amount,line_description,cost_center,project,dimensions'
type SieLine = Pick<JournalEntryLine, 'account_number' | 'debit_amount' | 'credit_amount' |
  'line_description' | 'cost_center' | 'project' | 'dimensions'>
type SieEntry = Pick<JournalEntry, 'id' | 'entry_date' | 'voucher_series' | 'voucher_number' |
  'description' | 'source_type' | 'reverses_id'> & {
  lines: SieLine[]
  line_count: { count: number }[]
}

type VoucherKey = Pick<SieEntry, 'id' | 'voucher_series' | 'voucher_number'>

async function readVoucherPages(supabase: SupabaseClient, companyId: string, periodId: string) {
  const keys = await countedRows<VoucherKey>(({ from, to }) => supabase
    .from('journal_entries')
    .select('id,voucher_series,voucher_number', { count: 'exact' })
    .eq('company_id', companyId).eq('fiscal_period_id', periodId)
    .in('status', ['posted', 'reversed'])
    .order('voucher_series').order('voucher_number').order('id')
    .range(from, to))

  const entries: SieEntry[] = []
  for (let start = 0; start < keys.length;) {
    const first = keys[start]
    // Positive voucher numbers are unique within a company, period and
    // series. Use the indexed interval even when there are gaps. Fall back
    // to short ID lists for unnumbered entries, keeping request URLs small.
    const numbered = !!first.voucher_series && first.voucher_number > 0
    let end = start + 1
    if (numbered) {
      while (end < keys.length && end - start < 1000 &&
        keys[end].voucher_series === first.voucher_series && keys[end].voucher_number > 0) end++
    } else {
      end = Math.min(start + 100, keys.length)
    }
    const group = keys.slice(start, end)
    const page = await countedRows<SieEntry>(({ from, to }) => {
      let query = supabase.from('journal_entries')
        .select(
          `id,entry_date,voucher_series,voucher_number,description,source_type,reverses_id,lines:journal_entry_lines(${lineFields}),line_count:journal_entry_lines(count)`,
          { count: 'exact' },
        )
        .eq('company_id', companyId).eq('fiscal_period_id', periodId)
        .in('status', ['posted', 'reversed'])
      query = numbered
        ? query.eq('voucher_series', first.voucher_series)
          .gte('voucher_number', first.voucher_number).lte('voucher_number', keys[end - 1].voucher_number)
        : query.in('id', group.map(key => key.id))
      return query.order('voucher_series').order('voucher_number').order('id').range(from, to)
    })
    if (page.length !== group.length || page.some((row, i) =>
      row.id !== group[i].id || row.voucher_series !== group[i].voucher_series ||
      row.voucher_number !== group[i].voucher_number)) throw new SieExportConflict()
    entries.push(...page)
    start = end
  }
  return entries
}

// A change can leave row counts unchanged, e.g. correcting the opening
// voucher reference. Use the existing company audit triggers to detect
// changes between the independent reads. Keep PostgreSQL's full precision.
// Read the count and marker in the SAME snapshot. The count covers the
// entire append-only company log so Postgres can use the company index.
async function auditStart(supabase: SupabaseClient, companyId: string) {
  const { data, count, error } = await supabase.from('audit_log').select('created_at', { count: 'exact' })
    .eq('company_id', companyId).order('created_at', { ascending: false }).limit(1)
  if (error || !Array.isArray(data) || count == null || !Number.isSafeInteger(count) || count < 0 ||
      data.length !== Math.min(count, 1) ||
      (data.length && (typeof data[0]?.created_at !== 'string' || !Number.isFinite(Date.parse(data[0].created_at))))) {
    throw new Error('SIE-exporten avbröts. Ändringshistoriken kunde inte kontrolleras.')
  }
  return { timestamp: data[0]?.created_at as string | undefined, count }
}

async function verifyExportReads(supabase: SupabaseClient, companyId: string, end: string, since: Awaited<ReturnType<typeof auditStart>>) {
  type Change = {
    id: string
    table_name: string
    old_date: string | null
    new_date: string | null
    old_start: string | null
    new_start: string | null
  }
  // Only dates from the audit records are needed. Never fetch full before
  // and after images. Earlier periods contribute to opening balances.
  const changes = await countedRows<Change>(({ from, to }) => {
    let query = supabase.from('audit_log')
      .select('id,table_name,old_date:old_state->>entry_date,new_date:new_state->>entry_date,old_start:old_state->>period_start,new_start:new_state->>period_start', { count:'exact' })
      .eq('company_id', companyId)
    if (since.timestamp) query = query.gt('created_at', since.timestamp)
    return query.order('created_at').order('id').range(from, to)
  })
  for (const change of changes) {
    if (!['journal_entries', 'fiscal_periods', 'chart_of_accounts', 'cost_centers', 'projects', 'journal_entry_lines'].includes(change.table_name)) continue
    const dates = change.table_name === 'journal_entries' ? [change.old_date, change.new_date]
      : change.table_name === 'fiscal_periods' ? [change.old_start, change.new_start] : []
    const known = dates.filter((value): value is string => value != null)
    if (!known.length || known.some(date => !/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= end)) {
      throw new SieExportConflict()
    }
  }
  // now() reflects transaction start. A late commit with an earlier or equal
  // timestamp is missing from changes. Count AFTER the last page, never
  // before it, so another concurrent write cannot conceal that gap.
  const final = await auditStart(supabase, companyId)
  if (final.count !== since.count + changes.length) throw new SieExportConflict()
}

function withoutClosings(entries: SieEntry[]): SieEntry[] {
  const closingIds = new Set(entries
    .filter(entry => entry.source_type === 'year_end' || entry.source_type === 'year_end_closing')
    .map(entry => entry.id))
  return entries.filter(entry =>
    !closingIds.has(entry.id) && (!entry.reverses_id || !closingIds.has(entry.reverses_id)))
}

function sanitizeProgramName(str: string): string {
  return str.replace(/"/g, '').replace(/[\r\n]/g, ' ').substring(0, 60)
}

/**
 * Generate SIE4 export file
 *
 * SIE (Standard Import Export) is the Swedish standard format for
 * transferring accounting data between systems.
 *
 * Format: CP437 encoded text file (we'll use UTF-8 as modern systems accept it)
 * Line format: #TAG field1 field2 ...
 */
export async function generateSIEExport(
  supabase: SupabaseClient,
  companyId: string,
  options: SIEExportOptions
): Promise<string> {
  const since = await auditStart(supabase, companyId)

  // Fetch fiscal period
  const { data: period } = await supabase
    .from('fiscal_periods')
    .select('period_start,period_end,opening_balance_entry_id')
    .eq('id', options.fiscal_period_id)
    .eq('company_id', companyId)
    .single()

  if (!period) {
    throw new Error('Fiscal period not found')
  }

  // Fetch previous fiscal year for #RAR -1 (per SIE spec, both years should
  // be present). Fail closed (I23): a QUERY error must block the export —
  // writing a file with silently-missing RAR -1/UB -1/RES -1 would look
  // valid but be wrong. "No prior period exists" is a legitimate result.
  const { data: prevPeriod, error: prevPeriodError } = await supabase
    .from('fiscal_periods')
    .select('id, period_start, period_end')
    .eq('company_id', companyId)
    .lt('period_end', period.period_start)
    .order('period_end', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (prevPeriodError) {
    throw new Error(
      `SIE-exporten avbröts: föregående räkenskapsår kunde inte läsas (${prevPeriodError.message}). ` +
        `En fil utan korrekta #RAR -1/#UB -1/#RES -1 skulle se giltig ut men vara ofullständig.`
    )
  }

  // Include inactive records in the lookup. Only references present in the
  // exported years can tell us which retired accounts still need a #KONTO.
  type SieAccount = Pick<BASAccount, 'id' | 'account_number' | 'account_name' | 'sru_code' | 'is_active'>
  const accounts = await countedRows<SieAccount>(({ from, to }) =>
    supabase
      .from('chart_of_accounts')
      .select('id, account_number, account_name, sru_code, is_active', { count: 'exact' })
      .eq('company_id', companyId)
      .order('account_number').order('id')
      .range(from, to)
  )

  // Page only the keys before embedding lines. With a large period the
  // planner may otherwise aggregate lines for the entire year before it
  // sorts the vouchers and applies each page's LIMIT.
  const postedEntries = await readVoucherPages(supabase, companyId, options.fiscal_period_id)

  // The opening voucher is represented by #IB. Repeating it in #VER also
  // doubles cash and equity in #UB and after re-import.
  const movements = options.exclude_year_end_closing ? withoutClosings(postedEntries) : postedEntries
  const entries = period.opening_balance_entry_id
    ? movements.filter(entry => entry.id !== period.opening_balance_entry_id)
    : movements

  // Large embedded relations are independently capped by PostgREST.
  // Compare the embedded count even for balanced entries: the omitted tail
  // could be a balanced pair of postings, at any configured row limit.
  for (const entry of entries) {
    const expected = entry.line_count?.[0]?.count
    if (!Array.isArray(entry.lines) || !entry.lines.length ||
        !Number.isSafeInteger(expected) || expected < entry.lines.length) {
      throw new Error('SIE-exporten avbröts: verifikationsrader saknas.')
    }
    if (entry.lines.length < expected) {
      const all = await countedRows<SieLine & Pick<JournalEntryLine, 'id'>>(({ from, to }) =>
        supabase.from('journal_entry_lines')
          .select(`id,${lineFields},journal_entries!inner(company_id)`, { count: 'exact' })
          .eq('journal_entries.company_id', companyId).eq('journal_entry_id', entry.id)
          .order('sort_order').order('id').range(from, to))
      if (all.length !== expected) {
        throw new Error('SIE-exporten avbröts: verifikationsrader saknas.')
      }
      entry.lines = all
    }
    const balance = entry.lines.reduce((net, row) =>
      net + Number(row.debit_amount) - Number(row.credit_amount), 0)
    if (!Number.isFinite(balance) || roundOre(balance) !== 0) {
      throw new Error('SIE-exporten avbröts: verifikationen är ofullständig eller obalanserad.')
    }
  }

  const dimensions = async (table: 'cost_centers' | 'projects', used: Set<string>) => {
    const rows = await countedRows<{ id: string; code: string; name: string; is_active: boolean }>(({ from, to }) =>
      supabase.from(table).select('id, code, name, is_active', { count: 'exact' })
        .eq('company_id', companyId)
        .order('code').order('id').range(from, to))
    const available = new Set(rows.map(row => row.code))
    if ([...used].some(code => !available.has(code))) {
      const missing = table === 'projects' ? 'projekt' : 'kostnadsställe'
      throw new Error(`SIE-exporten avbröts. Ett ${missing} på en verifikation saknas i registret. Kontrollera registret och försök igen.`)
    }
    return rows.filter(row => row.is_active !== false || used.has(row.code))
  }

  const sruEntity: SruEntityType = options.entity_type === 'enskild_firma' ? 'enskild_firma' : 'aktiebolag'

  const lines: string[] = []
  const now = new Date()

  // === Header ===
  lines.push('#FLAGGA 0')
  lines.push('#FORMAT PC8')
  lines.push('#SIETYP 4')
  const programName = sanitizeProgramName(options.program_name || getBranding().appName)
  lines.push(`#PROGRAM "${programName}" "1.0"`)
  lines.push(`#GEN ${formatSIEDate(now)}`)

  if (options.org_number) {
    lines.push(`#ORGNR ${options.org_number}`)
  }

  lines.push(`#FNAMN "${escapeQuotes(options.company_name)}"`)

  // === Fiscal year ===
  // #RAR 0 = current year, #RAR -1 = previous year (both should be present per spec)
  // Use date strings directly to avoid timezone conversion issues
  lines.push(`#RAR 0 ${dateStringToSIE(period.period_start)} ${dateStringToSIE(period.period_end)}`)

  if (prevPeriod) {
    lines.push(`#RAR -1 ${dateStringToSIE(prevPeriod.period_start)} ${dateStringToSIE(prevPeriod.period_end)}`)
  }

  // === Dimension definitions ===
  // SIE standard: dimension 1 = kostnadsställe, dimension 6 = projekt
  const usedCostCenters = new Set<string>()
  const usedProjects = new Set<string>()
  const usedAccounts = new Set<string>()
  const movementBalances = new Map<string, number>()

  // Non-standard dimensions preserved from imports (line.dimensions jsonb):
  // declare their #DIM and #OBJEKT records too so the round-trip
  // import → export → re-import keeps all dimension metadata (I22).
  const extraDimObjects = new Map<string, Set<string>>()
  for (const entry of entries) {
    for (const line of entry.lines) {
      usedAccounts.add(line.account_number)
      const current = movementBalances.get(line.account_number) ?? 0
      const netAmount = Number(line.debit_amount) - Number(line.credit_amount)
      movementBalances.set(line.account_number, roundOre(current + netAmount))
      if (line.cost_center) usedCostCenters.add(line.cost_center)
      if (line.project) usedProjects.add(line.project)
      const dims = line.dimensions
      if (!dims) continue
      for (const [dim, code] of Object.entries(dims)) {
        if (dim === '1' || dim === '6') continue
        if (typeof code !== 'string' || code.length === 0) continue
        if (!extraDimObjects.has(dim)) extraDimObjects.set(dim, new Set())
        extraDimObjects.get(dim)!.add(code)
      }
    }
  }

  const costCenters = await dimensions('cost_centers', usedCostCenters)
  const projects = await dimensions('projects', usedProjects)
  if (costCenters.length) {
    lines.push('#DIM 1 "Kostnadsställe"')
  }
  if (projects.length) {
    lines.push('#DIM 6 "Projekt"')
  }
  for (const dim of [...extraDimObjects.keys()].sort((a, b) => Number(a) - Number(b))) {
    lines.push(`#DIM ${dim} "Dimension ${dim}"`)
  }

  // === Dimension objects (#OBJEKT) ===
  for (const cc of costCenters || []) {
    lines.push(`#OBJEKT 1 "${escapeQuotes(cc.code)}" "${escapeQuotes(cc.name)}"`)
  }
  for (const proj of projects || []) {
    lines.push(`#OBJEKT 6 "${escapeQuotes(proj.code)}" "${escapeQuotes(proj.name)}"`)
  }
  for (const [dim, codes] of [...extraDimObjects.entries()].sort(
    ([a], [b]) => Number(a) - Number(b),
  )) {
    for (const code of [...codes].sort()) {
      lines.push(`#OBJEKT ${dim} "${escapeQuotes(code)}" "${escapeQuotes(code)}"`)
    }
  }

  // === Opening balances (IB) ===
  // Routes through getOpeningBalances() so we get the same fallback as trial
  // balance / balance sheet: when opening_balance_entry_id is NULL — which is
  // expected after continuation SIE imports (sie-import.ts skips creating an
  // IB entry once prior posted activity exists) — the compute_prior_opening_
  // balances RPC derives IB from earlier journal lines instead of silently
  // emitting zero #IB records and producing wrong #UB values.
  const openingBalancesByAccount = new Map<string, number>()
  // These independent historical reads can each scan an entire year. Wait
  // for both before emitting any balances, retaining each completeness check.
  const [{ balances: obBalances }, comparative] = await Promise.all([
    getOpeningBalances(supabase, companyId, {
      period_start: period.period_start,
      opening_balance_entry_id: period.opening_balance_entry_id ?? null,
      require_complete: true,
    }).catch(async (readError: unknown) => {
      // A changed page count can interrupt the opening-balance scan
      // before the final audit check. Return the usual retryable conflict
      // only when the change check confirms it. Preserve other read errors.
      try {
        await verifyExportReads(supabase, companyId, period.period_end, since)
      } catch (verificationError) {
        if (verificationError instanceof SieExportConflict) throw verificationError
      }
      throw readError
    }),
    prevPeriod ? supabase.rpc('sie_comparative_result', {
      p_company_id: companyId,
      p_fiscal_period_id: prevPeriod.id,
    }) : null,
  ])

  for (const [accountNumber, { debit, credit }] of obBalances) {
    const amount = roundOre((Number(debit) || 0) - (Number(credit) || 0))
    if (amount === 0) continue
    usedAccounts.add(accountNumber)
    openingBalancesByAccount.set(accountNumber, amount)
  }

  const comparativeResults = new Map<string, number>()
  if (prevPeriod) {
    if (!comparative) throw new Error('SIE-exporten avbröts: jämförelsesaldo saknas.')
    const { data: result, error } = comparative
    if (error) {
      throw new Error(
        `SIE-exporten avbröts: föregående års verifikationer kunde inte läsas (${error.message}). ` +
          '#RES -1 skulle annars saknas eller vara felaktiga.'
      )
    }
    const amounts = result?.movements
    if (!amounts || typeof amounts !== 'object' || Array.isArray(amounts) ||
        result.row_count !== Object.keys(amounts).length) {
      throw new Error('SIE-exporten avbröts: ofullständiga jämförelsesaldon för föregående år.')
    }
    for (const account of Object.keys(amounts).sort()) {
      const value = amounts[account]
      if (!/^[3-9]\d*$/.test(account) || typeof value !== 'string' ||
          !/^-?\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) {
        throw new Error('SIE-exporten avbröts: ogiltigt jämförelsesaldo för föregående år.')
      }
      const movement = roundOre(Number(value))
      if (movement !== 0) {
        usedAccounts.add(account)
        comparativeResults.set(account, movement)
      }
    }
  }

  // === Chart of accounts ===
  function declareAccount(account: Pick<SieAccount, 'account_number' | 'account_name' | 'sru_code'>) {
    lines.push(`#KONTO ${account.account_number} "${escapeQuotes(account.account_name)}"`)

    // #KTYP derived from BAS class: 1 = Tillgång, 2 = Skuld/Eget kapital,
    // 3 = Intäkt. Class 8 includes income and expense accounts.
    const ktyp = accountTypeFromNumber(account.account_number)
    if (ktyp) {
      lines.push(`#KTYP ${account.account_number} ${ktyp}`)
    }

    // #SRU: the code this account reports to on the company's own form
    // (INK2R or NE). A stored code is kept only when it is a real field on
    // that form — older charts were seeded with codes that exist on neither.
    const sru = sruCodeForAccount(account.account_number, sruEntity)
      ?? (isValidSruCode(account.sru_code, sruEntity) ? account.sru_code : null)
    if (sru) {
      lines.push(`#SRU ${account.account_number} ${sru}`)
    }
  }

  for (const account of accounts) {
    if (account.is_active === false && !usedAccounts.has(account.account_number)) continue
    declareAccount(account)
    usedAccounts.delete(account.account_number)
  }
  // A deleted account leaves its number on historical lines, but no name.
  // Only after a complete, counted chart read, use the same neutral label as
  // the trial balance for references still missing a #KONTO declaration.
  for (const number of [...usedAccounts].sort()) {
    if (typeof number !== 'string' || !/^[1-9]\d{3}$/.test(number)) {
      throw new Error('SIE-exporten avbröts. Ett kontonummer utanför kontoplanen är ogiltigt.')
    }
    declareAccount({ account_number: number, account_name: `Konto ${number}`, sru_code: null })
  }

  for (const [accountNumber, amount] of openingBalancesByAccount) {
    lines.push(`#IB 0 ${accountNumber} ${formatAmount(amount)}`)
  }

  // === Journal entries (VER + TRANS) ===
  for (const entry of entries) {
    const entryDate = dateStringToSIE(entry.entry_date)
    const series = entry.voucher_series || 'A'
    const description = escapeQuotes(entry.description)

    lines.push(`#VER "${series}" ${entry.voucher_number} ${entryDate} "${description}"`)
    lines.push('{')

    for (const line of entry.lines) {
      const amount =
        line.debit_amount > 0
          ? line.debit_amount
          : -line.credit_amount

      const lineDesc = line.line_description
        ? ` "${escapeQuotes(line.line_description)}"`
        : ''

      // Build dimension object list for #TRANS line. Dimensions 1/6 come
      // from the denormalized columns; any other imported dimensions are
      // preserved via the jsonb map (round-trip fidelity for SIE files with
      // non-standard dimensions).
      const dimParts: string[] = []
      if (line.cost_center) {
        dimParts.push(`1 "${escapeQuotes(line.cost_center)}"`)
      }
      if (line.project) {
        dimParts.push(`6 "${escapeQuotes(line.project)}"`)
      }
      const extraDims = line.dimensions
      if (extraDims) {
        for (const [dim, code] of Object.entries(extraDims)) {
          if (dim === '1' || dim === '6') continue // already covered by columns
          if (typeof code === 'string' && code.length > 0) {
            dimParts.push(`${dim} "${escapeQuotes(code)}"`)
          }
        }
      }
      const objList = dimParts.length > 0 ? `{${dimParts.join(' ')}}` : '{}'

      lines.push(`\t#TRANS ${line.account_number} ${objList} ${formatAmount(amount)} ${entryDate}${lineDesc}`)
    }

    lines.push('}')
  }

  // === Closing balances (UB for balance sheet, RES for income statement) ===
  // Merge all accounts that have either IB or movements
  const allAccountNumbers = new Set([
    ...openingBalancesByAccount.keys(),
    ...movementBalances.keys(),
  ])

  for (const accountNumber of [...allAccountNumbers].sort()) {
    const accountClass = parseInt(accountNumber[0])
    const ib = openingBalancesByAccount.get(accountNumber) || 0
    const movement = movementBalances.get(accountNumber) || 0

    if (accountClass <= 2) {
      // Balance sheet: UB = IB + movements during period
      const ub = roundOre(ib + movement)
      lines.push(`#UB 0 ${accountNumber} ${formatAmount(ub)}`)
    } else {
      // Income statement: RES = movements only (IB should be zero)
      lines.push(`#RES 0 ${accountNumber} ${formatAmount(movement)}`)
    }
  }

  // === Prior-year balances (#UB -1 / #RES -1) ===
  // #RAR -1 was emitted above whenever a prior period exists — a conforming
  // file must then also carry the prior year's balances:
  //   * #UB -1 equals the current year's #IB 0 by the SIE continuity
  //     invariant (IB(0) = UB(-1)).
  //   * #RES -1 is computed from the prior period's posted P&L movements.
  if (prevPeriod) {
    for (const [accountNumber, amount] of [...openingBalancesByAccount.entries()].sort(
      ([a], [b]) => a.localeCompare(b),
    )) {
      if (parseInt(accountNumber[0]) <= 2) {
        lines.push(`#UB -1 ${accountNumber} ${formatAmount(amount)}`)
      }
    }

    for (const [account, movement] of comparativeResults) {
      lines.push(`#RES -1 ${account} ${formatAmount(movement)}`)
    }
  }

  await verifyExportReads(supabase, companyId, period.period_end, since)
  return lines.join('\r\n') + '\r\n'
}

/**
 * Encode SIE content to actual PC8/CP437 bytes (revision item I20).
 *
 * The file declares `#FORMAT PC8`, so the bytes on the wire must BE CP437 —
 * shipping UTF-8 under a PC8 declaration breaks å/ä/ö in every conforming
 * importer. The mapping mirrors the CP437 decode table in sie-parser.ts.
 * Characters without a CP437 representation are replaced with '?'.
 */
const UNICODE_TO_CP437: Record<string, number> = {
  'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85,
  'å': 0x86, 'ç': 0x87, 'ê': 0x88, 'ë': 0x89, 'è': 0x8a, 'ï': 0x8b,
  'î': 0x8c, 'ì': 0x8d, 'Ä': 0x8e, 'Å': 0x8f, 'É': 0x90, 'æ': 0x91,
  'Æ': 0x92, 'ô': 0x93, 'ö': 0x94, 'ò': 0x95, 'û': 0x96, 'ù': 0x97,
  'ÿ': 0x98, 'Ö': 0x99, 'Ü': 0x9a, 'ø': 0x9b, '£': 0x9c, 'Ø': 0x9d,
  '×': 0x9e, 'ƒ': 0x9f,
  'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5,
  '§': 0x15,
}

export function encodeSieToPc8(content: string): Uint8Array {
  const bytes = new Uint8Array(content.length)
  let n = 0
  for (const ch of content) {
    const code = ch.codePointAt(0)!
    if (code < 0x80) {
      bytes[n++] = code
    } else {
      bytes[n++] = UNICODE_TO_CP437[ch] ?? 0x3f // '?'
    }
  }
  return bytes.subarray(0, n)
}

/**
 * Derive the SIE #KTYP account type from the BAS class digit:
 * 1 → T (Tillgång), 2 → S (Skuld/Eget kapital), 3 → I (Intäkt),
 * 4–8 → K (Kostnad). Unknown/other → null (record omitted).
 */
function accountTypeFromNumber(accountNumber: string): 'T' | 'S' | 'I' | 'K' | null {
  const cls = parseInt(accountNumber?.charAt(0) ?? '', 10)
  if (cls === 1) return 'T'
  if (cls === 2) return 'S'
  if (cls === 3) return 'I'
  if (cls >= 4 && cls <= 8) return classifyAccount(accountNumber).account_type === 'revenue' ? 'I' : 'K'
  return null
}

/**
 * Format a Date object for SIE: YYYYMMDD
 */
function formatSIEDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

/**
 * Convert a "YYYY-MM-DD" date string to SIE format "YYYYMMDD"
 * without going through Date object (avoids timezone issues)
 */
function dateStringToSIE(dateStr: string): string {
  return dateStr.replace(/-/g, '')
}

/**
 * Format amount for SIE (no thousands separator, . as decimal)
 */
function formatAmount(amount: number): string {
  const rounded = roundOre(amount)
  return rounded.toFixed(2)
}

/**
 * Escape double quotes in SIE strings
 */
function escapeQuotes(str: string): string {
  return str.replace(/"/g, '\\"')
}
