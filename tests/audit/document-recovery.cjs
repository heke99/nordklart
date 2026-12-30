// Node 24, from repository root: node tests/audit/document-recovery.cjs
// Exercise the actual handlers with local binary storage. SQLite stands in
// for the atomic RPC and history trigger. No remote I/O or database needed.
const assert = require('node:assert/strict')
const { build } = require('esbuild')
const { DatabaseSync } = require('node:sqlite')
const { PDFDocument } = require('pdf-lib')

async function handlers() {
  const result = await build({
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    packages: 'external',
    stdin: {
      resolveDir: process.cwd(),
      contents: `
 export {POST as version, GET as chain} from '@/app/api/documents/[id]/versions/route'
 export {verifyIntegrity} from '@/lib/core/documents/document-service'
 export {invoiceInboxExtension as inbox} from '@/extensions/general/invoice-inbox'
 export {emptyResult} from '@/extensions/general/invoice-inbox/lib/extract-invoice-fields'`,
    },
    plugins: [
      {
        name: 'stubs',
        setup(b) {
          b.onResolve(
            {
              filter:
                /^(@\/lib\/(auth\/api-keys|events|init|api\/with-route-context|rate-limits\/inbox|processing-history\/append|bookkeeping\/(engine|accruals\/supplier-registration|private-expense|supplier-invoice-entries|errors)|currency\/supplier-rate|errors\/get-structured-error|ocr\/opendataloader-client|extraction\/invoice-field-parser)|\.\/lib\/(resend-inbound|inbox-provisioning))$/,
            },
            (args) => ({ path: args.path, namespace: 'stub' }),
          )
          b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
            contents: `
 module.exports={
 createServiceClientNoCookies:()=>({storage:{getBucket:async()=>({data:{id:'documents'}})}}),
 ensureInitialized:()=>{},withRouteContext:(_,handler)=>handler,
 checkInboxUploadRateLimit:async()=>({ok:true}),
 }`,
          }))
        },
      },
    ],
  })
  const mod = { exports: {} }
  new Function('module', 'require', result.outputFiles[0].text)(mod, require)
  return mod.exports
}

