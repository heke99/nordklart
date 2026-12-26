import { execFileSync } from 'node:child_process'
import { login } from '../extended/local.mjs'
import { fixture, sql, write } from './lab.mjs'
const { company, period } = fixture
const base = '/api/reports/general-ledger/xlsx'
const from =
  "from journal_entries j join journal_entry_lines l on l.journal_entry_id=j.id where j.company_id='" +
  company +
  "'"
const reference = sql(
  'select l.account_number,count(*),round(sum(l.debit_amount)*100),round(sum(l.credit_amount)*100) ' +
    from +
    " and j.fiscal_period_id='" +
    period +
    "' and j.status in ('posted','reversed') and j.id is distinct from (select opening_balance_entry_id from fiscal_periods where id='" +
    period +
    "' and company_id='" +
    company +
    "') group by 1 order by 1",
)
  .split('\n')
  .map((l) => l.split('|').map(Number))
const py = `import sys,zipfile,io,json,re,xml.etree.ElementTree as ET
from decimal import Decimal
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
 root=ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
 result={}
 for row in root.findall('.//{*}row'):
  values={c.get('r')[0]:c.findtext('{*}is/{*}t') or c.findtext('{*}v') or '' for c in row.findall('{*}c')}
  if not re.fullmatch('[0-9]{4}',values.get('A','')):continue
  num=int(values['A'])
  r=result.setdefault(num,[num,0,0,0])
  if values.get('E') in ('Ingående balans','Utgående balans') and not values.get('D'):continue
  r[1]+=1
  for i,key in enumerate(('G','H')):
   r[2+i]+=int(round(Decimal(values[key])*100))
 print(json.dumps(sorted(result.values())))`
const rows = []
const ctx = await login()
async function check(path, label, params, expected, extract) {
  const s = performance.now()
  const row = { path, label, expected }
  try {
    const r = await ctx.send(path + '?' + new URLSearchParams(params))
    row.http = r.http
    row.actual = r.http === 200 ? extract(r) : null
    row.state =
      r.http === 200 && JSON.stringify(row.expected) === JSON.stringify(row.actual) ? 'PASS' : 'FAIL'
  } catch (e) {
    row.state = 'BLOCKED'
    row.actual = e.name
  }
  row.ms = Math.round(performance.now() - s)
  rows.push(row)
  write('compare', rows)
  console.log(label, row.state, row.http, row.ms, JSON.stringify(row.actual)?.slice(0, 100))
}
try {
  for (const account of ['3001', '1930', '9999', '']) {
    const params = { period_id: period }
    if (account) {
      params.account_from = account
      params.account_to = account
    }
    await check(
      base,
      'Excel ' + (account || 'alla'),
      params,
      reference.filter((r) => !account || r[0] === Number(account)),
      (r) => JSON.parse(execFileSync('python3', ['-c', py], { input: r.bytes, encoding: 'utf8' })),
    )
  }
  for (const start of ['2026-01-01', '2026-08-01']) {
    const end = '2026-12-26'
    const expected = sql(
      `select coalesce(sum(l.debit_amount-l.credit_amount),0),coalesce(sum(l.debit_amount-l.credit_amount) filter (where coalesce(j.source_type,'') not in ('opening_balance','storno','correction')),0) ${from} and j.status='posted' and j.entry_date between '${start}' and '${end}' and l.account_number='1930'`,
    )
      .split('|')
      .map(Number)
    await check(
      '/api/reconciliation/bank/status',
      '1930 från ' + start,
      { account_number: '1930', date_from: start, date_to: end },
      expected,
      (r) => [r.json.data.gl_1930_balance, r.json.data.gl_1930_period_movement],
    )
  }
} finally {
  await ctx.close()
}
if (rows.some((r) => r.state !== 'PASS')) process.exitCode = 1
