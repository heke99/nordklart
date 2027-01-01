import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { renderToBuffer } from '@react-pdf/renderer'
import { applyVerifiedComparativeSnapshot, formalBalanceSheetLines, formalIncomeStatementLines } from '../../formal-report/k2-model'
import { ArsredovisningK3PDF } from '../arsredovisning-k3-pdf'
import { k3ComparativeProblem } from '../comparatives'
import { assessFramework } from '../framework-assessment'
import { K3ReviewSchema, k3ReviewIssues } from '../k3-review'
import { k3ReportIssues, k3ReviewedNotes, k3TaxFromLedger } from '../k3-report'
import { runAnnualReportPreflight } from '../preflight'
import { validK3Data } from './k3-fixture'
import { validData } from './annual-fixture'

const row = (account_number: string, balance: number, opening = 0) => ({
  account_number, account_name: account_number, account_class: Number(account_number[0]),
  opening_debit: Math.max(0, opening), opening_credit: Math.max(0, -opening),
  closing_debit: Math.max(0, balance), closing_credit: Math.max(0, -balance),
  period_debit: Math.max(0, balance - opening), period_credit: Math.max(0, opening - balance),
})

describe('K3-regelprövning för juridisk person', () => {
  it('skriver en avstämd årsredovisning för mindre AB utan frivillig kassaflödesanalys', async () => {
    const data = validK3Data()
    expect(k3ReviewIssues(data)).toEqual([])
    expect(k3ReportIssues(data)).toEqual([])
    const result = runAnnualReportPreflight(data, { ledger_locked: true, closing_entry_id: 'entry', period_closed: true })
    expect(result.issues.filter(issue => issue.severity === 'blocking')).toEqual([])
    const input = await renderToBuffer(ArsredovisningK3PDF({ data, isDraft: false }))
    const text = execFileSync('/usr/bin/pdftotext', ['-layout', '-', '-'], { input, encoding: 'utf8' }).replace(/\s+/g, ' ')
    expect(text).toContain('Årsredovisning för juridisk person')
    expect(text).toContain('Anna Andersson äger samtliga aktier')
    expect(text).toContain('Detta är första gången bolaget tillämpar K3.')
    expect(text).toContain('Inga lättnadsregler har tillämpats.')
    expect(text).toContain('Intäkter från tjänster')
    expect(text).toContain('Fastställelseintyg')
    expect(text).toMatch(/Förändring av eget kapital.*Aktiekapital.*Balanserat.*Årets resultat.*Summa/)
    expect(text).not.toMatch(/UTKAST|K2|Kassaflödesanalys|iXBRL|behöver verifieras/)
  })

  it('accepterar tvingande övergång till K3 för mindre AB enligt BFNAR 2025:3 punkt 2', () => {
    const data = validK3Data()
    Object.assign(data.fiscal_period, { period_start: '2026-01-01', period_end: '2026-12-31' })
    data.framework_version = 'new'
    const figures = { balance: 2000000, employees: 4, turnover: 4000000 }
    const assessment = data.framework_assessment!
    Object.assign(assessment, {
      periodStart: '2026-01-01', periodEnd: '2026-12-31', history: 'established',
      previous: figures, penultimate: figures, materialDeferredTax: true, buildingRevenuePercent: 0,
      priorK2: true, normallyOutside1B: false, foreignBranch: false, shareBasedPurchases: false,
      compoundInstruments: false, crypto: 'none',
    })
    expect(assessFramework(assessment)).toMatchObject({ status: 'ineligible', size: 'small' })
    const review = data.k3_review!
    review.first_application = false
    review.transition_changes = 'Uppskjuten skatt redovisas nu på temporära skillnader.'
    review.deferred_tax_disclosure = 'Skillnaderna avser byggnadens redovisade och skattemässiga värden.'
    expect(k3ReviewIssues(data)).toEqual([])
    expect(k3ReviewedNotes(review, data.k3_tax!, '2026-01-01', true, true)[0].body)
      .toMatch(/återgången.*2025:3 punkt 2[\s\S]*2026-01-01[\s\S]*inte räknats om[\s\S]*temporära skillnader/)
    assessment.materialDeferredTax = false
    expect(k3ReviewIssues(data).join(' ')).toContain('kapitel 10')
    assessment.foreignBranch = true
    expect(k3ReviewIssues(data).join(' ')).toContain('Utländsk filial')
    assessment.foreignBranch = false
    assessment.previous = assessment.penultimate = { ...figures, balance: 41000000, turnover: 81000000 }
    expect(k3ReviewIssues(data).join(' ')).toContain('storlek')
  })

  it.each(['components_reviewed', 'deferred_tax_reviewed', 'adjustments_booked', 'opening_balance_reviewed',
    'disclosures_reviewed', 'supported_scope_confirmed', 'control_balance', 'first_application',
    'ownership_and_changes', 'transition_reliefs', 'transition_changes', 'accounting_policies'] as const)(
    'stoppar slutlig handling utan %s', key => {
      const data = validK3Data()
      delete data.k3_review![key]
      expect(k3ReviewIssues(data).length).toBeGreaterThan(0)
      expect(() => ArsredovisningK3PDF({ data, isDraft: false })).toThrow()
    })
  it('godtar inte osynliga upplysningar, motstridiga år eller andra koncernroller', () => {
    const data = validK3Data()
    data.k3_review!.accounting_policies = '\u200b'
    data.framework_assessment!.groupRole = 'parent'
    data.framework_assessment!.periodStart = '2024-12-16'
    expect(k3ReviewIssues(data)).toHaveLength(3)
    expect(K3ReviewSchema.safeParse({ first_application: 'false' }).success).toBe(false)
  })

  it('stämmer av uppskjuten skattefordran och avsättning före bokslut utan skatt på obeskattade reserver', () => {
    expect(k3TaxFromLedger([row('2120', -100000)], [])).toMatchObject({ hasActivity: false })
    const tax = k3TaxFromLedger([row('1370', 2060), row('2240', 0, -1030), row('2120', -50000)], [row('8940', -3090)])
    expect(tax).toMatchObject({ closingAsset: 2060, openingProvision: 1030, expense: -3090, hasActivity: true })
    const data = validK3Data()
    data.k3_tax = tax
    expect(k3ReviewIssues(data).join(' ')).toContain('Förklara den uppskjutna skatten')
    const body = k3ReviewedNotes(data.k3_review!, tax, '2025-01-01', false, false)[1].body.replace(/\s/g, ' ')
    expect(body).toMatch(/skattefordran.*2 060.*Avsättning.*1 030.*-3 090/)
    tax.expense += 0.01
    expect(k3ReportIssues(data).join(' ')).toContain('8940')
  })

  it.each(['k2', 'k3'])('jämför varje uppställningsrad med en verifierad %s-källa och stoppar avvikelse', framework => {
    const data = validK3Data()
    const prior = framework === 'k2' ? validData() : validK3Data()
    data.prior_period = { id: 'prior', name: '2024', period_start: '2024-01-01', period_end: '2024-12-31', source_type: 'final_report_snapshot' }
    data.framework_assessment!.history = 'second'
    data.framework_assessment!.priorK2 = framework === 'k2'
    data.k3_review!.first_application = framework === 'k2'
    data.forvaltningsberattelse.flerarsoversikt.unshift({ ...prior.forvaltningsberattelse.flerarsoversikt[0], year: '2024' })
    const model = applyVerifiedComparativeSnapshot(data.formal_report!, prior.formal_report!)
    data.formal_report = model
    data.balansrakning = formalBalanceSheetLines(model)
    data.resultatrakning = formalIncomeStatementLines(model)
    expect(k3ComparativeProblem(data)).toBeNull()
    expect(model.framework).toBe('k3')
    expect(model.taxonomyEntryPointId).toBe('')
    expect(model.totals.aretsResultat.previous).toBe(prior.formal_report!.totals.aretsResultat.current)
    data.resultatrakning[0].prior_amount! += 1
    expect(k3ReportIssues(data).join(' ')).toContain('uppställning')
  })
})
