// D2 synthetic cases. No inserts or DDL, even for fixtures. Run from the repository root.
const { readFileSync } = require('node:fs')
const assert = require('node:assert/strict')
const { Client } = require('pg')
const socket = process.argv[2]
assert.ok(socket?.startsWith('/'), 'An isolated PostgreSQL 17 Unix socket directory is required')
const client = new Client({ host: socket, port: 58495, user: 'postgres', database: 'postgres' })
const sql = readFileSync('tests/audit/annual-history.sql', 'utf8')
const tableNames = [
  'arsredovisning_submissions',
  'annual_report_versions',
  'annual_report_projects',
  'annual_report_audit_events',
]
const start = sql.indexOf('WITH\n')
const end = sql.indexOf('ROLLBACK;')
let query = sql.slice(start, end).replace("'[]'::jsonb", '$1::jsonb')
for (const [i, name] of tableNames.entries()) {
  query = query.replaceAll('public.' + name, 'fixture_' + i)
}
const sources = tableNames.map(
  (name, i) =>
    'fixture_' +
    i +
    ' AS (SELECT * FROM jsonb_populate_recordset(NULL::public.' +
    name +
    ', $' +
    (i + 2) +
    '::jsonb))',
)
query = query.replace('WITH\n', 'WITH ' + sources.join(',') + ',\n')
const id = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const scope = { company_id: id(1), fiscal_period_id: id(2) }
const now = '2026-03-11T00:00:00Z'
const base = { ...scope, environment: 'prod', idnummer: 'case-1' }
const submission = {
  ...base,
  id: id(3),
  handling_typ: 'arsredovisning_komplett',
  status: 'registrerad',
  registered_at: now,
  archived_document_id: id(4),
  payload_hash: 'a'.repeat(64),
}
const version = {
  ...scope,
  id: id(5),
  project_id: id(6),
  status: 'registered',
  registered_at: now,
  ixbrl_document_id: id(4),
  ixbrl_sha256: 'a'.repeat(64),
}
const project = { ...scope, id: id(6), status: 'registered', current_version_id: id(5) }
const receipt = { ...base, decision: 'registrerad' }
const negative = { ...submission, status: 'avslutad', registered_at: null }
const closed = { ...receipt, decision: 'avslutad' }
const signed = { ...version, status: 'signed', registered_at: null }
const event = (type, status) => ({
  ...scope,
  project_id: id(6),
  report_version_id: id(5),
  event_type: 'annual_report_' + type,
  new_value: { submission_id: id(3), submission_status: status },
})
const matched = { 'submission.independently_matched': 1 }
const unsupported = { 'version.registered_without_local_receipt': 1 }
const missing = { 'submission.no_independent_receipt': 1 }
async function run() {
  await client.connect()
  await client.query(sql.slice(0, start))
  try {
    const {
      rows: [db],
    } = await client.query(
      "SELECT current_setting('server_version') AS pg, inet_server_addr() IS NULL AS local, current_setting('transaction_read_only') AS ro",
    )
    assert.equal(db.local, true)
    assert.match(db.pg, /^17\./)
    assert.equal(db.ro, 'on')
    console.log(db)
    // Resolve the unmodified statement against the migrated synthetic schema.
    const {
      rows: [baseline],
    } = await client.query(sql.slice(start, end))
    assert.equal(baseline.read_only, 'on')
    console.log('synthetic cluster aggregate', baseline)
    let n = 0
    async function check(
      name,
      counts,
      { r = [receipt], s = [submission], v = [version], p = [project], e = [] } = {},
    ) {
      const {
        rows: [row],
      } = await client.query(
        query,
        [r, s, v, p, e].map((x) => JSON.stringify(x)),
      )
      assert.equal(row.read_only, 'on')
      assert.equal(+row.closed, s.filter((x) => x.environment === 'prod' && x.status === 'avslutad').length)
      assert.equal(
        +row.registered,
        s.filter(
          (x) =>
            x.environment === 'prod' &&
            x.status === 'registrerad' &&
            x.handling_typ !== 'revisionsberattelse',
        ).length,
      )
      assert.deepEqual(row.counts, counts, name)
      console.log(++n, name)
    }
    await check('clean registration and duplicate receipt', matched, {
      r: [receipt, receipt],
      e: [event('filed', 'inkommen'), event('registered', 'registrerad')],
    })
    await check('no independent evidence', missing, { r: [] })
    await check('authority refuses registration', { 'submission.decision_disagrees': 1 }, { r: [closed] })
    await check(
      'opposite decisions for same case',
      { 'submission.contradictory_receipts': 1 },
      { r: [receipt, closed] },
    )
    await check(
      'historical false registration',
      {
        ...matched,
        ...unsupported,
        'event.unsupported_filing_event': 1,
        'event.unsupported_registration_event': 1,
      },
      { s: [negative], r: [closed], e: [event('filed', 'uploaded'), event('registered', 'avslutad')] },
    )
    await check('negative verdict leaves report signed', matched, {
      s: [negative],
      r: [closed],
      p: [{ ...project, status: 'signed' }],
      v: [signed],
    })
    await check(
      'orphan registration and receipt',
      { ...unsupported, 'receipt.unmatched_receipt': 1 },
      { s: [] },
    )
    await check(
      'no version',
      { 'submission.unmatched_artifact': 1, 'project.registered_without_version': 1 },
      { v: [] },
    )
    await check(
      'wrong hash',
      { ...unsupported, 'submission.unmatched_artifact': 1 },
      { s: [{ ...submission, payload_hash: 'b'.repeat(64) }] },
    )
    await check('legacy document field', matched, {
      s: [{ ...submission, archived_document_id: null, dokument_id: id(4) }],
    })
    await check(
      'wrong document',
      { ...unsupported, 'submission.unmatched_artifact': 1 },
      { s: [{ ...submission, archived_document_id: id(7) }] },
    )
    await check(
      'test, acceptance and audit-only records ignored',
      {},
      {
        r: [{ ...receipt, environment: 'test' }],
        s: [
          { ...submission, environment: 'accept' },
          { ...submission, environment: 'test' },
          { ...submission, handling_typ: 'revisionsberattelse' },
        ],
        p: [],
        v: [],
      },
    )
    await check(
      'no number',
      { ...missing, ...unsupported, 'submission.missing_number': 1 },
      { s: [{ ...submission, idnummer: ' ' }], r: [] },
    )
    await check(
      'ambiguous number',
      { ...unsupported, 'submission.ambiguous_number': 2 },
      { s: [submission, { ...submission, id: id(99) }] },
    )
    await check(
      'different company and period',
      { ...missing, 'receipt.unmatched_receipt': 2 },
      {
        r: [
          { ...receipt, company_id: id(7) },
          { ...receipt, fiscal_period_id: id(7) },
        ],
      },
    )
    await check(
      'negative attempt followed by success',
      { 'submission.independently_matched': 2, 'event.unsupported_registration_event': 1 },
      {
        s: [negative, { ...submission, id: id(91), idnummer: 'retry' }],
        r: [closed, { ...receipt, idnummer: 'retry' }],
        e: [event('registered', 'avslutad')],
      },
    )
    await check(
      'missing registration time',
      { ...unsupported, 'submission.decision_time_conflict': 1 },
      { s: [{ ...submission, registered_at: null }] },
    )
    await check(
      'mismatched project and version',
      { ...matched, 'version.local_receipt_without_registration': 1, 'version.project_status_conflict': 1 },
      { v: [signed] },
    )
    await check('independent test receipt ignored', missing, { r: [{ ...receipt, environment: 'accept' }] })
    await check('old version remains checkable', matched, {
      p: [{ ...project, current_version_id: id(90), status: 'signed' }],
      v: [version, { ...signed, id: id(90), ixbrl_document_id: id(91) }],
    })
    await check(
      'historical false filing after upload',
      { 'event.unsupported_filing_event': 1 },
      {
        r: [],
        s: [{ ...submission, status: 'uploaded', registered_at: null }],
        v: [{ ...signed, status: 'filed' }],
        p: [{ ...project, status: 'filed' }],
        e: [event('filed', 'uploaded')],
      },
    )
    await check(
      'unmatched version across periods',
      { ...unsupported, 'submission.unmatched_artifact': 1 },
      { s: [{ ...submission, fiscal_period_id: id(10) }], r: [{ ...receipt, fiscal_period_id: id(10) }] },
    )
    await check('no records', {}, { r: [], s: [], v: [], p: [] })
  } finally {
    await client.query('ROLLBACK')
  }
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => client.end())
