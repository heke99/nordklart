import { roundOre, sumOre } from '@/lib/money'
import type { TrialBalanceRow } from '@/types'
import { expectedK2PdfStatements, type K2FormalReportModel } from '../formal-report/k2-model'
import { assetProblems, columnProblems, directlyPrecedes, hasPriorAmounts } from './k2-integrity'
import { annualPeriodLabel, formatAnnualReportAmount } from './format'
import { k3Disclosure, type K3Review } from './k3-review'
import type { ArsredovisningData, EgenKapitalRow, NoteEntry } from './types'

// K3 shares the statutory cost-by-nature sequence. Retain the BAS mapping
// version for reproducibility but never identify this as an iXBRL report.
export function k3FormalReport(model: K2FormalReportModel): K2FormalReportModel {
  return {
    ...model, framework: 'k3', modelVersion: 'k3-arl-ab-v1',
    taxonomyEntryPointId: '', taxonomyRegistryId: '',
    nodes: model.nodes.map(node => ({ ...node, framework: 'k3' })),
  }
}

export interface K3Tax {
  openingAsset: number
  closingAsset: number
  openingProvision: number
  closingProvision: number
  expense: number
  hasActivity: boolean
}

// BFNAR 2012:1 29.31–32, 29.37. Use the actual asset and provision,
// never a percentage of the untaxed reserves. Do not invent a tax expense
// from a change in the balance sheet. Equity transactions can affect it.
export function k3TaxFromLedger(full: TrialBalanceRow[], preClosing: TrialBalanceRow[]): K3Tax {
  const net = (prefix: string, side: 'opening' | 'closing', credit = false) =>
    sumOre(full.filter(row => row.account_number.startsWith(prefix)).map(row =>
      (credit ? -1 : 1) * (row[`${side}_debit`] - row[`${side}_credit`])))
  const values = {
    openingAsset: net('137', 'opening'),
    closingAsset: net('137', 'closing'),
    openingProvision: net('224', 'opening', true),
    closingProvision: net('224', 'closing', true),
    expense: sumOre(preClosing.filter(row => row.account_number.startsWith('894'))
      .map(row => row.period_debit - row.period_credit)),
  }
  return { ...values, hasActivity: Object.values(values).some(value => value !== 0) }
}

export function k3ReviewedNotes(review: K3Review, tax: K3Tax, start: string, prior: boolean, priorK2: boolean): NoteEntry[] {
  const policies = [
    'Årsredovisningen har upprättats enligt årsredovisningslagen (1995:1554) och BFNAR 2012:1 Årsredovisning och koncernredovisning (K3).',
    'Finansiella instrument redovisas enligt kapitel 11 med utgångspunkt i anskaffningsvärdet.',
    'Obeskattade reserver och bokslutsdispositioner redovisas med bruttobelopp. Uppskjuten skatt hänförlig till obeskattade reserver särredovisas inte.',
    k3Disclosure(review.accounting_policies) ?? '[Bolagets redovisningsprinciper saknas.]',
  ]
  if (review.first_application || priorK2) {
    policies.push(
      review.first_application
        ? 'Detta är första gången bolaget tillämpar K3.'
        : 'Vid återgången till K3 har kapitel 35 tillämpats enligt övergångsbestämmelserna i BFNAR 2025:3 punkt 2.',
      'Tidpunkten för övergång till K3 är ' + start + '.',
    )
    if (prior) policies.push(
      'Jämförelsetalen har inte räknats om enligt 3 kap. 5 § fjärde stycket årsredovisningslagen. Skillnader i redovisningsprinciper kan därför begränsa jämförbarheten mellan åren.',
    )
    policies.push(
      'Ändrade redovisningsprinciper och påverkan på jämförbarheten\n' + (k3Disclosure(review.transition_changes) ?? '[Uppgift saknas.]'),
      'Lättnader och eventuella ej omräknade poster enligt punkterna 35.21–35.30\n' + (k3Disclosure(review.transition_reliefs) ?? '[Uppgift saknas.]'),
    )
  }
  const notes: NoteEntry[] = [{ number: 1, title: 'Redovisnings- och värderingsprinciper', body: policies.join('\n\n') }]
  const taxNote = k3Disclosure(review.deferred_tax_disclosure)
  if (tax.hasActivity || taxNote) {
    const amounts = (label: string, opening: number, closing: number) =>
      label + ' vid årets början ' + formatAnnualReportAmount(opening) + ' kr, vid årets slut ' + formatAnnualReportAmount(closing) + ' kr.'
    const lines = tax.hasActivity ? [
      amounts('Uppskjuten skattefordran', tax.openingAsset, tax.closingAsset),
      amounts('Avsättning för uppskjuten skatt', tax.openingProvision, tax.closingProvision),
      'Uppskjuten skattekostnad i årets resultat ' + formatAnnualReportAmount(tax.expense) + ' kr.',
    ] : []
    if (taxNote) lines.push(taxNote)
    notes.push({ number: 2, title: 'Uppskjutna skatter', body: lines.join('\n') })
  }
  const other = k3Disclosure(review.additional_disclosures)
  if (other) notes.push({ number: notes.length + 1, title: 'Övriga upplysningar', body: other })
  return notes
}

