import { roundOre } from '@/lib/money'
import { senderProblem } from '../sru/transfer'
import { pensionDeclaration } from './pension'
import { fundIncome, fundIncomeRate, listExistingPeriodiseringsfonder } from '@/lib/bokslut/reserves/periodiseringsfond-service'
import { sruCompanyId } from './identity'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/fetch-all'
import type { FiscalPeriod } from '@/types'
import { fetchPeriodAccountNets } from '@/lib/reports/period-account-nets'
import type {
  INK2Declaration,
  INK2RRutor,
  INK2Rutor,
  INK2SRutor,
  INK2AccountMapping,
  INK2RSRUCode,
} from './types'
import {
  INK2R_ASSET_CODES,
  INK2R_EQUITY_LIABILITY_CODES,
  INK2S_ADDITION_CODES,
  INK2S_ADJUSTABLE_CODES,
  INK2S_DEDUCTION_CODES,
  INK2S_NUMERIC_CODES,
} from './types'
import {
  listTaxDeclarationAdjustments,
  pendingAdjustmentWarnings,
} from '@/lib/tax-declaration/adjustments'
import { buildDeclarationReadiness, issue } from '@/lib/tax-declaration/readiness'

/**
 * INK2 Declaration Engine
 *
 * Generates INK2 (huvudblankett), INK2R (räkenskapsschema), and INK2S
 * (skattemässiga justeringar) for aktiebolag tax reporting.
 *
 * Account mappings follow the official BAS-to-SRU mapping from
 * bas.se/kontoplaner/sru/ and Skatteverket field code spec.
 *
 * INK2R contains the full balance sheet + income statement.
 * INK2S derives the result (4.1/4.2) and booked tax (4.3a) from INK2R.
 * The reviewed field totals, interest limits and fund transitions are shared
 * with the reserve and tax proposals used at year-end.
 * Field codes follow Skatteverket's 2025P4 tables (lib/reports/sru).
 */

export { INK2R_ACCOUNT_MAPPINGS, isAccountInMapping } from './account-mappings'
import { incomeMapping } from './account-mappings'
import { corporateTaxBasis, readTaxContext } from './tax-basis'
import { currentTax } from './tax-review'
export { NON_DEDUCTIBLE_COST_ACCOUNTS, sumNonDeductibleCosts } from './tax-basis'

/**
 * SRU numeric fields contain whole kronor. Restore the öre precision of
 * the combined field before dropping öre so 99999.98 + .01 + .01 stays 100000.
 */
function truncateToKrona(value: number): number {
  return Math.trunc(roundOre(value))
}

function sumAccountRange(accountBalances: Map<string, number>, start: string, end: string): number {
  let total = 0
  for (const [account, balance] of accountBalances) {
    if (account >= start && account <= end) total += balance
  }
  return truncateToKrona(Math.abs(total))
}

function sumInk2SFields(ink2s: INK2SRutor, codes: readonly (keyof INK2SRutor)[]): number {
  return codes.reduce((sum, code) => {
    const value = ink2s[code]
    return typeof value === 'number' ? sum + value : sum
  }, 0)
}

async function declarationRates(db: SupabaseClient, periodEnd: string) {
  const { data, error } = await db.from('year_end_rulesets')
    .select('corporate_tax_rate, periodiseringsfond_rate, schablonintakt_rate')
    .eq('tax_year', Number(periodEnd.slice(0, 4)))
    .maybeSingle()
  if (error) throw new Error('Skattereglerna för året kunde inte läsas.')
  return {
    corporate: Number(data?.corporate_tax_rate),
    reserve: Number(data?.periodiseringsfond_rate),
    schablonintakt_rate: data?.schablonintakt_rate,
  }
}

/**
 * Schablonintäkt på periodiseringsfonder (IL 30 kap. 6 a §, INK2S 4.6a):
 * the funds at the START of the tax year times statslåneräntan at the end of
 * November the year before the tax year ends (floor 0,5 %). The rate lives in
 * year_end_rulesets keyed on the year the fiscal year ends.
 */
