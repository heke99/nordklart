import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import { describe, expect, it, vi } from 'vitest'
import { GET as openApi } from '@/app/api/v1/openapi.json/route'

// Exercise the actual Next handlers and serializers. Only the authenticated
// context and DB transport are fixtures. The client generates its requests
// and compiles response validators from the public, JSON-serialized spec.
type Handler = (request: Request, ctx: unknown, params: unknown) => Promise<Response>
const handlers = vi.hoisted(() => new Map<string, Handler>())
vi.mock('@/lib/init', () => ({ ensureInitialized: vi.fn() }))
vi.mock('@/lib/api/v1/with-api-v1', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/api/v1/with-api-v1')>()
  return { withApiV1: (operation: string, handler: Handler, options?: { requireIdempotencyKey?: boolean }) => {
    // Register the real wrapper options but never invoke its auth transport.
    actual.withApiV1(operation, handler, options)
    handlers.set(operation, handler)
    return handler
  } }
})

const id = '10000000-0000-4000-8000-000000000001'
const date = '2025-02-04'
const base = { id, created_at: '2025-02-04T00:00:00Z', updated_at: '2025-02-04T00:00:00Z', name: 'Test' }
const invoice = { ...base, invoice_date: date, due_date: date, currency: 'SEK', subtotal: 100, vat_amount: 25, total: 125, remaining_amount: 125 }
const rows: Record<string, Record<string, unknown>> = {
  event_log: { ...base, sequence: 1, event_type: 'invoice.paid', data: {} },
  audit_log: { ...base, action: 'updated' },
  document_attachments: { ...base, file_name: 'sample.pdf' },
  tax_submissions: { ...base, submission_type: 'vat', status: 'draft', requires_signature: true },
  year_end_projects: { ...base, status: 'draft' },
  bank_connections: { ...base, provider: 'enable_banking', status: 'active' },
  webhooks: { ...base, event_type: 'invoice.paid', webhook_url: 'https://example.test', active: true, api_version_pinned: '2026-05-12' },
  invoice_financing_applications: { ...base, invoice_id: id, provider_slug: 'demo', status: 'submitted', recourse: true, requested_amount: 125, currency: 'SEK' },
  companies: { ...base, entity_type: 'aktiebolag' },
  company_settings: { accounting_method: 'accrual', f_skatt: true },
  articles: { ...base, type: 'vara', unit: 'st', price_excl_vat: 100, vat_rate: 0.25, active: true },
  chart_of_accounts: { account_number: '1930', account_name: 'Bank', account_class: 1, account_group: '19', account_type: 'asset', normal_balance: 'debit', is_system_account: true, is_active: true, sort_order: 1 },
  employees: { ...base, first_name: 'Eva', last_name: 'Test', personnummer: '190001010008', employment_type: 'employee',
    employment_start: date, employment_degree: 100, salary_type: 'monthly', is_sidoinkomst: false, f_skatt_status: 'a_skatt',
    vacation_rule: 'sammalon', vacation_days_per_year: 25, semestertillagg_rate: 0.0043, is_active: true, vaxa_stod_eligible: false },
  salary_runs: { ...base, period_year: 2025, period_month: 2, payment_date: date, status: 'draft', voucher_series: 'L',
    total_gross: 0, total_tax: 0, total_net: 0, total_avgifter: 0, total_vacation_accrual: 0, total_employer_cost: 0 },
  invoices: { ...invoice, document_type: 'invoice', customer_id: id, status: 'draft', customer: base },
  suppliers: { ...base, supplier_type: 'swedish_business', country: 'SE', default_currency: 'SEK', default_payment_terms: 30 },
  supplier_invoices: { ...invoice, supplier_id: id, supplier: base, status: 'registered', received_date: date, arrival_number: 1,
    supplier_invoice_number: 'X', vat_treatment: 'standard_25', reverse_charge: false, paid_amount: 0, is_credit_note: false },
  journal_entries: { ...base, fiscal_period_id: id, voucher_series: 'A', voucher_number: 1, entry_date: date,
    description: 'Post', source_type: 'manual', status: 'posted', lines: [] },
  transactions: { ...base, date, amount: 100, currency: 'SEK', transaction_voucher_links: [] },
  fiscal_periods: { ...base, period_start: '2025-01-01', period_end: '2025-12-31', is_closed: false },
  cash_accounts: { ...base, currency: 'SEK', is_primary: true },
}

