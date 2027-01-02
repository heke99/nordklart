import { classifyAccount } from '@/lib/bookkeeping/account-classifier'
import { fiscalPeriodProblem } from '@/lib/bookkeeping/validate-period-duration'
import { roundOre } from '@/lib/money'
import type { ParsedSIEFile, SIEBalance, SIEVoucher } from './types'

type Amount = Pick<SIEBalance, 'account' | 'amount'>
type Totals = Map<string, number>

export function sieBasType(account: string) {
  if (!/^[1-8]\d{3}$/.test(account)) return null
  if (account.startsWith('1')) return 'T'
  if (account.startsWith('2')) return 'S'
  if (account.startsWith('3')) return 'I'
  return classifyAccount(account).account_type === 'revenue' ? 'I' : 'K'
}

export function balanceAccountTest(parsed: ParsedSIEFile) {
  const types = new Map(parsed.accounts.map(a => [a.number, a.accountType]))
  return (account: string) => {
    const type = types.get(account)
    return type ? type === 'T' || type === 'S' : /^[12]/.test(account)
  }
}

function add(totals: Totals, { account, amount }: Amount) {
  totals.set(account, roundOre((totals.get(account) ?? 0) + amount))
}

function sum(rows: Amount[], mapping?: Map<string, string>) {
  const totals: Totals = new Map()
  for (const row of rows) add(totals, { account: mapping?.get(row.account) ?? row.account, amount: row.amount })
  return totals
}

function differences(a: Totals, b: Totals) {
  return [...new Set([...a.keys(), ...b.keys()])].filter(key => (a.get(key) ?? 0) !== (b.get(key) ?? 0))
}

export function formatLocalDate(date: Date): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export const OPENING_BALANCE_DESCRIPTION_RE = /ing[åa]ende\s+(?:balans|saldo)|ing\.?\s*balans|\bIB\b|öppningsbalans|opening\s+balance/i
export const SHARE_CAPITAL_DESCRIPTION_RE = /aktiekapital/i

// Resolve one opening for preview, staging and reconciliation. Text alone
// cannot override declared balances. A genuine share issue is a movement.
export function resolveSieOpening(parsed: ParsedSIEFile) {
  const balanceAccount = balanceAccountTest(parsed)
  const explicit = parsed.openingBalances.filter(row => row.yearIndex === 0)
  const prior = parsed.closingBalances.filter(row => row.yearIndex === -1 && balanceAccount(row.account))
  const reference = sum(explicit.length ? explicit : prior)
  const errors: string[] = []
  let voucher: SIEVoucher | undefined
  // If adding both the opening and every transaction agrees with the
  // declared UB, even a same-amount event is a separate movement. This
  // also preserves a previously reversed opening and its storno in exports.
  const closing = parsed.closingBalances.filter(row => row.yearIndex === 0)
  const candidates = parsed.vouchers.filter(candidate => candidate.lines.length
    && formatLocalDate(candidate.date) === parsed.stats.fiscalYearStart
    && candidate.lines.every(l => balanceAccount(l.account))
    && !SHARE_CAPITAL_DESCRIPTION_RE.test(candidate.description))
  let separateMovement = false
  if (candidates.length && closing.length && reference.size) {
    const withMovements = new Map(reference)
    for (const v of parsed.vouchers) for (const l of v.lines) if (balanceAccount(l.account)) add(withMovements, l)
    separateMovement = !differences(withMovements, sum(closing)).length
  }
  for (const candidate of separateMovement ? [] : candidates) {
    const labelled = OPENING_BALANCE_DESCRIPTION_RE.test(candidate.description)
    const matches = reference.size > 0 && !differences(sum(candidate.lines), reference).length
    if (!labelled && !matches) continue
    if ((!labelled && !closing.length) || (reference.size && !matches) || voucher) {
      errors.push(`Oklar ingående balans i ${candidate.series}${candidate.number}. Stäm av verifikationen mot #IB och föregående års #UB och rätta källfilen.`)
      continue
    }
    voucher = candidate
  }
  const derivedFromPriorYearUB = !voucher && !explicit.length && prior.length > 0
  const balances = voucher ? [] : explicit.length ? explicit : prior.map(row => ({ ...row, yearIndex: 0 }))
  return { balances, derivedFromPriorYearUB, voucher, errors, prior, explicit }
}