async function versions(api) {
  const pdf = await PDFDocument.create()
  pdf.addPage()
  const file = Buffer.from(await pdf.save())
  const db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE documents(id TEXT PRIMARY KEY, version INTEGER, original_id TEXT,
    storage_path TEXT UNIQUE, sha256_hash TEXT, is_current_version INTEGER);
    CREATE UNIQUE INDEX current_doc ON documents(is_current_version) WHERE is_current_version=1;`)
  const hash = require('node:crypto').createHash('sha256').update(file).digest('hex')
  db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,1)').run('doc', 1, null, 'original.pdf', hash)
  const storage = new Map([['original.pdf', file]])
  const supabase = {
    storage: {
      from() {
        return {
          async upload(key, bytes, options) {
            assert.equal(options.upsert, false)
            if (storage.has(key)) return { error: { message: 'Resource already exists' } }
            storage.set(key, Buffer.from(bytes))
            return {}
          },
          async remove(keys) {
            for (const key of keys) storage.delete(key)
            return {}
          },
          async download(key) {
            return { data: new Blob([storage.get(key)]) }
          },
        }
      },
    },
    async rpc(name, input) {
      assert.equal(name, 'create_document_version')
      db.exec('BEGIN')
      const changed = db
        .prepare('UPDATE documents SET is_current_version=0 WHERE id=? AND is_current_version=1')
        .run(input.p_original_doc_id).changes
      if (!changed) {
        db.exec('ROLLBACK')
        return { error: { message: 'Document doc not found or is not the current version' } }
      }
      db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,1)').run(
        'new',
        2,
        input.p_original_doc_id,
        input.p_storage_path,
        input.p_sha256_hash,
      )
      db.exec('COMMIT')
      return { data: 'new' }
    },
    from(table) {
      assert.equal(table, 'document_attachments')
      let id
      return {
        select() {
          return this
        },
        eq(k, v) {
          if (k === 'id') id = v
          return this
        },
        or() {
          return this
        },
        async single() {
          return { data: db.prepare('SELECT * FROM documents WHERE id=?').get(id) }
        },
        async order() {
          return { data: db.prepare('SELECT * FROM documents ORDER BY version').all() }
        },
      }
    },
  }
  const ctx = { supabase, companyId: 'company', user: { id: 'user' } }
  const params = { params: Promise.resolve({ id: 'doc' }) }
  function replace() {
    const body = new FormData()
    body.set('file', new File([file], 'Samma.pdf', { type: 'application/pdf' }))
    return api.version(new Request('http://local.invalid/', { method: 'POST', body }), ctx, params)
  }
  const originalNow = Date.now
  let responses
  try {
    // Both tabs replace exactly the same document, same file name and time.
    Date.now = () => 1780000000000
    responses = await Promise.all([replace(), replace()])
  } finally {
    Date.now = originalNow
  }
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409])
  assert.match((await responses.find((r) => r.status === 409).json()).error, /Ladda om/)
  assert.equal((await replace()).status, 409)
  const rows = (await (await api.chain(null, ctx, params)).json()).data
  assert.deepEqual(
    rows.map((row) => [row.version, row.is_current_version]),
    [
      [1, 0],
      [2, 1],
    ],
  )
  assert.equal(storage.size, 2)
  for (const row of rows) {
    assert.equal(row.sha256_hash, hash)
    assert.equal((await api.verifyIntegrity(supabase, ctx.companyId, row.id)).valid, true)
    assert.deepEqual(storage.get(row.storage_path), file)
    assert.equal((await PDFDocument.load(storage.get(row.storage_path))).getPageCount(), 1)
  }
  db.close()
  console.log('F96 PASS concurrent version requests, stale retry, 2 readable files, 1 current')
}

async function extraction(api) {
  const db = new DatabaseSync(':memory:')
  // Local transaction model of 20261229170700_inbox_document_consistency.
  // Force a failed history INSERT through a real constraint. SQLite cannot
  // exercise PostgreSQL privileges, so keep that distinction in the evidence.
  db.exec(`
 CREATE TABLE invoice_inbox_items (company_id TEXT, id TEXT, document_id TEXT, correlation_id TEXT,
 created_journal_entry_id TEXT, created_supplier_invoice_id TEXT, status TEXT, error_message TEXT, extracted_data TEXT, matched_supplier_id TEXT, extraction_skipped INTEGER);
 INSERT INTO invoice_inbox_items VALUES('company','item','document','original',NULL,NULL,'error','OCR',NULL,NULL,1);
 CREATE TABLE processing_history (company_id TEXT,correlation_id TEXT,event_type TEXT);
 CREATE TRIGGER history BEFORE UPDATE OF extracted_data ON invoice_inbox_items
 WHEN old.extracted_data IS NOT new.extracted_data OR
 (old.status='error' AND new.status='received' AND new.extracted_data IS NOT NULL) BEGIN
 INSERT INTO processing_history VALUES(new.company_id,old.correlation_id,'DocumentExtractionOverridden');
 END;
 CREATE TRIGGER history_fault BEFORE INSERT ON processing_history BEGIN
 SELECT RAISE(ABORT,'history unavailable');
 END;`)
  const supabase = {
    from(table) {
      assert(['processing_history', 'invoice_inbox_items'].includes(table))
      const where = [],
        args = []
      let patch
      const q = {
        select() {
          return q
        },
        order() {
          return q
        },
        limit() {
          return q
        },
        update(v) {
          patch = v
          return q
        },
        is(k, v) {
          assert.equal(v, null)
          assert(['created_supplier_invoice_id', 'created_journal_entry_id'].includes(k))
          where.push(k + ' IS NULL')
          return q
        },
        eq(k, v) {
          assert(['id', 'company_id', 'status', 'correlation_id'].includes(k))
          where.push(k + '=?')
          args.push(v)
          return q
        },
        single() {
          return read(true)
        },
        maybeSingle() {
          return read(true)
        },
        then(resolve, reject) {
          return read(false).then(resolve, reject)
        },
      }
      async function read(one) {
        const filter = ' WHERE ' + where.join(' AND ')
        if (patch) {
          const keys = Object.keys(patch)
          const values = Object.values(patch).map((v) =>
            typeof v === 'boolean' ? Number(v) : v && typeof v === 'object' ? JSON.stringify(v) : v,
          )
          try {
            db.prepare('UPDATE invoice_inbox_items SET ' + keys.map((k) => k + '=?').join() + filter).run(
              ...values,
              ...args,
            )
          } catch (error) {
            return { error }
          }
        }
        const rows = db.prepare('SELECT * FROM ' + table + filter).all(...args)
        return { data: one ? rows[0] : rows }
      }
      return q
    },
  }
  const ctx = { companyId: 'company', userId: 'user', supabase }
  const route = (path, body, status = '') => {
    const handler = api.inbox.apiRoutes.find((r) => r.path === path)
    return handler.handler(
      new Request('http://local.invalid/?_id=item' + status, {
        method: handler.method,
        body: body ? JSON.stringify(body) : undefined,
      }),
      ctx,
    )
  }
  const errors = async () => (await (await route('/items', null, '&status=error')).json()).data.items
  const history = async () => (await (await route('/items/:id/history')).json()).data.events
  const data = api.emptyResult()
  data.invoice.invoiceNumber = 'TEST-1'
  data.totals = { subtotal: 100, vatAmount: 25, total: 125 }
  assert.equal((await errors()).length, 1)
  const failed = await route('/items/:id/extracted-data', data)
  assert.equal(failed.status, 500)
  assert.match((await failed.json()).error, /history unavailable/)
  assert.equal((await errors())[0].extracted_data, null)
  assert.equal((await history()).length, 0)
  db.exec('DROP TRIGGER history_fault')
  const retry = await route('/items/:id/extracted-data', data)
  assert.equal(retry.status, 200)
  assert.equal((await errors()).length, 0)
  const rows = (await (await route('/items', null, '&status=received')).json()).data.items
  assert.equal(rows.length, 1)
  assert.equal(rows[0].error_message, null)
  assert.equal(rows[0].extraction_skipped, 0)
  assert.equal(JSON.parse(rows[0].extracted_data).totals.total, 125)
  assert.deepEqual(await history(), [
    { company_id: 'company', correlation_id: 'original', event_type: 'DocumentExtractionOverridden' },
  ])
  db.exec("UPDATE invoice_inbox_items SET status='error'")
  for (let i = 0; i < 2; i++) assert.equal((await route('/items/:id/extracted-data', data)).status, 200)
  assert.equal((await history()).length, 2)
  db.exec("UPDATE invoice_inbox_items SET created_journal_entry_id='booked'")
  assert.equal((await route('/items/:id/extracted-data', data)).status, 409)
  db.close()
  console.log('F149 PASS history interruption, error queue reload, retry, original correlation')
}
handlers()
  .then(async (api) => {
    await extraction(api)
    await versions(api)
  })
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
