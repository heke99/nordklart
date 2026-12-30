import { describe, expect, it, vi } from 'vitest'
import { buildK2EquityRollforward } from '../equity-rollforward'
import { applyVerifiedComparativeSnapshot, buildK2FormalReportModel, type K2FormalReportModel } from '@/lib/bokslut/formal-report/k2-model'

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

function supabaseWith(events: unknown[], count: number | null = events.length) {
  const order = vi.fn().mockResolvedValue({ data: events, count, error: null })
  const eqPeriod = vi.fn().mockReturnValue({ order })
  const eqCompany = vi.fn().mockReturnValue({ eq: eqPeriod })
  const select = vi.fn().mockReturnValue({ eq: eqCompany })
  return { from: vi.fn().mockReturnValue({ select }) } as never
}

describe('K2 equity roll-forward', () => {
  it.each([2, null])('rejects incomplete equity events even when the visible transfer reconciles (count %s)', async count => {
    const subset = [{ event_type: 'prior_year_result_transfer', amount: 9386.58 }]
    await expect(buildK2EquityRollforward(supabaseWith(subset, count), 'c', 'p', mockModel()))
      .rejects.toThrow('Ofullständigt underlag för förändringar i eget kapital')
  })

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

describe('K2 presentation of a posted 2099/2098 transfer without an equity event', () => {
  function voucher(profit: number) {
    return {
      id: 'transfer', status: 'posted', reversed_by_id: null, reverses_id: null, correction_of_id: null,
      line_count: [{ count: 2 }],
      lines: [
        { account_number: '2098', debit_amount: String(Math.max(-profit, 0)), credit_amount: String(Math.max(profit, 0)) },
        { account_number: '2099', debit_amount: String(Math.max(profit, 0)), credit_amount: String(Math.max(-profit, 0)) },
      ],
    }
  }

  function year(result: number, retained: number) {
    const row = (account_number: string, net: number) => ({
      account_number, account_name: account_number, closing_debit: Math.max(0, net), closing_credit: Math.max(0, -net),
    })
    return {
      preClosing: [row('3001', -5000), row('6110', 5000 - result)],
      full: [row('1930', 25000 + retained + result), row('2081', -25000), row('2098', -retained), row('2099', -result)],
    }
  }

  async function report(opening2099: number, entries: unknown[], events: unknown[] = [], count = entries.length,
    previous = Math.sign(opening2099) * 10000.50) {
    const prior = buildK2FormalReportModel(year(previous, 0), null)
    const model = applyVerifiedComparativeSnapshot(buildK2FormalReportModel(year(2000, opening2099), null), prior)
    const filters = vi.fn().mockReturnThis()
    const query = {
      select: vi.fn().mockReturnThis(), eq: filters, in: vi.fn().mockReturnThis(),
      limit: () => ({ data: entries, count, error: null }),
    }
    const from = vi.fn((table: string) => {
      if (table === 'journal_entries') return query
      expect(table).toBe('year_end_equity_events')
      return {
        select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
        order: () => ({ data: events, count: events.length, error: null }),
      }
    })
    const result = await buildK2EquityRollforward({ from } as never, 'c', 'p', model, { opening2099 })
    return { result, filters, from, model, prior }
  }

  it.each([10000.50, -10000.50])('checks signed IB %s to the öre and moves only the displayed columns', async amount => {
    const { result, filters, model, prior } = await report(amount, [voucher(amount)])
    const previous = Math.sign(amount) * 10001
    expect(result.reconciled).toBe(true)
    expect(result.warnings).toEqual([])
    expect(prior.dispositionBasis?.result).toBe(amount)
    expect(model.dispositionBasis?.equity).toBe(amount + 2000)
    expect(model.br.BalanseratResultat.current).toBe(previous)
    expect(model.totals.tillgangar.current).toBe(27000 + previous)
    expect(model.totals.egetKapitalSkulder.current).toBe(model.totals.tillgangar.current)
    expect(result.rows).toMatchObject([
      { row_kind: 'opening', amount: 25000 + previous },
      { label: 'Omföring av föregående års resultat', balanserat_resultat: previous, arets_resultat: -previous, amount: 0 },
      { row_kind: 'result', amount: 2000 },
      { row_kind: 'closing', amount: 27000 + previous },
    ])
    expect(filters).toHaveBeenCalledWith('company_id', 'c')
    expect(filters).toHaveBeenCalledWith('fiscal_period_id', 'p')
    expect(filters).toHaveBeenCalledWith('source_type', 'result_appropriation')
  })

  it.each([
    { prior: 10000.50, ib: 10000.51, linked: false },
    { prior: -10000.51, ib: -10000.52, linked: false },
    { prior: 10000.50, ib: 10000.51, linked: true },
    { prior: 10000, ib: 10000.01, linked: true },
    { prior: 0.02, ib: 0.01, linked: false },
  ])('keeps an IB difference of one öre open for review ($prior to $ib, linked $linked)', async ({ prior, ib, linked }) => {
    const events = linked ? [{ event_type: 'prior_year_result_transfer', amount: Math.abs(ib), journal_entry_id: 'transfer' }] : []
    const { result } = await report(ib, [voucher(ib)], events, 1, prior)
    expect(result.reconciled).toBe(false)
    expect(result.rows.some(row => /manuell granskning/i.test(row.label))).toBe(true)
    expect(result.warnings.join(' ')).toContain('2099')
  })

  const booked = voucher(10000.50)
  it.each([
    { reason: 'missing', entries: [] },
    { reason: 'duplicated', entries: [booked, { ...booked, id: 'second' }] },
    { reason: 'truncated vouchers', entries: [booked], count: 2 },
    { reason: 'truncated lines', entries: [{ ...booked, line_count: [{ count: 3 }] }] },
    { reason: 'wrong direction', entries: [voucher(-10000.50)] },
    { reason: 'one öre off', entries: [voucher(10000.51)] },
    { reason: 'wrong counterpart', entries: [{ ...booked, lines: [{ ...booked.lines[0], account_number: '2898' }, booked.lines[1]] }] },
    { reason: 'unposted', entries: [{ ...booked, status: 'draft' }] },
    { reason: 'reversed', entries: [{ ...booked, status: 'reversed', reversed_by_id: 'v2' }] },
    { reason: 'reversal', entries: [{ ...booked, reverses_id: 'v0' }] },
    { reason: 'correction', entries: [{ ...booked, correction_of_id: 'v0' }] },
  ])('leaves $reason for review', async ({ entries, count }) => {
    const { result } = await report(10000.50, entries, [], count)
    expect(result.reconciled).toBe(false)
    expect(result.rows.some(row => row.label.startsWith('Omföring'))).toBe(false)
    expect(result.warnings.join(' ')).toContain('ingen verifierad omföringshändelse')
    expect(result.warnings.join(' ')).toContain('omfördelningen mellan kolumnerna')
    expect(result.warnings.join(' ')).not.toContain('restpost på 0.00 kr')
  })

  it('does not infer a transfer when the rounded comparison disagrees with IB', async () => {
    const { result } = await report(10000.49, [voucher(10000.49)])
    expect(result.reconciled).toBe(false)
  })

  it('keeps an existing link and skips the voucher lookup', async () => {
    const { result, from } = await report(10000.50, [booked], [
      { event_type: 'prior_year_result_transfer', amount: 10000.50, journal_entry_id: booked.id },
    ])
    expect(result.reconciled).toBe(true)
    expect(result.rows.filter(row => row.label.startsWith('Omföring'))).toHaveLength(1)
    expect(from).not.toHaveBeenCalledWith('journal_entries')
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