export function voucherCollisions(vouchers: SIEVoucher[], defaultSeries = '') {
  const seen = new Map<string, SIEVoucher>()
  const errors: string[] = []
  for (const voucher of vouchers) {
    const key = `${voucher.series.trim() || defaultSeries}:${voucher.number}:${formatLocalDate(voucher.date)}`
    const previous = seen.get(key)
    if (previous) {
      const kind = JSON.stringify(previous) === JSON.stringify(voucher) ? 'upprepas' : 'har olika innehåll'
      errors.push(`Verifikation ${key} ${kind} i samma fil. Kontrollera serie, nummer och datum i källsystemet och exportera på nytt.`)
    } else {
      seen.set(key, voucher)
    }
  }
  return errors
}

function voucherTotals(parsed: ParsedSIEFile) {
  const totals: Totals = new Map()
  for (const voucher of parsed.vouchers) for (const line of voucher.lines) add(totals, line)
  return totals
}

// A complete closing zeros each result account individually against exactly
// one equity account. A title, a zero net result or a single 8999 line is
// insufficient. The database rechecks the posted lines and company type.
export function findSieClosing(parsed: ParsedSIEFile, totals = voucherTotals(parsed)) {
  const balanceAccount = balanceAccountTest(parsed)
  if ([...totals].some(([account, amount]) => !balanceAccount(account) && amount !== 0)) return
  const candidates = parsed.vouchers.filter(v => {
    if (formatLocalDate(v.date) !== parsed.stats.fiscalYearEnd) return false
    const balanceLines = v.lines.filter(l => balanceAccount(l.account))
    return balanceLines.length === 1 && ['2010', '2099'].includes(balanceLines[0].account)
      && balanceLines[0].amount !== 0 && v.lines.length > 1
      && v.lines.every(l => l.amount !== 0)
      && new Set(v.lines.map(l => l.account)).size === v.lines.length
      && roundOre(v.lines.reduce((net, l) => net + l.amount, 0)) === 0
  })
  if (candidates.length === 1) return candidates[0]
}

export function sieScope(parsed: ParsedSIEFile) {
  if (!parsed.vouchers.length) return 'balances'
  const annual = parsed.closingBalances.some(b => b.yearIndex === 0)
    || parsed.resultBalances.some(b => b.yearIndex === 0)
  return annual ? 'year' : 'vouchers'
}

/** Keep source accounts distinct even when two are mapped to the same BAS
 * account. Only a documented year-boundary reclassification may compare
 * mapped values. Never compensate a missing voucher from #UB or #RES. */
