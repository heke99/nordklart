// Run alone in the disposable volume lab, after the three-account benchmarks.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fixture, login, sql, uuid } from './local.mjs'
import { verify } from './sie-previous.mjs'

const company = uuid(fixture.company)
const period = uuid(fixture.period)
const marker = 'parallel-' + randomUUID()
const accounts = () => sql(`select account_number from chart_of_accounts
  where company_id='${company}' and is_active order by account_number`).split('\n')
const original = accounts()
assert.deepEqual(original, ['1930', '2611', '3001'])
const sessions = []
try {
  sql(`insert into chart_of_accounts (company_id,user_id,account_number,account_name,
    account_class,account_type,normal_balance,description)
    select company_id,user_id,n::text,'Testkonto '||n,account_class,account_type,normal_balance,'${marker}'
    from chart_of_accounts cross join generate_series(1000,2499) n
    where company_id='${company}' and account_number=case when n<2000 then '1930' else '2611' end and n<>1930`)
  const expected = accounts()
  assert.equal(expected.length, 1502)
  for (let i=0;i<3;i++) sessions.push(await login())
  console.log('parallel\tsample\tstart_ms\ttotal_ms\tbytes\taccounts\tvouchers\tlines')
  for (const group of [sessions.slice(0,1), sessions]) {
    const results = await Promise.allSettled(group.map(async (session, i) => {
      const start = Date.now()
      const response = await session.send('/api/reports/sie-export?period_id='+period)
      assert.equal(response.http,200,response.code)
      assert.equal(response.type,'application/octet-stream')
      const numbers = [...response.bytes.toString('latin1').matchAll(/^#KONTO (\d+) /gm)].map(m=>m[1])
      assert.deepEqual(numbers.sort(),expected)
      return [group.length,i+1,start,response.ms,response.bytes.length,numbers.length,...verify(response.bytes)]
    }))
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason
      console.log(result.value.join('\t'))
    }
  }
} finally {
  sql(`delete from chart_of_accounts where company_id='${company}' and description='${marker}'`)
  await Promise.allSettled(sessions.map(s=>s.close()))
  assert.deepEqual(accounts(),original)
}
