import { fixture, sql, write } from './lab.mjs'
// Same date and company for all series. Only synthetic lab data, no DDL or changes.
const { company } = fixture
const base = `from journal_entry_lines l join journal_entries j on j.id=l.journal_entry_id
where j.company_id='${company}' and l.account_number='1930' and j.status in ('posted','reversed') and j.entry_date <= '2026-12-26'`
const scope = " and j.entry_date>='2026-01-01'"
function read(query) {
  return sql("begin transaction read only; set local statement_timeout='55s'; " + query + '; rollback;')
}
const rows = []
for (const [id, clause] of [
  ['history', ''],
  ['period', scope],
]) {
  const [n, posted, net] = read(
    `select count(*),count(*) filter(where j.status='posted'),sum(l.debit_amount-l.credit_amount) filter(where j.status='posted') ${base} ${clause}`,
  )
    .split('|')
    .map(Number)
  const pages = Math.floor(n / 1000) + 1
  const list = `select l.id,l.debit_amount,l.credit_amount,j.id,j.company_id,j.entry_date,j.status,j.source_type ${base} ${clause} order by l.id`
  // This measures three equivalent PostgreSQL selections, not the PostgREST HTTP path.
  const test = {
    first: list + ' limit 1000',
    last: list + ' offset ' + (pages - 1) * 1000 + ' limit 1000',
    aggregate: `select count(*),sum(l.debit_amount-l.credit_amount) ${base} ${clause} and j.status='posted'`,
  }
  for (const [kind, query] of Object.entries(test)) {
    const metrics = []
    for (let i = 0; i < 3; i++) {
      const [r] = JSON.parse(read('explain (analyze,buffers,format json) ' + query))
      metrics.push({
        ms: r['Execution Time'],
        hits: r.Plan['Shared Hit Blocks'],
        reads: r.Plan['Shared Read Blocks'],
        rows: r.Plan['Actual Rows'],
      })
    }
    const sample = {
      id,
      kind,
      n,
      posted,
      net,
      pages,
      metrics,
      median: metrics.map((m) => m.ms).sort((a, b) => a - b)[1],
    }
    rows.push(sample)
    write('balance', rows)
    console.log(id, kind, n, pages, net, sample.median)
  }
}