export async function estimatePeriodiseringsfondSchablon(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string,
  periodStart: string,
  periodEnd: string,
  existing?: Awaited<ReturnType<typeof listExistingPeriodiseringsfonder>>,
  rates?: Awaited<ReturnType<typeof declarationRates>>,
): Promise<{ amount: number; openingFunds: number; rate: number | null }> {
  // The preceding period already contains its opening balances. Looking further
  // back would count each annual carry-forward as another allocation.
  const funds = existing ?? await listExistingPeriodiseringsfonder(supabase, companyId, periodEnd, fiscalPeriodId)
  const openingFunds = funds.reduce((sum, fund) => sum + Math.max(0, fund.opening_balance), 0)

  if (openingFunds <= 0) return { amount: 0, openingFunds: 0, rate: null }

  const ruleset = rates ?? await declarationRates(supabase, periodEnd)
  const rawRate = ruleset?.schablonintakt_rate == null ? null : Number(ruleset.schablonintakt_rate)
  if (rawRate == null || !Number.isFinite(rawRate)) return { amount: 0, openingFunds, rate: null }
  const rate = fundIncomeRate(rawRate)

  return { amount: fundIncome(openingFunds, rate, { period_start: periodStart, period_end: periodEnd }), openingFunds, rate }
}

function createEmptyINK2SRutor(fyStart: string, fyEnd: string): INK2SRutor {
  const ink2s = { '7011': fyStart, '7012': fyEnd } as INK2SRutor
  for (const code of INK2S_NUMERIC_CODES) {
    ink2s[code] = 0
  }
  return ink2s
}

/**
 * Check if the balance sheet totals differ beyond the expected rounding tolerance.
 */
export function checkBalanceWarning(totalAssets: number, totalEquityLiabilities: number): string | null {
  const balanceDiff = Math.abs(totalAssets - totalEquityLiabilities)
  const ROUNDING_TOLERANCE_KR = 2
  if (balanceDiff > ROUNDING_TOLERANCE_KR && (totalAssets > 0 || totalEquityLiabilities > 0)) {
    return `Balansräkningen är inte i balans. Tillgångar: ${totalAssets} kr, Eget kapital och skulder: ${totalEquityLiabilities} kr (differens: ${balanceDiff} kr).`
  }
  return null
}

/** Create zero-initialized INK2R rutor */
function createEmptyINK2RRutor(): INK2RRutor {
  return {
    '7201': 0, '7202': 0, '7214': 0, '7215': 0, '7216': 0, '7217': 0,
    '7230': 0, '7231': 0, '7233': 0, '7232': 0, '7234': 0, '7235': 0,
    '7241': 0, '7242': 0, '7243': 0, '7244': 0, '7245': 0, '7246': 0,
    '7251': 0, '7252': 0, '7261': 0, '7262': 0, '7263': 0,
    '7270': 0, '7271': 0, '7281': 0,
    '7301': 0, '7302': 0,
    '7321': 0, '7322': 0, '7323': 0,
    '7331': 0, '7332': 0, '7333': 0,
    '7350': 0, '7351': 0, '7352': 0, '7353': 0, '7354': 0,
    '7360': 0, '7361': 0, '7362': 0, '7363': 0, '7364': 0,
    '7365': 0, '7366': 0, '7367': 0, '7369': 0, '7368': 0, '7370': 0,
    '7410': 0, '7411': 0, '7510': 0, '7412': 0, '7413': 0,
    '7511': 0, '7512': 0, '7513': 0, '7514': 0, '7515': 0, '7516': 0, '7517': 0,
    '7414': 0, '7518': 0, '7415': 0, '7519': 0, '7423': 0, '7530': 0,
    '7416': 0, '7520': 0, '7417': 0,
    '7521': 0, '7522': 0,
    '7524': 0, '7419': 0, '7420': 0, '7525': 0, '7421': 0, '7526': 0, '7422': 0, '7527': 0,
    '7528': 0,
    '7450': 0, '7550': 0,
  }
}

// Reuse canonical code arrays from types.ts (single source of truth)
const ASSET_CODES = INK2R_ASSET_CODES
const EQUITY_LIABILITY_CODES = INK2R_EQUITY_LIABILITY_CODES

/**
 * Generate INK2 declaration for a fiscal period
 */
