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
  const dispose = (date: string, treatment = 'standard_25') => withServiceRole(async db => {
    const plan = {
      entry_date: date, source_type: 'manual', source_id: asset.id, fiscal_period_id: s.fiscalPeriodId,
      description: 'Avyttring',
      lines: [
        { account_number: '1220', credit_amount: 48000 },
        { account_number: '1930', debit_amount: 60000 },
        { account_number: '2611', credit_amount: 12000 },
      ],
    }
    const fields = { disposed_at: date, disposed_proceeds: 60000, disposed_proceeds_vat: 12000,
      disposed_vat_treatment: treatment }
    const { rows } = await db.query('SELECT public.commit_asset_disposal($1,$2,$3,$4,0,$5,$6) AS result',
      [s.companyId,s.userId,asset.id,asset.updated_at,plan,fields])
    return rows[0].result
  })
  const entries = async () => (await getPool().query(
    'SELECT * FROM journal_entries WHERE company_id=$1 AND source_id=$2', [s.companyId,asset.id])).rows
  return { s, asset, dispose, entries }
}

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
