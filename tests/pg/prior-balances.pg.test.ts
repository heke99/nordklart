import { expect, it } from 'vitest'
import { getPool, withUserContext } from './setup'
import { insertFiscalPeriod, seedCompany } from './fixtures'

it('carries all lines of the first opening voucher, with no later duplicate or P&L balance', async () => {
  const s = await seedCompany()
  const posted = async (voucher: number, date: string, type: string, lines: [string,number,number][], period = s.fiscalPeriodId) => {
    await getPool().query(
      `with e as (
        insert into public.journal_entries
          (user_id,company_id,fiscal_period_id,voucher_number,voucher_series,entry_date,description,source_type,status)
        values ($1,$2,$3,$4,'A',$5,'IB split',$6,'posted') returning id
      )
      insert into public.journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
      select e.id,l->>0,(l->>1)::numeric,(l->>2)::numeric from e,jsonb_array_elements($7) l`,
      [s.userId,s.companyId,period,voucher,date,type,JSON.stringify(lines)],
    )
  }
  const balances = (start: string) => withUserContext(s.userId, async client =>
    (await client.query(
      'select account_number, debit::float, credit::float from public.compute_prior_opening_balances($1,$2) order by 1',
      [s.companyId,start],
    )).rows,
  )
  await posted(1,'2026-01-01','opening_balance', [['1930',300.25,0],['1930',199.75,0],['2099',0,500]])
  await posted(2,'2026-01-01','manual', [['1930',75,0],['3001',0,75]])
  await posted(3,'2026-02-01','manual', [['1910',50,0],['3001',0,50]])
  expect(await balances('2026-01-01')).toEqual([])
  expect(await balances('2026-02-01')).toEqual([
    {account_number:'1930',debit:575,credit:0},
    {account_number:'2099',debit:0,credit:500},
  ])
  await posted(4,'2026-12-31','manual', [['3001',125,0],['2099',0,125]])
  const next = await insertFiscalPeriod({ ...s, name:'2027', periodStart:'2027-01-01', periodEnd:'2027-12-31' })
  await posted(1,'2027-01-01','opening_balance', [
    ['1930',575,0],['1910',50,0],['2099',0,625],['1940',25,0],['2440',0,25],
  ], next)
  expect(await balances('2028-01-01')).toEqual([
    {account_number:'1910',debit:50,credit:0},
    {account_number:'1930',debit:575,credit:0},
    {account_number:'1940',debit:25,credit:0},
    {account_number:'2099',debit:0,credit:625},
    {account_number:'2440',debit:0,credit:25},
  ])
})

it('returns a single ordered snapshot of 1502 balance accounts under the calling role', async () => {
  const s = await seedCompany()
  const other = await seedCompany()
  await getPool().query(`
    with voucher as (
      insert into public.journal_entries
        (user_id,company_id,fiscal_period_id,voucher_number,voucher_series,entry_date,description,source_type,status)
      values ($1,$2,$3,1,'A','2026-01-02','Wide chart','manual','posted') returning id
    )
    insert into public.journal_entry_lines(journal_entry_id,account_number,debit_amount,credit_amount)
    select id,n::text,case when n < 2501 then 0.01 else 0 end,case when n = 2501 then 15.01 else 0 end
    from voucher cross join generate_series(1000,2501) n`, [s.userId,s.companyId,s.fiscalPeriodId])
  const read = (user: string) => withUserContext(user, async client =>
    (await client.query("select public.compute_prior_opening_balances_snapshot($1,'2027-01-01') as balances", [s.companyId])).rows[0].balances)
  const rows = await read(s.userId)
  expect(rows).toHaveLength(1502)
  expect(rows[0]).toEqual({ account_number: '1000', debit: 0.01, credit: 0 })
  expect(rows.at(-1)).toEqual({ account_number: '2501', debit: 0, credit: 15.01 })
  expect(await read(other.userId)).toEqual([])
})
