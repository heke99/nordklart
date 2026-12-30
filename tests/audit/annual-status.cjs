// Launched by annual-status-regression.sh with a private temporary PG socket.
// Real event handler, database triggers, annual report API and status component.
const { Client } = require('pg')
const { build } = require('esbuild')
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
assert.ok(process.argv[2]?.startsWith('/'), 'Use the temporary local Unix socket from annual-status-regression.sh')
const db = new Client({ host: process.argv[2], user: 'probe', database: 'postgres' })
const doc = '11111111-1111-1111-1111-111111111111'
const supabase = {
  from(table) {
    const filters = {}
    let changes, limit
    const q = {
      select: () => q,
      eq: (k, v) => {
        filters[k] = v
        return q
      },
      in: (k, v) => {
        filters[k] = v
        return q
      },
      order: () => q,
      is: (k, v) => {
        filters[k] = v
        return q
      },
      limit: (v) => {
        limit = v
        return q
      },
      or: (text) => {
        assert.ok(text.includes(doc))
        filters.archived_document_id = doc
        return q
      },
      update: (v) => {
        changes = v
        return q
      },
      then: (resolve, reject) => read(false).then(resolve, reject),
      maybeSingle: () => read(true),
    }
    async function read(one) {
      if (table === 'fiscal_periods') return { data: { is_closed: true } }
      if (table === 'annual_report_presentation_reclassifications') return { data: [] }
      assert.ok(
        ['annual_report_projects', 'annual_report_versions', 'arsredovisning_submissions'].includes(table),
      )
      if (table !== 'arsredovisning_submissions') {
        const { rows } = await db.query('SELECT * FROM ' + table)
        return { data: one ? rows[0] : rows }
      }
      assert.equal(filters.company_id, 1)
      assert.equal(filters.environment, 'prod')
      if (changes) {
        assert.ok(Object.hasOwn(filters, 'last_handelse_nr'))
        assert.ok(Number.isSafeInteger(changes.last_handelse_nr))
        const values = [changes.last_handelse_nr, filters.id, filters.company_id, filters.status,
          filters.environment, filters.idnummer, filters.last_handelse_nr]
        const status = changes.status ? ',status=$8,registered_at=$9' : ''
        if (changes.status) values.push(changes.status,changes.registered_at)
        const { rows } = await db.query(
          'UPDATE arsredovisning_submissions SET last_handelse_nr=$1' + status +
          ' WHERE id=$2 AND company_id=$3 AND status=$4 AND environment=$5 AND idnummer=$6' +
          ' AND last_handelse_nr IS NOT DISTINCT FROM $7 RETURNING id',
          values,
        )
        return { data: rows[0] }
      }
      const { rows } = await db.query('SELECT * FROM arsredovisning_submissions ORDER BY created_at DESC')
      const filtered = rows
        .filter((row) =>
          Object.entries(filters).every(([k, v]) => (Array.isArray(v) ? v.includes(row[k]) : row[k] === v)),
        )
        .slice(0, limit)
      return { data: one ? filtered[0] : filtered }
    }
    return q
  },
}
async function run() {
  const common = { bundle: true, write: false, jsx: 'automatic' }
  const server = await build({
    ...common,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    stdin: {
      resolveDir: process.cwd(),
      contents: `
 export {applyHandelse} from '@/extensions/general/bolagsverket/lib/submission-service'
 export {GET} from '@/app/api/bookkeeping/fiscal-periods/[id]/arsredovisning/route'
 `,
    },
    plugins: [
      {
        name: 'stubs',
        setup(b) {
          b.onResolve(
            {
              filter:
                /^(@\/lib\/(events\/bus|auth\/api-keys|core\/documents\/document-service|bokslut\/|year-end\/access|api\/with-route-context|errors\/get-structured-error)|\.\/client)/,
            },
            (a) => ({ path: a.path, namespace: 'stub' }),
          )
          b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
            contents: `module.exports={
 eventBus:{emit:async e=>globalThis.events.push(e.type)},withRouteContext:(_,handler)=>handler,
 requireYearEndAccess:async()=>({allowed:true}),buildArsredovisningData:async()=>({}),runAnnualReportPreflight:()=>({}),
 errorResponse:e=>{throw e}
 }`,
          }))
        },
      },
    ],
  })
  const mod = { exports: {} }
  new Function('module', 'require', server.outputFiles[0].text)(mod, require)
  const { applyHandelse, GET } = mod.exports
  globalThis.events = []
  const js = await build({
    ...common,
    define: { 'process.env.NODE_ENV': '"production"' },
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
 import {createRoot} from 'react-dom/client'
 import {AnnualReceipt} from '@/components/bookkeeping/year-end/AnnualReceipt'
 const root=createRoot(document.body)
 window.refresh=async()=>{const res=await fetch('/api/report');const body=await res.json();root.render(<AnnualReceipt status={body.lifecycle.submission_status} receipt={body.lifecycle.submission_receipt}/>)}
 `,
    },
  })
  await db.connect()
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(7500)
    await page.route('**/*', async (r) => {
      if (r.request().url() === 'http://local.invalid/')
        return r.fulfill({ contentType: 'text/html', body: '<body></body>' })
      if (r.request().url() !== 'http://local.invalid/api/report') return r.abort()
      const response = await GET(
        null,
        { supabase, companyId: 1, user: { id: 1 } },
        { params: Promise.resolve({ id: 1 }) },
      )
      return r.fulfill({ json: await response.json() })
    })
    await page.goto('http://local.invalid/')
    await page.addScriptTag({ content: js.outputFiles[0].text })
    let sequence = 0
    const notify = (status, id = 'case', nr = ++sequence, tid = new Date().toISOString()) =>
      applyHandelse(
        supabase,
        {
          nr,
          id: '5560001111',
          tid,
          data: {
            version: '2.0',
            status: 'arsred_' + status,
            handlingsinfo: id ? [{ handling: 'arsredovisning', idnummer: id }] : [],
          },
        },
        [1],
        undefined,
        'prod',
      )
    async function check(status, version, label) {
      const {
        rows: [row],
      } = await db.query(
        `select s.status,v.status as version,p.status as project,v.registered_at,v.filed_at,p.submission_blocked from arsredovisning_submissions s cross join annual_report_versions v cross join annual_report_projects p where s.id=1`,
      )
      assert.equal(row.status, status)
      assert.equal(row.version, version)
      assert.equal(row.project, version)
      assert.equal(!!row.registered_at, version === 'registered')
      assert.equal(!!row.filed_at, version !== 'signed')
      assert.equal(row.submission_blocked, status === 'avslutad')
      await page.evaluate(() => window.refresh())
      await page.getByRole('status').filter({ hasText: label }).waitFor()
      const receipt = page.getByRole('region', {name:'Inlämningsstatus'})
      const receiptText = await receipt.innerText()
      assert.ok(receiptText.includes('Version 7'))
      assert.ok(receiptText.includes('Handling ' + (status === 'registrerad' ? 'positive' : 'case')))
      if (status === 'registrerad') {
        assert.equal(row.registered_at.toISOString(), '2026-06-01T08:00:00.000Z')
        assert.equal(await receipt.locator('time').getAttribute('datetime'), row.registered_at.toISOString())
        assert.ok(receiptText.includes('2026-06-01 10:00:00'))
      } else {
        assert.equal(await receipt.locator('time').count(), 0)
      }
      console.log('D2 PASS', status, row.version, row.project, label)
    }
    await db.query(
      `INSERT INTO arsredovisning_submissions VALUES (1,1,1,1,'uploaded','${doc}',null,'test',now(),null,'prod','case'),(2,1,1,1,'registrerad','${doc}',null,'test',now(),now(),'test','case')`,
    )
    // A standalone auditor's report must not win an annual-report lookup
    // even if an old archive linked both submissions to the same bytes.
    await db.query(
      `INSERT INTO arsredovisning_submissions
        (id,company_id,fiscal_period_id,user_id,status,archived_document_id,payload_hash,environment,idnummer,handling_typ)
        VALUES (3,1,1,1,'uploaded','${doc}','test','prod','auditor','revisionsberattelse')`,
    )
    assert.equal(await notify('registrerad', 'auditor'), 0)
    await check('uploaded', 'signed', 'Uppladdad för signering')
    await assert.rejects(db.query("UPDATE annual_report_projects SET status='draft'"), /AWAITING_SIGNATURE/)
    assert.equal(await notify('registrerad', null), 0)
    await notify('registrerad', 'other')
    assert.equal(await notify('inkommen'), 1)
    await check('inkommen', 'filed', 'Inkommen till Bolagsverket')
    assert.equal(await notify('forelaggande_skickat'), 1)
    assert.equal(await notify('inkommen'), 0)
    await check('forelagd', 'filed', 'Föreläggande')
    await notify('komplettering_inkommen')
    const prior = sequence
    // Repeated status nr+2 must advance the sequence but must not generate
    // a duplicate notification. An intervening request is now obsolete.
    sequence += 2
    assert.equal(await notify('komplettering_inkommen', 'case', sequence), 0)
    assert.equal(await notify('forelaggande_skickat', 'case', prior + 1), 0)
    assert.equal(await notify('registrerad', 'case', sequence), 0)
    assert.equal(await notify('registrerad', 'case', -1), 0)
    assert.equal((await db.query('SELECT last_handelse_nr FROM arsredovisning_submissions WHERE id=1')).rows[0].last_handelse_nr, String(sequence))
    await check('komplettering', 'filed', 'Komplettering inkommen')
    // A genuinely newer request is still valid. Race a duplicate reply
    // against a later request. Both SELECTs see the same old status.
    assert.equal(await notify('forelaggande_skickat'), 1)
    const race = await Promise.allSettled([notify('forelaggande_skickat'), notify('komplettering_inkommen')])
    assert.equal(race[0].status, 'fulfilled')
    assert.equal(race[1].status, 'rejected')
    assert.match(race[1].reason.message, /concurrently/)
    assert.equal(await notify('komplettering_inkommen', 'case', sequence), 1)
    await check('komplettering', 'filed', 'Komplettering inkommen')
    await notify('avslutad_ej_registrerad')
    await notify('avslutad_ej_registrerad')
    await notify('registrerad')
    await check('avslutad', 'filed', 'Avslutad utan registrering')
    await assert.rejects(
      db.query("UPDATE arsredovisning_submissions SET status='registrerad' WHERE id=1"),
      /DECISION_CONFLICT/,
    )
    assert.equal(globalThis.events.includes('arsredovisning.registered'), false)
    assert.deepEqual((await db.query('SELECT event_type FROM annual_report_audit_events')).rows, [
      { event_type: 'annual_report_filed' },
    ])
    // New independent positive case, with delayed and duplicate notices.
    await db.query(
      "DELETE FROM arsredovisning_submissions; INSERT INTO arsredovisning_submissions VALUES (1,1,1,1,'inkommen','" +
        doc +
        "',null,'test',now(),null,'prod','positive')",
    )
    await db.query("UPDATE arsredovisning_submissions SET created_at='2026-05-30',uploaded_at='2026-05-31' WHERE id=1")
    const original = '2026-06-01T10:00:00+02:00'
    assert.equal(await notify('registrerad', 'case'), 0)
    assert.equal(await notify('registrerad', 'positive', ++sequence, original), 1)
    assert.equal(await notify('registrerad', 'positive', sequence, original), 0)
    assert.equal(await notify('registrerad', 'positive'), 0)
    await notify('avslutad_ej_registrerad', 'positive')
    await check('registrerad', 'registered', 'har registrerat årsredovisningen')
    assert.equal(globalThis.events.filter((v) => v === 'arsredovisning.registered').length, 1)
    assert.equal(
      (await db.query("SELECT * FROM annual_report_audit_events WHERE event_type='annual_report_registered'"))
        .rowCount,
      1,
    )
  } finally {
    await browser.close()
    await db.end()
  }
}
run().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
