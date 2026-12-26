// Read-only cross-check after all tests have completed. Save aggregate evidence only.
import { fixture, sql, folder } from './suite.mjs'
import { read } from '../inventory.mjs'
import { writeFileSync } from 'node:fs'
const where = "company_id='" + fixture.company + "'"
const values = sql(`begin transaction isolation level repeatable read read only;
select count(*) from api_keys where ${where} and revoked_at is null and name like 'Lab %';
select count(*) from salary_runs where ${where} and period_year=2026 and period_month=9;
select count(*) from employees where ${where} and first_name='Lab' and last_name in ('Kalender','Webb') and is_active;
with sums as (
 select e.id,count(l.id) n,sum(l.debit_amount) dr,sum(l.credit_amount) cr
 from journal_entries e left join journal_entry_lines l on e.id=l.journal_entry_id
 where e.${where} and e.status in ('posted','reversed') group by e.id
)
select count(*),sum(n),count(*) filter(where n<2 or dr is null or cr is null or dr<>cr) from sums;
commit;`)
  .split(/[|\n]/)
  .map(Number)
if (values.length !== 6 || !values.every(Number.isSafeInteger)) throw Error('Missing local totals')
const names = [
  'Aktiva integrationsklienter från provet',
  'Kvarvarande lönekörningar september 2026',
  'Aktiva provanställningar för kalender och webb',
  'Bokförda eller vända verifikationer i testbolaget',
  'Tillhörande rader',
  'Verifikationer med färre än två rader, saknade summor eller olika debet och kredit',
]
const [all, scope] = sql(read('tests/audit/extended/final.sql')).split('\n')
if (!/^posted-and-reversed\|[0-9|.]+$/.test(all) || !/^scope\|[0-9|]+$/.test(scope))
  throw Error('Missing lab totals')
const [, entries, lines, unbalanced, debit, credit] = all.split('|').map(Number)
if (!entries || !lines || unbalanced !== 0 || debit !== credit || scope !== 'scope|0|0') process.exitCode = 1
const text =
  names.map((n, i) => n + ' = ' + values[i]).join('\n') +
  '\n\nHela syntetiska labbet enligt extended/final.sql\n' +
  all +
  '\n' +
  scope +
  '\n'
writeFileSync(folder + '/kontroll.txt', text)
console.log(text)
if (values.some((n, i) => (i === 3 || i === 4 ? n <= 0 : n !== 0))) process.exitCode = 1
