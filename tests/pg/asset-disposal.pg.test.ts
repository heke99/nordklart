import { it, expect } from 'vitest'
import { seedSettlementCompany } from './settlement-fixtures'
import { getPool, withServiceRole } from './setup'
import { insertChartAccounts, insertFiscalPeriod } from './fixtures'

async function setup() {
  const s = await seedSettlementCompany()
  await insertChartAccounts({ ...s, accountNumbers: ['1220','6991'] })
  const { rows: [asset] } = await getPool().query(
    `INSERT INTO assets(user_id, company_id, name, category, acquisition_date, acquisition_cost,
      useful_life_months, bas_asset_account, bas_accumulated_account, bas_expense_account)
    VALUES ($1,$2,'Test','equipment','2026-01-02',48000,60,'1220','1229','7832')
    RETURNING id, updated_at::text`, [s.userId, s.companyId])
  const dispose = (date: string, treatment = 'standard_25', accumulated = 0) => withServiceRole(async db => {
    const plan = {
      entry_date: date, source_type: 'manual', source_id: asset.id, fiscal_period_id: s.fiscalPeriodId,
      description: 'Avyttring',
      lines: [
        { account_number: '1220', credit_amount: 48000 },
        { account_number: '1930', debit_amount: 60000 },
        { account_number: '2611', credit_amount: 12000 },
        ...(accumulated ? [
          { account_number: '1229', debit_amount: accumulated },
          { account_number: '3973', credit_amount: accumulated },
        ] : []),
      ],
    }
    const fields = { disposed_at: date, disposed_proceeds: 60000, disposed_proceeds_vat: 12000,
      disposed_vat_treatment: treatment }
    const { rows } = await db.query('SELECT public.commit_asset_disposal($1,$2,$3,$4,$5,$6,$7) AS result',
      [s.companyId,s.userId,asset.id,asset.updated_at,accumulated,plan,fields])
    return rows[0].result
  })
  const entries = async () => (await getPool().query(
    'SELECT * FROM journal_entries WHERE company_id=$1 AND source_id=$2', [s.companyId,asset.id])).rows
  return { s, asset, dispose, entries }
}

async function reversedDepreciation(replace: boolean) {
  const fixture = await setup()
  const { s, asset } = fixture
  await insertChartAccounts({ ...s, accountNumbers: ['1229', '7832', '3973'] })
  await withServiceRole(async db => {
    const { rows: [original] } = await db.query(
      `INSERT INTO public.journal_entries
        (user_id,company_id,fiscal_period_id,voucher_number,voucher_series,entry_date,description,source_type,status)
       VALUES ($1,$2,$3,0,'A','2026-03-31','Avskrivning','year_end_depreciation','draft') RETURNING id`,
      [s.userId, s.companyId, s.fiscalPeriodId])
    await db.query(
      `INSERT INTO public.journal_entry_lines (journal_entry_id,account_number,debit_amount,credit_amount)
       VALUES ($1,'7832',12000,0), ($1,'1229',0,12000)`, [original.id])
    await db.query('SELECT public.post_depreciation_batch($1,$2,$3,$4::jsonb)', [
      s.companyId, s.userId, s.fiscalPeriodId,
      JSON.stringify([{ asset_id: asset.id, journal_entry_id: original.id, amount: 12000 }]),
    ])
    const reversal = {
      fiscal_period_id: s.fiscalPeriodId, entry_date: '2026-04-10', description: 'Vänd avskrivning',
      source_type: 'storno', source_id: null,
      lines: [
        { account_number: '7832', credit_amount: 12000 },
        { account_number: '1229', debit_amount: 12000 },
      ],
    }
    const correction = replace ? {
      fiscal_period_id: s.fiscalPeriodId, entry_date: '2026-04-20', description: 'Rätta avskrivning',
      source_type: 'correction', source_id: null,
      lines: [
        { account_number: '7832', debit_amount: 9000 },
        { account_number: '1229', credit_amount: 9000 },
      ],
    } : null
    await db.query('SELECT public.reverse_journal_entry_v2($1,$2,$3,$4,$5,$6,$7)', [
      s.companyId, s.userId, original.id, reversal, reversal.entry_date, correction, correction?.entry_date ?? null,
    ])
  })
  const balance = async () => (await getPool().query(
    `SELECT sum(l.credit_amount - l.debit_amount)::float AS amount
       FROM public.journal_entries e JOIN public.journal_entry_lines l ON l.journal_entry_id = e.id
      WHERE e.company_id = $1 AND e.status IN ('posted','reversed') AND l.account_number = '1229'`,
    [s.companyId])).rows[0].amount
  return { ...fixture, balance }
}

it.each([
  { replace: true, net: 9000, before: '2026-04-19', latest: '2026-04-20' },
  { replace: false, net: 0, before: '2026-04-09', latest: '2026-04-10' },
])('uses ledger depreciation of $net after reversal and enforces the latest posting date', async ({
  replace, net, before, latest,
}) => {
  const { dispose, entries, balance } = await reversedDepreciation(replace)
  expect(await balance()).toBe(net)
  await expect(dispose(latest, 'standard_25', 12000)).rejects.toThrow(/Depreciation changed/)
  await expect(dispose(before, 'standard_25', net)).rejects.toThrow(/Invalid disposal date/)
  expect(await entries()).toHaveLength(0)
  const result = await dispose(latest, 'standard_25', net)
  expect(result.asset.disposed_at).toBe(latest)
  expect(await entries()).toHaveLength(1)
  expect(await balance()).toBe(0)
})

it('rejects early disposal and rolls back a failed asset write including the journal', async () => {
  const { dispose,entries } = await setup()
  await expect(dispose('2026-01-01')).rejects.toThrow(/Invalid disposal/)
  await expect(dispose('2026-01-02','invalid')).rejects.toThrow(/assets_disposed_vat_treatment_check/)
  expect(await entries()).toHaveLength(0)
  const result = await dispose('2026-01-02')
  expect(result.asset.disposed_at).toBe('2026-01-02')
  expect(result.disposal_entry.lines).toHaveLength(3)
  expect(await entries()).toHaveLength(1)
})

it('only posts once even on concurrent requests and blocks later depreciation', async () => {
  const { dispose, entries, asset, s } = await setup()
  const previous = await insertFiscalPeriod({ ...s, periodStart: '2025-01-01', periodEnd: '2025-12-31', name: '2025' })
  const schedule = (period: string) => getPool().query(
    'INSERT INTO depreciation_schedules(company_id,asset_id,fiscal_period_id,planned_depreciation,user_id) VALUES ($1,$2,$3,12000,$4)',
    [s.companyId,asset.id,period,s.userId])
  await expect(schedule(previous)).rejects.toThrow(/Invalid depreciation/)
  await expect(getPool().query('UPDATE assets SET salvage_value=48001 WHERE id=$1',[asset.id]))
    .rejects.toThrow(/assets_salvage_ceiling/)
  const results = await Promise.allSettled([dispose('2026-12-02'),dispose('2026-12-02')])
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  await expect(schedule(s.fiscalPeriodId)).rejects.toThrow(/Invalid depreciation/)
  expect(await entries()).toHaveLength(1)
})