const supabase = {
  rpc: (name: string) => name === 'get_unlinked_gl_lines'
    ? { range: async () => ({ data: [], error: null }) }
    : ({ data: name === 'account_period_sums'
    ? [{ account_number: '1930', debit: 100, credit: 0 }, { account_number: '3010', debit: 0, credit: 100 }]
    : [], error: null }),
  from(table: string) {
    let single = false
    let row = rows[table]
    const query = new Proxy({}, {
      get(_, key) {
        if (key === 'then') {
          const list = row ? [row] : []
          if (table === 'articles' && row) list.push({ ...row, id: '10000000-0000-4000-8000-000000000002' })
          const res = Promise.resolve({ data: single ? row ?? null : list, error: null })
          return res.then.bind(res)
        }
        return (value: string) => {
          if (key === 'single' || key === 'maybeSingle') single = true
          if (key === 'select' && row && value && !value.includes('*')) {
            const names = value.replace(/\([^()]*\)/g, '').split(',').map(col => col.trim().split(':')[0])
            row = Object.fromEntries(names.map(name => [name, row[name] ?? null]))
          }
          return query
        }
      },
    })
    return query
  },
}

interface Operation {
  operationId: string
  parameters: Array<{ name: string; in: string }>
  responses: Record<string, { content: Record<string, { schema: object }> }>
}

const cases = readFileSync('docs/audits/system/underlag/fort-kontrakt.tsv', 'utf8')
  .trim().split('\n').map(line => line.split('\t')).filter(row => row[7].startsWith('FAIL'))
  .map(row => [row[0].replace(/\[(\w+)\]/g, '{$1}'), row[3]] as const)

async function generateClient() {
  const spec = await (await openApi(new Request('https://example.test/api/v1/openapi.json'))).json()
  const ajv = new Ajv({ allErrors: true })
  const client = new Map<string, () => Promise<void>>()
  for (const [path, shape] of cases) {
    const operation: Operation = spec.paths[path].get
    const validate = ajv.compile(operation.responses['200'].content['application/json'].schema)
    const handler = handlers.get(operation.operationId)!
    client.set(path, async () => {
      const params = Object.fromEntries(operation.parameters.filter(p => p.in === 'path').map(p => [p.name, id]))
      const url = new URL(path.replace(/\{(\w+)\}/g, (_, key) => params[key]), 'https://example.test')
      if (path.endsWith('/compliance/check')) url.search = 'type=voucher_gaps&fiscal_period_id=' + id
      if (path.endsWith('/reports/trial-balance')) url.search = 'period_id=' + id
      if (path.endsWith('/articles')) url.search = 'limit=1'
      const ctx = { supabase, requestId: 'req_1', userId: id, companyId: id, log: { warn: vi.fn(), error: vi.fn() } }
      const res = await handler(new Request(url), ctx, { params: Promise.resolve(params) })
      const json = await res.json()
      expect(res.status, JSON.stringify(json)).toBe(200)
      expect(res.headers.get('content-type')).toContain('application/json')
      expect(validate(json), ajv.errorsText(validate.errors)).toBe(true)
      expect(Array.isArray(json.data)).toBe(shape === 'lista')
      if (shape === 'lista') expect(json.data.length).toBeGreaterThan(0)
      if (path.endsWith('/articles')) expect(json.meta.next_cursor).toBeTruthy()
      expect(validate(json.data)).toBe(false)
      expect(validate({ meta: json.meta })).toBe(false)
      expect(validate({ ...json, data: shape === 'lista' ? {} : [] })).toBe(false)
      if (path.endsWith('/reports/trial-balance')) {
        expect(json.data.rows).toHaveLength(2)
        delete json.data.rows[0].closing_credit
        expect(validate(json)).toBe(false)
      }
    })
  }
  return { client, spec }
}

