import { describe, expect, it, vi } from 'vitest'
import { buildK2EquityRollforward } from '../equity-rollforward'
import type { K2FormalReportModel } from '@/lib/bokslut/formal-report/k2-model'

function mockModel(): K2FormalReportModel {
  return {
    modelVersion: 'k2-risbs-2024-09-12-v1',
    mappingVersion: 'k2-bas-2026-v1',
    framework: 'k2',
    taxonomyEntryPointId: 'k2',
    taxonomyRegistryId: 'k2',
    nodes: [],
    rr: {},
    br: {
      Aktiekapital: { current: 25200, previous: 25200 },
      AretsResultatEgetKapital: { current: 17689.5, previous: -9386.58 },
    },
    totals: {
      egetKapital: { current: 29294.19, previous: 11604.69 },
    },
    warnings: [],
    unmappedAccounts: [],
  } as unknown as K2FormalReportModel
}

function supabaseWith(events: unknown[]) {
  const order = vi.fn().mockResolvedValue({ data: events, error: null })
  const eqPeriod = vi.fn().mockReturnValue({ order })
  const eqCompany = vi.fn().mockReturnValue({ eq: eqPeriod })
  const select = vi.fn().mockReturnValue({ eq: eqCompany })
  return { from: vi.fn().mockReturnValue({ select }) } as never
}

describe('K2 equity roll-forward', () => {
  it('shows opening, prior-result transfer, current result and closing columns', async () => {
    const result = await buildK2EquityRollforward(
      supabaseWith([{ event_type: 'prior_year_result_transfer', amount: 9386.58 }]),
      'company',
      'period',
      mockModel(),
    )
    expect(result.rows.map((entry) => entry.label)).toEqual([
      'Ingående balans',
      'Omföring av föregående års resultat',
      'Årets resultat',
      'Utgående balans',
    ])
    expect(result.rows.at(-1)).toMatchObject({
      aktiekapital: 25200,
      balanserat_resultat: -13595.31,
      arets_resultat: 17689.5,
    })
  })

  it('never guesses that an unexplained residual is a dividend', async () => {
    const model = mockModel()
    model.totals.egetKapital.current -= 1000
    const result = await buildK2EquityRollforward(
      supabaseWith([{ event_type: 'prior_year_result_transfer', amount: 9386.58 }]),
      'company',
      'period',
      model,
    )
    expect(result.rows.some((entry) => /utdelning/i.test(entry.label))).toBe(false)
    expect(result.rows.some((entry) => /manuell granskning/i.test(entry.label))).toBe(true)
    expect(result.reconciled).toBe(false)
  })
})

describe('Å3/Å4 first-year retained earnings', () => {
  function firstYear(retained: number) {
    const model = mockModel()
    model.br.Aktiekapital = { current: 25000, previous: null }
    model.br.AretsResultatEgetKapital = { current: -500, previous: null }
    model.br.BalanseratResultat = { current: retained, previous: null }
    model.totals.egetKapital = { current: 24500 + retained, previous: null }
    return model
  }

  it.each([500, 1500])('preserves both contributions and a repayment of %i even at zero net', async repayment => {
    const result = await buildK2EquityRollforward(supabaseWith([
      { event_type: 'shareholder_contribution', amount: 1500 },
      { event_type: 'shareholder_contribution_repayment', amount: repayment },
      { event_type: 'dividend_proposal', amount: 100 },
    ]), 'company', 'period', firstYear(1500 - repayment), { firstYear: true })
    expect(result.rows).toMatchObject([
      { label: 'Aktieägartillskott', balanserat_resultat: 1500 },
      { label: 'Återbetalning av aktieägartillskott', balanserat_resultat: -repayment },
      { label: 'Årets resultat', arets_resultat: -500 },
      { label: 'Utgående balans', amount: 26000 - repayment },
    ])
  })

  it.each([[], [{ event_type: 'prior_year_result_transfer', amount: 1000 }]].map(events => ({events})))(
    'does not treat an unexplained balance or a transfer as a contribution ($events)', async ({ events }) => {
      const result = await buildK2EquityRollforward(supabaseWith(events), 'company', 'period', firstYear(1000), { firstYear: true })
      expect(result.rows.map(row => row.label)).not.toContain('Aktieägartillskott')
      expect(result.rows.find(row => row.label.includes('manuell granskning'))).toMatchObject({
        balanserat_resultat: 1000, amount: 1000, aktiekapital: 0,
      })
      expect(result.reconciled).toBe(false)
    },
  )
})