export function reconcileSie(parsed: ParsedSIEFile, mapping?: Map<string, string>) {
  const opening = resolveSieOpening(parsed)
  const errors = [...opening.errors, ...voucherCollisions(parsed.vouchers)]
  const warnings: string[] = []
  const balanceAccount = balanceAccountTest(parsed)
  const current = parsed.header.fiscalYears.find(y => y.yearIndex === 0)
  const prior = parsed.header.fiscalYears.filter(y => y.yearIndex === -1)
  if (current && (prior.length || opening.prior.length) &&
    (prior.length !== 1 || fiscalPeriodProblem(prior[0].start, prior[0].end) || Date.parse(current.start) - Date.parse(prior[0].end) !== 86400000)) {
    errors.push(`SIE_CONTINUITY: #RAR -1 måste sluta dagen före #RAR 0 (${current.start}). Kontrollera föregående års datum och saldon.`)
  }
  for (const row of parsed.openingBalances) {
    if (!balanceAccount(row.account) || (mapping?.has(row.account) && !/^[12]/.test(mapping.get(row.account)!))) {
      errors.push(`Rad ${row.line ?? '?'}: #IB konto ${row.account} (${row.amount.toFixed(2)} kr) kräver ett balanskonto. Kontrollera #KTYP och mappningen.`)
    }
  }

  if (mapping) {
    for (const row of [...opening.prior, ...(opening.voucher?.lines ?? [])]) {
      const target = mapping.get(row.account)
      if (target && !/^[12]/.test(target)) {
        errors.push(`Konto ${row.account} ingår i öppningen. Välj ett balanskonto i stället för ${target}.`)
      }
    }
  }

  for (const [tag, records] of [['#UB', parsed.closingBalances], ['#RES', parsed.resultBalances]] as const) {
    for (const row of records) {
      if (row.amount && balanceAccount(row.account) !== (tag === '#UB')) {
        errors.push(`${tag} för konto ${row.account} (${row.amount.toFixed(2)} kr) stämmer inte med kontotypen. Kontrollera #KTYP.`)
      }
    }
  }

  let requiresMapping = false
  if (opening.explicit.length && opening.prior.length) {
    const prev = sum(opening.prior, mapping)
    const next = sum(opening.explicit, mapping)
    const diff = differences(prev, next)
    // Mapping can only explain a transfer within the same account type.
    // Missing offsetting assets and liabilities are never a reclassification.
    const types = new Map(parsed.accounts.map(a => [a.number, a.accountType ?? sieBasType(a.number)]))
    const reclassifiable = !mapping && ['T', 'S'].every(type => roundOre(diff.reduce((net, acct) =>
      types.get(acct) === type
        ? net + (prev.get(acct) ?? 0) - (next.get(acct) ?? 0) : net, 0)) === 0)
    requiresMapping = diff.length > 0 && reclassifiable
    for (const key of diff) {
      const message = `Konto ${key}: #UB -1 ${(prev.get(key) ?? 0).toFixed(2)} kr, #IB 0 ${(next.get(key) ?? 0).toFixed(2)} kr.`
      if (requiresMapping) warnings.push(`${message} Bekräfta omklassificeringen genom att mappa kontona till samma målkonto.`)
      else errors.push(`SIE_CONTINUITY: ${message} Stäm av mot föregående bokslut.`)
    }
  }

  const ub = parsed.closingBalances.filter(b => b.yearIndex === 0)
  const res = parsed.resultBalances.filter(b => b.yearIndex === 0)
  const scope = sieScope(parsed)
  if (parsed.header.voucherTransfer && (ub.length || res.length || opening.explicit.length || opening.prior.length)) {
    errors.push('En SIE4i för enstaka verifikationer får inte blandas med årssaldon. Exportera en komplett SIE4 eller en separat verifikationsfil.')
  }
  if (parsed.header.sieType !== 4 && parsed.vouchers.length) errors.push('Endast SIE4 får innehålla verifikationer.')
  if (scope === 'balances') {
    warnings.push(`SIE${parsed.header.sieType} är saldounderlag. Endast ingående balans bokförs. #UB och #RES är kontrolluppgifter. Årets verifikationer saknas. Komplettera med SIE4 före bokslut.`)
  }
  if (scope === 'vouchers') warnings.push('Verifikationsfil. Årssaldon kan inte stämmas av mot en delfil. Kontrollera hela året före bokslut.')
  const movements = voucherTotals(parsed)
  if (scope === 'year') {
    const expected = new Map(movements)
    for (const row of opening.balances) add(expected, row)
    for (const [tag, rows] of [['#UB', ub], ['#RES', res]] as const) {
      if (!rows.length) continue
      const reported = sum(rows)
      const actual = new Map([...expected].filter(([key]) => balanceAccount(key) === (tag === '#UB')))
      for (const key of differences(reported, actual)) {
        const source = (reported.get(key) ?? 0).toFixed(2)
        const computed = (actual.get(key) ?? 0).toFixed(2)
        errors.push(`Konto ${key}: ${tag} 0 anger ${source} kr, ${tag === '#UB' ? 'IB och ' : ''}verifikationerna ger ${computed} kr. Kontrollera att hela året exporterats.`)
      }
    }
  }
  if (opening.voucher) warnings.push(`Verifikation ${opening.voucher.series}${opening.voucher.number} används som ingående balans. Ingen extra öppningspost skapas.`)
  const closing = findSieClosing(parsed, movements)
  if (closing) {
    const equity = closing.lines.find(l => balanceAccount(l.account))!
    warnings.push(`Verifikation ${closing.series}${closing.number} för över årets resultat till ${equity.account}. Resultat före omföring ${(-equity.amount).toFixed(2)} kr, efter omföring 0.00 kr. Verifikationen behålls och återanvänds vid bokslut.`)
  }
  return { errors, warnings, requiresMapping, scope, opening }
}