describe('F45 generated OpenAPI response client', () => {
  const generated = generateClient()
  it('F45 describes every required idempotency key and supported preview parameter', async () => {
    const { spec } = await generated
    let keys = 0
    for (const methods of Object.values(spec.paths) as Record<string, Operation & { 'x-dry-run-supported': boolean }>[]) {
      for (const operation of Object.values(methods)) {
        const headers = operation.parameters.filter(p => p.name === 'Idempotency-Key')
        if (headers.length) {
          expect(headers).toEqual([expect.objectContaining({ in: 'header', required: true })])
          keys++
        }
        const dry = operation.parameters.filter(p => p.name === 'dry_run' && p.in === 'query')
        expect(dry, operation.operationId).toHaveLength(operation['x-dry-run-supported'] ? 1 : 0)
      }
    }
    expect(keys).toBe(44)
  })

  it('F45 publishes all three multipart inputs with the actual required binary part', async () => {
    const { spec } = await generated
    for (const [path, field] of [['imports/bank', 'settlement_account'], ['imports/sie', 'options'], ['documents', 'upload_source']]) {
      const op = spec.paths['/api/v1/companies/{companyId}/' + path].post
      expect(op.requestBody.required).toBe(true)
      const body = op.requestBody.content['multipart/form-data'].schema
      expect(body.required).toEqual(['file'])
      expect(body.properties.file).toMatchObject({ type: 'string', format: 'binary' })
      expect(body.properties[field]).toBeDefined()
    }
  })

  it('F45 closes twelve previously untyped reports and rejects incomplete or malformed payloads', async () => {
    const { spec } = await generated
    const sources = readFileSync('docs/audits/system/underlag/fort-kontrakt.tsv', 'utf8')
      .trim().split('\n').map(line => line.split('\t')).filter(row => row[7] === 'OPEN')
    expect(sources).toHaveLength(12)
    const ajv = new Ajv()
    for (const [route] of sources) {
      const operation = spec.paths[route.replace('[companyId]', '{companyId}')].get
      expect(operation.parameters.some((p: { in: string }) => p.in === 'query'), route).toBe(true)
      const validate = ajv.compile(operation.responses['200'].content['application/json'].schema)
      for (const data of [{}, [], null, 3]) {
        expect(validate({ data, meta: { request_id: 'req', api_version: '1' } }), route).toBe(false)
      }
    }
  })

  it('distinguishes created resources, previews and empty archive responses', async () => {
    const { spec } = await generated
    const prefix = '/api/v1/companies/{companyId}/'
    const ajv = new Ajv()
    const preview = { data: { dry_run: true, preview: {} }, meta: { request_id: 'test', api_version: '1' } }
    for (const resource of [
      'articles', 'bankgiro-applications', 'customers', 'documents', 'employees', 'invoice-financing/applications',
      'invoices', 'invoices/{id}/credit', 'journal-entries', 'salary-runs', 'supplier-invoices', 'suppliers',
      'tax-submissions', 'voucher-gap-explanations', 'webhooks', 'year-end/projects',
    ]) {
      const responses = spec.paths[prefix + resource].post.responses
      const schema = responses[201].content['application/json'].schema
      expect(ajv.validate(schema, preview), resource).toBe(false)
      if (['bankgiro-applications', 'tax-submissions', 'year-end/projects', 'documents', 'invoice-financing/applications'].includes(resource)) {
        expect(responses[200], resource).toBeUndefined()
      } else {
        expect(ajv.validate(responses[200].content['application/json'].schema, preview), resource).toBe(true)
      }
    }
    for (const resource of ['articles', 'customers', 'employees', 'salary-runs', 'suppliers', 'webhooks']) {
      const responses = spec.paths[prefix + resource + '/{id}'].delete.responses
      expect(responses[204], resource).toEqual({ description: 'No Content' })
      if (['articles', 'webhooks'].includes(resource)) expect(responses[200]).toBeUndefined()
      else expect(ajv.validate(responses[200].content['application/json'].schema, preview), resource).toBe(true)
    }
  })

  it('covers the 31 audited routes and declares SIE binary and error responses', async () => {
    const { client, spec } = await generated
    expect(client.size).toBe(31)
    const prefix = '/api/v1/companies/{companyId}/'
    for (const path of ['imports/bank', 'imports/sie', 'fiscal-periods/{id}/year-end', 'fiscal-periods/{id}/currency-revaluation']) {
      const op = spec.paths[prefix + path].post
      expect(op.responses[202].content['application/json'].schema).toBeTruthy()
      expect(op.responses[200]).toBeUndefined()
    }
    const close = spec.paths[prefix + 'fiscal-periods/{id}/year-end'].post
    expect(close.requestBody.content['application/json'].schema.required).toContain('preview_id')
    expect(close.parameters).toContainEqual(expect.objectContaining({ name: 'Idempotency-Key', in: 'header', required: true }))
    expect(spec.paths['/api/v1/companies/{companyId}/reports/sie-export'].get.responses[200].content['application/octet-stream']).toBeTruthy()
    expect(spec.components.responses.Error.content['application/json'].schema.required).toContain('error')
  })
  it.each(cases)('GET %s → %s', async path => {
    const { client } = await generated
    await client.get(path)!()
  })
})