export function k3EquityRows(rows: EgenKapitalRow[], firstYear: boolean): EgenKapitalRow[] {
  const closing = rows.find(row => row.row_kind === 'closing')
  if (!firstYear || !closing) return rows
  // There is no prior balance in a company's first year. Show initial
  // contributed capital separately from earnings, dividends and transfers.
  const share = closing.aktiekapital ?? 0
  const premium = closing.overkursfond ?? 0
  return [{
    label: 'Aktiekapital och överkurs under året', row_kind: 'movement',
    amount: sumOre([share, premium]), aktiekapital: share,
    overkursfond: premium, balanserat_resultat: 0, bundna_fonder: 0, arets_resultat: 0,
  }, ...rows]
}

function equityProblems(data: ArsredovisningData, model: K2FormalReportModel): string[] {
  const rows = data.equity_changes_statement?.rows ?? []
  const closing = rows.at(-1)
  if (closing?.row_kind !== 'closing' || closing.amount !== model.totals.egetKapital.current ||
      rows.some(row => /Övrig dokumenterad förändring|granskning|ej klassificerad/i.test(row.label))) {
    return ['Specificera varje förändring av eget kapital enligt kapitel 6 och stäm av utgående balans.']
  }
  const columns = ['aktiekapital', 'bundna_fonder', 'overkursfond', 'balanserat_resultat', 'arets_resultat'] as const
  if (columns.some(key => sumOre(rows.slice(0, -1).map(row => row[key] ?? 0)) !== closing[key])) {
    return ['Förändringarna per post i eget kapital stämmer inte med utgående balans.']
  }
  return []
}

