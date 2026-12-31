import { expect, it, vi } from 'vitest'
import { generateResultatrapport, createResultKpiContext } from '../resultatrapport'

it.each([null, 'opening-voucher'])('preserves formal monthly and annual results without prior balances (%s)', async opening => {
  const period = { period_start:'2026-01-01', period_end:'2026-12-31', opening_balance_entry_id:opening }
  const lines = [
    { account_number:'1930', debit_amount:25000, credit_amount:0 },
    { account_number:'2099', debit_amount:0, credit_amount:25000 },
  ].map((line, i) => ({ ...line, id: String(i) }))
  const from = (table: string) => ({
    select() { return this }, eq() { return this }, order() { return this },
    async single() { return { data:period } },
    async range() { return { count: lines.length, data:table === 'journal_entry_lines' ? lines : [] } },
  })
  const rpc = vi.fn(async (name: string, args: Record<string,unknown>) => {
    if (name === 'compute_prior_opening_balances_snapshot') return { data: lines.map(l => ({
      account_number:l.account_number, debit:l.debit_amount, credit:l.credit_amount,
    })) }
    expect(name).toBe('account_period_sums')
    expect(args.p_exclude_entry_id).toBe(opening)
    expect(args.p_exclude_source_types).toContain('year_end_closing')
    const income = args.p_from_date === '2026-02-01' ? 251.6 : args.p_to_date === '2026-01-31' ? 750 : 1001.6
    return { data:[
      { account_number:'3001', debit:0, credit:income },
      { account_number:'5010', debit:100.35, credit:0 },
      { account_number:'8999', debit:0, credit:9000 },
    ], count:3 }
  })
  const db = { from, rpc } as never
  for (const fromDate of ['2026-02-01', undefined]) {
    const window = { fromDate, toDate:'2026-02-28' }
    const full = await generateResultatrapport(db,'c','p',window)
    // The full report still computes opening balances for sub-periods.
    expect(rpc.mock.calls.filter(([name]) => name === 'account_period_sums')).toHaveLength(fromDate ? 2 : 1)
    rpc.mockClear()
    const kpi = await generateResultatrapport(db,'c','p',{ ...window, kpi: createResultKpiContext(db, { ...period, id: 'p', company_id: 'c' }) })
    expect(kpi).toEqual(full)
    expect(kpi.net_result_current).toBe(fromDate ? 151.25 : 901.25)
    expect(rpc).toHaveBeenCalledExactlyOnceWith('account_period_sums', expect.objectContaining({
      p_from_date: fromDate ?? null, p_to_date: '2026-02-28',
      p_exclude_entry_id: opening, p_exclude_source_types: expect.arrayContaining(['year_end', 'year_end_closing']),
    }), expect.anything())
    rpc.mockClear()
  }
})

it('rejects a KPI context for a different client, company or year', async () => {
  const db = {} as never
  const kpi = createResultKpiContext(db, {
    id: 'p', company_id: 'c', period_start: '2026-01-01', period_end: '2026-12-31',
    opening_balance_entry_id: null,
  })
  const window = { toDate: '2026-02-28', kpi }
  for (const [client, company, year] of [[db, 'c', 'old'], [db, 'other', 'p'], [{} as never, 'c', 'p']] as const) {
    await expect(generateResultatrapport(client, company, year, window)).rejects.toThrow('Räkenskapsåret')
  }
})