export async function generateINK2Declaration(
  supabase: SupabaseClient,
  companyId: string,
  fiscalPeriodId: string
): Promise<INK2Declaration> {

  // Fetch fiscal period
  const { data: period, error: periodError } = await supabase
    .from('fiscal_periods')
    .select('*')
    .eq('id', fiscalPeriodId)
    .eq('company_id', companyId)
    .single()

  if (periodError || !period) {
    throw new Error('Fiscal period not found')
  }

  // Fetch company settings
  const { data: settings, error: settingsError } = await supabase
    .from('company_settings')
    .select('company_name, org_number, entity_type, address_line1, postal_code, city, email')
    .eq('company_id', companyId)
    .single()

  if (settingsError) throw settingsError

  // Resolve entity_type: prefer company_settings, fall back to companies table (NOT NULL, always reliable)
  let entityType = settings?.entity_type
  if (!entityType) {
    const { data: company, error: companyError } = await supabase
      .from('companies')
      .select('entity_type')
      .eq('id', companyId)
      .single()
    if (companyError) throw new Error(`Failed to resolve entity type: ${companyError.message}`)
    entityType = company?.entity_type
  }

  if (entityType !== 'aktiebolag') {
    throw new Error('INK2 declaration is only for aktiebolag (limited company)')
  }

  // Net per account for the period, EXCLUDING the year-end closing vouchers.
  // After the close every class 3–8 account nets to zero inside the period;
  // counting the closing voucher made INK2R's income statement, the result
  // and the taxable surplus all come out as 0 exactly when the declaration is
  // allowed to be exported. The result is instead derived from the accounts
  // and added to fritt eget kapital below, so open and closed years agree.
  const accountBalances = await fetchPeriodAccountNets(supabase, companyId, fiscalPeriodId, {
    excludeYearEndClosing: true,
  })

  const [adjustments, funds, rates] = await Promise.all([
    listTaxDeclarationAdjustments(supabase, companyId, fiscalPeriodId, 'INK2'),
    listExistingPeriodiseringsfonder(supabase, companyId, period.period_end, fiscalPeriodId),
    declarationRates(supabase, period.period_end),
  ])
  const pendingAdjustmentMessages = pendingAdjustmentWarnings(adjustments)
  const schablon = await estimatePeriodiseringsfondSchablon(
    supabase, companyId, fiscalPeriodId, period.period_start, period.period_end, funds, rates,
  )
  const context = await readTaxContext(supabase, companyId, fiscalPeriodId, period.period_start, funds, schablon.amount, adjustments)

  // Fetch chart of accounts for account names
  const accounts = await fetchAllRows<{ account_number: string; account_name: string }>(({ from, to }) =>
    supabase
      .from('chart_of_accounts')
      .select('account_number, account_name')
      .eq('company_id', companyId)
      .order('account_number', { ascending: true })
      .range(from, to)
  )

  const accountNameMap = new Map<string, string>()
  for (const acc of accounts) {
    accountNameMap.set(acc.account_number, acc.account_name)
  }

  // Initialize INK2R rutor and breakdown
  const ink2r = createEmptyINK2RRutor()
  const allCodes = Object.keys(ink2r) as INK2RSRUCode[]
  const breakdown = {} as INK2Declaration['breakdown']
  for (const code of allCodes) {
    breakdown[code] = { accounts: [], total: 0 }
  }

  const warnings: string[] = []

  // Sign-split groups ("Om netto +/−") are decided on the group's net, so they
  // are collected first and placed after the loop.
  const signSplitGroups = new Map<INK2AccountMapping, Array<{ accountNumber: string; income: number }>>()

  for (const [accountNumber, rawBalance] of accountBalances) {
    const balance = roundOre(rawBalance)
    if (balance === 0) continue

    // 899x — årets resultat is calculated, never read from the ledger.
    if (accountNumber >= '8990' && accountNumber <= '8999') continue

    const mapping = incomeMapping(accountNumber, period.period_start, context.purchases)
    if (!mapping) {
      if (accountNumber.charAt(0) >= '1' && accountNumber.charAt(0) <= '8') {
        warnings.push(`Konto ${accountNumber} (${accountNameMap.get(accountNumber) || 'okänt'}) kunde inte mappas till ett SRU-fält.`)
      }
      continue
    }

    if (mapping.negativeSruCode) {
      const group = signSplitGroups.get(mapping) ?? []
      group.push({ accountNumber, income: -balance })
      signSplitGroups.set(mapping, group)
      continue
    }

    // Skatteverket convention: amounts are reported as positive values;
    // revenue and credit-normal balance-sheet items are negated.
    const amount = mapping.normalBalance === 'debit' ? balance : -balance
    ink2r[mapping.sruCode] += amount
    breakdown[mapping.sruCode].accounts.push({
      accountNumber,
      accountName: accountNameMap.get(accountNumber) || `Konto ${accountNumber}`,
      amount,
    })
  }

  for (const [mapping, members] of signSplitGroups) {
    const net = members.reduce((sum, m) => sum + m.income, 0)
    const code = net >= 0 ? mapping.sruCode : mapping.negativeSruCode!
    const sign = net >= 0 ? 1 : -1
    ink2r[code] += sign * net
    for (const member of members) {
      breakdown[code].accounts.push({
        accountNumber: member.accountNumber,
        accountName: accountNameMap.get(member.accountNumber) || `Konto ${member.accountNumber}`,
        amount: sign * member.income,
      })
    }
  }

  // Truncate all INK2R rutor to whole kronor
  for (const code of allCodes) {
    ink2r[code] = truncateToKrona(ink2r[code])
    breakdown[code].total = ink2r[code]
  }

  if (period.period_start >= '2026-01-01' && accountBalances.get('4010') && !context.purchases?.['4010']) {
    warnings.push('4010 har redovisats som handelsvaror enligt BAS 2026. Kontrollera vad inköpen avser vid äldre kontoplan.')
  }
  if (ink2r['7511'] !== 0 && ink2r['7512'] !== 0) {
    warnings.push('Både råvaror (7511) och handelsvaror (7512) har belopp. Kontrollera att inköpskontona är fördelade rätt för verksamheten.')
  }

  // Operating result per INK2R 3.1–3.11 (costs are positive on the form).
  const operatingResult =
    ink2r['7410'] + ink2r['7411'] - ink2r['7510'] + ink2r['7412'] + ink2r['7413']
    - ink2r['7511'] - ink2r['7512'] - ink2r['7513'] - ink2r['7514']
    - ink2r['7515'] - ink2r['7516'] - ink2r['7517']

  // Financial items 3.12–3.18.
  const financialItems =
    ink2r['7414'] - ink2r['7518'] + ink2r['7415'] - ink2r['7519']
    + ink2r['7423'] - ink2r['7530'] + ink2r['7416'] - ink2r['7520']
    + ink2r['7417'] - ink2r['7521'] - ink2r['7522']

  // Bokslutsdispositioner 3.19–3.24.
  const bokslutsdispositioner =
    - ink2r['7524'] + ink2r['7419'] + ink2r['7420'] - ink2r['7525']
    + ink2r['7421'] - ink2r['7526'] + ink2r['7422'] - ink2r['7527']

  const resultBeforeTax = operatingResult + financialItems + bokslutsdispositioner

  // 3.26/3.27 Årets resultat (after 3.25 skatt).
  const resultAfterFinancial = resultBeforeTax - ink2r['7528']
  ink2r['7450'] = resultAfterFinancial >= 0 ? resultAfterFinancial : 0
  ink2r['7550'] = resultAfterFinancial < 0 ? Math.abs(resultAfterFinancial) : 0

  // A manual or imported 8999/2099 voucher survives the exclusion of
  // system closing entries. Only the part not transferred belongs here.
  const transferred = roundOre(accountBalances.get('8999') ?? 0)
  const missing = resultAfterFinancial - truncateToKrona(transferred)
  const inconsistentTransfer = transferred !== 0 &&
    (roundOre(accountBalances.get('2099') ?? 0) !== -transferred ||
     Math.abs(resultAfterFinancial - transferred) > 2)
  if (missing !== 0) {
    ink2r['7302'] += missing
    breakdown['7302'].accounts.push({ accountNumber: '2099', accountName: 'Årets resultat (kvar att överföra)', amount: missing })
    breakdown['7302'].total = ink2r['7302']
  }

  const totalAssets = ASSET_CODES.reduce((sum, code) => sum + ink2r[code], 0)
  const totalEquityLiabilities = EQUITY_LIABILITY_CODES.reduce((sum, code) => sum + ink2r[code], 0)
  const adjustedEquityLiabilities = totalEquityLiabilities

  // Fiscal year dates as YYYYMMDD
  const fyStart = (period.period_start as string).replace(/-/g, '')
  const fyEnd = (period.period_end as string).replace(/-/g, '')

  // The projected provision and INK2 share the reviewed INK2S basis.
  const ink2s = createEmptyINK2SRutor(fyStart, fyEnd)
  ink2s['7650'] = resultAfterFinancial >= 0 ? resultAfterFinancial : 0
  ink2s['7750'] = resultAfterFinancial < 0 ? Math.abs(resultAfterFinancial) : 0
  ink2s['7651'] = ink2r['7528']

  const basis = corporateTaxBasis(accountBalances, context)
  const { review: taxReview } = basis
  for (const code of INK2S_ADJUSTABLE_CODES) {
    if (code !== '7651') ink2s[code] = taxReview.fields[code]
  }

  const additions = sumInk2SFields(ink2s, INK2S_ADDITION_CODES)
  const deductions = sumInk2SFields(ink2s, INK2S_DEDUCTION_CODES)
  const taxableResult = resultAfterFinancial + additions - deductions
  ink2s['7670'] = taxableResult >= 0 ? truncateToKrona(taxableResult) : 0
  ink2s['7770'] = taxableResult < 0 ? truncateToKrona(Math.abs(taxableResult)) : 0

  const pension = pensionDeclaration(accountBalances, adjustments)
  ink2s['8022'] = pension.cost
  const ink2: INK2Rutor = {
    ...pension.fields,
    '7011': fyStart,
    '7012': fyEnd,
    '7104': ink2s['7670'],
    // SKV 294, INK2 1.2 includes both 4.16 and the restricted amount in 4.14c.
    '7114': ink2s['7770'] + ink2s['7672'],
  }

  const readinessIssues = [
    issue('ink2r_mapped', 'ok', 'INK2R har beräknats från bokförda konton.', 'ink2-engine'),
    issue('ink2s_calculated', 'ok', 'INK2S har beräknats från resultat, skatt och godkända skattemässiga justeringar.', 'ink2-engine'),
  ]

  if (pension.needsReview) {
    const message = pension.conflict
      ? 'Motstridiga pensionsbelopp. Stäm av överlappande justeringar för 7132, 7133 och 8022.'
      : 'Granska underlaget för särskild löneskatt och pensionskostnader före export.'
    warnings.push(message)
    readinessIssues.push(issue('pension_basis_review', 'blocker', message, 'ink2'))
  }
  if (pension.difference !== 0) {
    const message = `Skillnad mellan beräknad löneskatt och bokfört på 7533 är ${pension.difference} kr. Stäm av mot bokslutet.`
    warnings.push(message)
    readinessIssues.push(issue('pension_tax_reconciliation', 'warning', message, 'ink2'))
  }
  if (period.period_end >= '2027-09-01') {
    const message = 'Kontrollera en ny utgåva av SKV 269 för denna period innan slutlig SRU-export.'
    readinessIssues.push(issue('sru_period_unverified', 'blocker', message, 'ink2'))
    warnings.push(message)
  }
  const senderError = senderProblem(settings?.company_name, settings?.postal_code, settings?.city)
  if (senderError) {
    warnings.push(senderError)
    readinessIssues.push(issue('invalid_sru_sender', 'blocker', senderError, 'company_settings'))
  }
  if (!sruCompanyId(settings?.org_number)) {
    const message = 'Kontrollera organisationsnumret och dess kontrollsiffra före export.'
    warnings.push(message)
    readinessIssues.push(issue('invalid_company_id', 'blocker', message, 'company_settings'))
  }
  const addIssue = (code: string, message: string, level: 'warning' | 'blocker' = 'blocker') => {
    warnings.push(message)
    readinessIssues.push(issue(code, level, message, 'ink2s'))
  }
  for (const message of taxReview.problems) {
    addIssue(message === basis.lossError ? 'invalid_loss_amount' : 'tax_basis_review', message)
  }
  for (const message of taxReview.warnings) addIssue('tax_basis_notice', message, 'warning')
  if (inconsistentTransfer) addIssue('inconsistent_result_transfer', 'Stäm av överföringen mellan 8999 och 2099 mot årets resultat.')
  if (basis.taxable !== taxableResult) addIssue('inconsistent_taxable_result', 'Kontrollera att INK2R och INK2S utgår från samma resultat.')
  if (!(rates.reserve > 0) || !(rates.corporate > 0)) {
    addIssue('tax_rules_missing', 'Kontrollera årets regler för bolagsskatt och periodiseringsfond före export.')
  } else {
    if (basis.alreadyReserved > Math.floor(Math.max(0, taxableResult + basis.alreadyReserved) * rates.reserve)) {
      addIssue('reserve_limit', 'Årets avsättning överstiger det tillåtna utrymmet före avsättning.')
    }
    const provision = currentTax(taxableResult, rates.corporate)
    if (basis.bookedTax !== provision) {
      addIssue('corporate_tax_reconciliation', 'Beräknad aktuell skatt är ' + provision + ' kr. Bokfört på 8910 är ' + basis.bookedTax + ' kr. Stäm av bokslutet och uppgifterna i INK2.')
    }
  }

  if (!(period as FiscalPeriod).is_closed) {
    const message = 'Räkenskapsåret är inte stängt. Stäng bokslutet innan deklarationspaketet markeras som färdigt.'
    warnings.push(message)
    readinessIssues.push(issue('fiscal_period_open', 'blocker', message, 'fiscal_periods'))
  }

  if (totalAssets === 0 && totalEquityLiabilities === 0 && ink2r['7410'] === 0) {
    const message = 'Inga bokförda transaktioner hittades för perioden.'
    warnings.push(message)
    readinessIssues.push(issue('no_bookkeeping_data', 'blocker', message, 'journal_entries'))
  }

  const balanceWarning = checkBalanceWarning(totalAssets, adjustedEquityLiabilities)
  if (balanceWarning) {
    warnings.push(balanceWarning)
    readinessIssues.push(issue('balance_sheet_unbalanced', 'blocker', balanceWarning, 'ink2r'))
  }

  for (const message of pendingAdjustmentMessages) {
    warnings.push(message)
    readinessIssues.push(issue('tax_adjustment_needs_review', 'blocker', message, 'tax_declaration_adjustments'))
  }

  const { nonDeductible } = taxReview
  if (nonDeductible > 0 && taxReview.manual.includes('7653')) {
    const message = `Ej avdragsgilla kostnader på ${nonDeductible} kr finns i bokföringen. En manuell justering styr ruta 7653. Kontrollera att den täcker dem.`
    warnings.push(message)
    readinessIssues.push(issue('possible_non_deductible_expenses', 'warning', message, 'account_rules'))
  }

  if (schablon.openingFunds > 0 && !taxReview.manual.includes('7654') && schablon.rate === null) {
    const message = 'Periodiseringsfond finns men statslåneräntan för året saknas, så schablonintäkten (ruta 7654) kunde inte beräknas.'
    warnings.push(message)
    readinessIssues.push(issue('periodiseringsfond_schablon_missing', 'blocker', message, 'ink2s'))
  }

  if (ink2r['7521'] !== 0 || sumAccountRange(accountBalances, '1310', '1379') > 0) {
    const message = 'Andelar/finansiella innehav finns i bokföringen. Kontrollera skattefri utdelning, kapitalvinst/förlust och eventuell extra bilaga.'
    warnings.push(message)
    readinessIssues.push(issue('financial_holdings_review', 'warning', message, 'appendix_detector'))
  }

  const readiness = buildDeclarationReadiness(readinessIssues)

  return {
    fiscalYear: {
      id: period.id,
      name: period.name,
      start: period.period_start,
      end: period.period_end,
      isClosed: period.is_closed,
    },
    ink2,
    ink2r,
    ink2s,
    taxReview,
    pension,
    breakdown,
    totals: {
      totalAssets,
      totalEquityLiabilities: adjustedEquityLiabilities,
      operatingResult,
      resultAfterFinancial,
    },
    companyInfo: {
      companyName: settings?.company_name || 'Okänt företag',
      orgNumber: settings?.org_number || null,
      addressLine1: settings?.address_line1 || null,
      postalCode: settings?.postal_code || null,
      city: settings?.city || null,
      email: settings?.email || null,
    },
    warnings,
    taxAnalysis: {
      taxableResult: truncateToKrona(taxableResult),
      additions: truncateToKrona(additions),
      deductions: truncateToKrona(deductions),
      pendingAdjustmentCount: pendingAdjustmentMessages.length,
      blockerCount: readiness.blockers.length,
      readinessScore: readiness.score,
      status: readiness.status,
      issues: [...readiness.completed, ...readiness.warnings, ...readiness.blockers],
    },
  }
}