export function k3ReportIssues(data: ArsredovisningData): string[] {
  if (data.accounting_framework !== 'k3') return []
  const model = data.formal_report
  const tax = data.k3_tax
  if (model?.framework !== 'k3' || !tax) return ['Spara K3-granskningen för att stämma av årsredovisningens rader mot bokslutet.']
  const history = data.framework_assessment?.history
  const prior = data.prior_period
  const overview = data.forvaltningsberattelse.flerarsoversikt
  const issues = [
    ...columnProblems(model, 'current', data.fiscal_period.name, overview.at(-1)).map(problem => problem.message),
    ...assetProblems(model, data.noter).map(problem => problem.message),
    ...equityProblems(data, model),
  ]
  const expected = expectedK2PdfStatements(model)
  const balance = data.balansrakning
  const linesDrift = (source: typeof data.resultatrakning, printed: typeof data.resultatrakning) =>
    source.length !== printed.length || source.some((line, index) => {
      const row = printed[index]
      return line.label !== row.label || line.amount !== row.amount || line.prior_amount !== row.prior_amount ||
        line.taxonomyConcept !== row.taxonomyConcept || line.is_total !== row.is_total
    })
  if (linesDrift(expected.resultatrakning, data.resultatrakning) ||
      linesDrift(expected.balansrakning.assets, balance.assets) ||
      linesDrift(expected.balansrakning.equity_liabilities, balance.equity_liabilities) ||
      balance.total_assets !== expected.balansrakning.total_assets ||
      balance.total_equity_liabilities !== expected.balansrakning.total_equity_liabilities ||
      balance.total_assets_prior !== expected.balansrakning.total_assets_prior ||
      balance.total_equity_liabilities_prior !== expected.balansrakning.total_equity_liabilities_prior) {
    issues.push('Belopp, tecken eller jämförelsetal i K3-rapporten avviker från bokslutets avstämda uppställning.')
  }
  if (data.k3_review) {
    const notes = k3ReviewedNotes(data.k3_review, tax, data.fiscal_period.period_start, !!prior, !!data.framework_assessment?.priorK2)
    if (notes.some(note => !data.noter.some(row => !row.annotation && row.title === note.title && row.body === note.body)) ||
        !data.noter.some(note => !note.annotation && Number.isFinite(note.staff_average))) {
      issues.push('Noterna måste motsvara granskade principer, K3-upplysningar och verifierat medelantal anställda.')
    }
  }
  if (!(model.br.Aktiekapital.current > 0)) issues.push('Aktiekapital saknas i den avstämda balansräkningen.')
  if (data.kassaflodesanalys) issues.push('Frivillig kassaflödesanalys ingår inte i det granskade K3-stödet för mindre aktiebolag.')
  if (model.unmappedAccounts.length) issues.push('Konton utan årsredovisningspost behöver klassificeras: ' +
    model.unmappedAccounts.map(account => account.account).join(', ') + '.')
  if ((history === 'first' && (prior || hasPriorAmounts(model) || overview.length > 1)) ||
      (history === 'second' && overview.length !== 2) ||
      (history !== 'first' && (!prior?.source_type || !hasPriorAmounts(model))) ||
      new Set(overview.map(row => annualPeriodLabel(row.year))).size !== overview.length) {
    issues.push('Stäm av verksamhetens ålder och verifierade jämförelsetal mot föregående årsredovisning.')
  }
  if (prior) {
    if (!directlyPrecedes(prior.period_start, prior.period_end, data.fiscal_period.period_start)) {
      issues.push('Jämförelseåret måste sluta dagen före det aktuella räkenskapsåret.')
    }
    issues.push(...columnProblems(model, 'previous', prior.name, overview.at(-2)).map(problem => problem.message))
  }
  if (Math.min(tax.openingAsset, tax.closingAsset, tax.openingProvision, tax.closingProvision) < 0 ||
      (tax.closingAsset > 0 && tax.closingProvision > 0)) {
    issues.push('Kontrollera saldoriktning och legal kvittningsrätt för uppskjuten skatt enligt punkt 29.32. Samtidig skattefordran och avsättning kräver separat prövning.')
  }
  const change = sumOre([tax.closingProvision, -tax.openingProvision, -tax.closingAsset, tax.openingAsset])
  if (change !== roundOre(tax.expense)) {
    issues.push('Förändringen av uppskjuten skatt avviker från bokförd skattekostnad. Stäm av konton 1370, 2240 och 8940 samt eventuella belopp direkt mot eget kapital.')
  }
  if (!data.approved_disposition || !data.generated_disposition_text ||
      data.generated_disposition_text.trim() !== data.forvaltningsberattelse.resultatdisposition.trim()) {
    issues.push('Godkänn och använd det avstämda förslaget till disposition av hela det fria egna kapitalet enligt K3 punkt 3.14.')
  }
  return issues
}
