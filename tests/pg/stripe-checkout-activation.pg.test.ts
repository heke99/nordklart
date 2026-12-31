import { createHmac, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { PoolClient } from 'pg'
import { afterEach, expect, it, vi } from 'vitest'
import { POST as checkout } from '@/app/api/billing/checkout/route'
import { POST as webhook } from '@/app/api/stripe/webhook/route'
import { insertAuthUser, insertFiscalPeriod, seedCompany } from './fixtures'
import { getPool } from './setup'
import replay from './stripe-checkout-replay.json'

let actor: { user: { id: string; email: string }; supabase: SupabaseClient }
let service: SupabaseClient
vi.mock('@/lib/auth/require-auth', () => ({ requireAuth: async () => actor }))
vi.mock('@/lib/auth/rate-limit-durable', () => ({ checkDurableRateLimit: async () => ({ ok: true }) }))
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => service }))

// The Supabase client builds the requests. Translate only this flow's
// PostgREST calls to SQL so the temporary published prices and both HTTP
// handlers can share a rollback-only transaction. Use real roles and RLS.
function localClient(db: PoolClient, userId?: string) {
  const role = userId ? 'authenticated' : 'service_role'
  const identifier = (name: string) => {
    if (!/^[a-z_][a-z_0-9]*$/.test(name)) throw new Error('Unexpected SQL identifier: ' + name)
    return name
  }
  let queue = Promise.resolve()
  return createClient('http://127.0.0.1:1', 'synthetic', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input))
      const [table, rpc] = url.pathname.slice('/rest/v1/'.length).split('/').map(identifier)
      const params = url.searchParams
      const method = init?.method
      const inputRow = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      const args: unknown[] = []
      const bind = (value: unknown) => '$' + args.push(value)
      const run = async () => {
        await db.query('savepoint api_call')
        try {
          await db.query('set local role ' + role)
          await db.query(`select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.role',$2,true),
            set_config('request.jwt.claim.sub',$3,true)`, [JSON.stringify({ role, sub: userId }), role, userId ?? ''])
          if (table === 'rpc') {
            const read = method === 'GET'
            const fields = read ? Object.fromEntries(params) : inputRow
            const named = Object.entries(fields).map(([k, v]) => identifier(k) + ' => ' + bind(v))
            const fn = 'public.' + rpc + '(' + named.join() + ')'
            const { rows } = await db.query(read ? 'select * from ' + fn : 'select ' + fn + ' as result', args)
            return Response.json(read ? rows : rows[0].result)
          }
          const where: string[] = []
          let select = params.get('select') || 'id'
          let order = '', limit = ''
          for (const [k, op] of params) {
            if (k === 'select' || k === 'on_conflict') continue
            if (k === 'order' && op === 'created_at.desc') order = ' order by created_at desc'
            else if (k === 'order' && op === 'revocation_reason.desc.nullslast') order = ' order by revocation_reason desc nulls last'
            else if (k === 'limit' && op === '1') limit = ' limit 1'
            else if (k === 'arsredovisning_narratives.company_id' && table === 'fiscal_periods' && op.startsWith('eq.')) {
              expect(select).toBe('id,period_start,period_end,previous_period_id,arsredovisning_narratives(report_framework)')
              select = `id,period_start::text,period_end::text,previous_period_id,
                (select jsonb_agg(jsonb_build_object('report_framework',n.report_framework)) from arsredovisning_narratives n
                  where n.company_id=${bind(op.slice(3))} and n.fiscal_period_id=fiscal_periods.id) as arsredovisning_narratives`
            } else if (k === 'or' && op === '(status.in.(pending_payment,paid,active,fulfilled),revocation_reason.eq.stripe_repurchase_review)') {
              where.push("(status in ('pending_payment','paid','active','fulfilled') or revocation_reason='stripe_repurchase_review')")
            } else if (k === 'or' && op.startsWith('(status.eq.failed,and(status.eq.received,updated_at.lt.')) {
              where.push("(status='failed' or (status='received' and updated_at<" + bind(op.split('lt.')[1].slice(0, -2)) + '))')
            } else if (op.startsWith('eq.')) where.push(identifier(k) + '=' + bind(op.slice(3)))
            else if (op === 'is.null') where.push(identifier(k) + ' is null')
            else if (op.startsWith('in.(')) where.push(identifier(k) + ' in (' + op.slice(4, -1).split(',').map(bind).join() + ')')
            else throw new Error('Unexpected filter: ' + k + '=' + op)
          }
          if (table !== 'fiscal_periods') select = select.split(',').map(identifier).join()
          const predicate = where.length ? ' where ' + where.join(' and ') : ''
          const keys = Object.keys(inputRow).map(identifier)
          let sql: string
          if (method === 'GET') sql = 'select ' + select + ' from ' + table + predicate + order + limit
          else if (method === 'POST') {
            sql = `insert into ${table} (${keys}) values (${Object.values(inputRow).map(bind)})`
            if (params.get('on_conflict') === 'company_id') {
              sql += ' on conflict (company_id) do update set ' + keys.map(k => k + '=excluded.' + k).join()
            }
          } else if (method === 'PATCH' && predicate) {
            sql = 'update ' + table + ' set ' + keys.map(k => k + '=' + bind(inputRow[k])).join() + predicate + ' returning ' + select
          } else throw new Error('Unexpected operation: ' + method)
          // Return JSON numbers like PostgREST, not pg's NUMERIC strings.
          const { rows } = method === 'GET'
            ? await db.query('select row_to_json(t) as row from (' + sql + ') t', args).then(r => ({ rows: r.rows.map(v => v.row) }))
            : await db.query(sql, args)
          const single = new Headers(init?.headers).get('accept')?.includes('vnd.pgrst.object')
          if (single && rows.length !== 1) throw new Error('Expected exactly one ' + table)
          return Response.json(single ? rows[0] : rows)
        } catch (error) {
          await db.query('rollback to api_call')
          throw error
        } finally {
          await db.query('reset role')
          await db.query('release savepoint api_call')
        }
      }
      const result = queue.then(run)
      queue = result.then(() => undefined, () => undefined)
      return result
    } },
  })
}

const offers = readFileSync('docs/audits/system/underlag/stripe-test-133.tsv', 'utf8')
  .trim().split('\n').slice(1).map(row => row.split('\t'))

async function publish(db: PoolClient, admin: string, code: string, days: number) {
  const [, kind, lookup, currency, minor, interval] = offers.find(row => row[0] === code && Number(row[6]) === days)!
  const price = 'price_' + lookup
  const product = 'prod_' + lookup
  const { rows: [plan] } = await db.query('select id, product_id from platform_price_plans where code=$1', [code])
  await db.query("insert into platform_roles(user_id,role) values ($1,'platform_admin')", [admin])
  await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
    [admin, JSON.stringify({ sub: admin, role: 'authenticated' })])
  await db.query('set local role authenticated')
  await db.query("select platform_set_product_tax_settings($1,'txcd_10103001','exclusive')", [plan.product_id])
  const { rows: [{ id }] } = await db.query('select platform_create_price_plan_version($1,$2,25,$3,$4,$5) as id',
    [plan.id, Number(minor) / 100, currency, interval, days])
  await db.query('select platform_bind_stripe_price($1,$2,$3)', [id, product, price])
  await db.query('select platform_publish_price_plan_version($1,now())', [id])
  await db.query('reset role')
  return { id, kind, product, price, amount: Number(minor), currency, interval }
}

function signedEvent(type: string, object: object, created: number, version: string) {
  const body = JSON.stringify({ id: 'evt_' + randomUUID(), livemode: false, object: 'event',
    api_version: version, type, created, data: { object } })
  return async () => {
    const now = Math.floor(Date.now() / 1000)
    const signature = createHmac('sha256', 'whsec_local_test').update(now + '.' + body).digest('hex')
    return webhook(new Request('http://localhost/api/stripe/webhook', {
      method: 'POST', body, headers: { 'stripe-signature': 't=' + now + ',v1=' + signature },
    }))
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it.each([
  ['year_end_one_time', 0], ['company_start', 14],
  ['company_plus', 14], ['company_pro', 14],
  ['agency_start', 14], ['agency_plus', 14], ['agency_pro', 14],
] as const)('Å1 starts %s in the checkout API and applies the Dahlia delivery to that exact reservation', async (code, days) => {
  const { userId, companyId, fiscalPeriodId: otherPeriod } = await seedCompany()
  const fiscalPeriodId = await insertFiscalPeriod({ userId, companyId, name: '2024', periodStart: '2024-01-01', periodEnd: '2024-12-31' })
  const admin = await insertAuthUser()
  const db = await getPool().connect()
  try {
    await db.query('begin')
    if (code.startsWith('agency_')) {
      await db.query("insert into agencies(name,company_id,created_by,status) values ('Byrån', $1,$2,'active')", [companyId, userId])
    }
    await db.query(`insert into user_preferences(user_id,active_company_id) values ($1,$2)
      on conflict (user_id) do update set active_company_id=excluded.active_company_id`, [userId, companyId])
    const offer = await publish(db, admin, code, days)
    const single = offer.kind === 'one_time'
    const customer = 'cus_' + randomUUID()
    const session = 'cs_' + randomUUID()
    const subscriptionId = 'sub_' + randomUUID()
    const mode = single ? 'payment' : 'subscription'
    const link = 'https://stripe.test/' + session
    const stripeForms: URLSearchParams[] = []
    const reads = new Map<string, object>()
    actor = { user: { id: userId, email: 'owner@test.invalid' }, supabase: localClient(db, userId) }
    service = localClient(db)
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_local')
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_local_test')
    vi.stubEnv('STRIPE_TAX_ENABLED', 'true')
    vi.stubEnv('STRIPE_TAX_MODE', 'automatic')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://localhost')
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const path = new URL(input).pathname
      if (init?.method === 'GET' && path === '/v1/prices/' + offer.price) {
        return Response.json({
          id: offer.price, active: true, livemode: false, type: single ? 'one_time' : 'recurring',
          product: { id: offer.product, active: true, tax_code: 'txcd_10103001' },
          currency: 'sek', unit_amount: offer.amount, tax_behavior: 'exclusive', billing_scheme: 'per_unit',
          recurring: single ? null : { interval: offer.interval, interval_count: 1, usage_type: 'licensed' },
        })
      }
      if (init?.method === 'POST' && path === '/v1/customers') {
        return Response.json({ id: customer, email: actor.user.email, name: null })
      }
      if (init?.method === 'POST' && path === '/v1/checkout/sessions') {
        stripeForms.push(new URLSearchParams(String(init.body)))
        return Response.json({ id: session, customer, url: link, status: 'open', payment_status: 'unpaid',
          currency: 'sek', adaptive_pricing: { enabled: false } })
      }
      if (init?.method === 'GET' && reads.has(path)) return Response.json(reads.get(path))
      throw new Error('Unexpected provider request: ' + path)
    })
    const start = () => checkout(new Request('http://localhost/api/billing/checkout', {
      method: 'POST', body: JSON.stringify({ planVersionId: offer.id, ...(single && { fiscalPeriodId, externalCompletion: true }) }),
    }))
    const result = await start()
    const answer = await result.json()
    expect(result.status, JSON.stringify(answer)).toBe(200)
    expect(answer).toEqual({ url: link })
    expect(stripeForms).toHaveLength(1)
    const [form] = stripeForms
    const id = form.get('client_reference_id')
    expect(form.get('mode')).toBe(mode)
    expect(form.get('customer')).toBe(customer)
    expect(form.get('currency')).toBe('sek')
    expect(form.get('automatic_tax[enabled]')).toBe('true')
    expect(form.get('adaptive_pricing[enabled]')).toBe('false')
    expect(form.get('line_items[0][price]')).toBe(offer.price)
    expect(form.get('line_items[0][quantity]')).toBe('1')
    expect(form.get('subscription_data[trial_period_days]')).toBe(single ? null : String(days))
    const metadata = Object.fromEntries([...form].filter(([key]) => key.startsWith('metadata['))
      .map(([key, value]) => [key.slice(9, -1), value]))
    expect(metadata).toEqual({
      nordklart_checkout_id: id, nordklart_company_id: companyId, nordklart_plan_version_id: offer.id,
      nordklart_checkout_kind: offer.kind, ...(single && { nordklart_fiscal_period_id: fiscalPeriodId }),
    })
    if (!single) for (const [k, v] of Object.entries(metadata)) expect(form.get('subscription_data[metadata][' + k + ']')).toBe(v)
    const checkoutRows = async () => (await db.query(`select id, status, plan_version_id, fiscal_period_id, stripe_checkout_session_id,
        stripe_customer_id,metadata,gross_paid_minor::int,amount_tax::int from billing_checkout_sessions where company_id=$1`,
    [companyId])).rows
    const reserved = {
      id, plan_version_id: offer.id, stripe_checkout_session_id: session, stripe_customer_id: customer,
      fiscal_period_id: single ? fiscalPeriodId : null,
      metadata: { checkout_quote: { price_excl_vat: offer.amount / 100, stripe_price_id: offer.price,
        vat_rate: 25, tax_behavior: 'exclusive', trial_days: days },
      ...(single && { year_end_review: { period_id: fiscalPeriodId, completion: 'external' } }) },
    }
    expect(await checkoutRows()).toMatchObject([{ ...reserved, status: 'open' }])
    const access = async (period = fiscalPeriodId) => single
      ? (await service.rpc('resolve_year_end_period_capability_for_user', {
        p_user_id: userId, p_company_id: companyId, p_fiscal_period_id: period, p_require_write: true,
      }, { get: true }).throwOnError()).data[0].allowed
      : (await actor.supabase.rpc('company_feature_access', { p_company_id: companyId, p_feature_code: 'bookkeeping.core' },
        { get: true }).throwOnError()).data[0].allowed
    expect(await access()).toBe(false)
    reads.set('/v1/checkout/sessions/' + session, {
      id: session, mode, customer, client_reference_id: id, metadata, currency: 'sek', status: 'open',
      payment_status: 'unpaid', url: link, automatic_tax: { enabled: true, status: 'requires_location_inputs' },
      tax_id_collection: { enabled: true }, billing_address_collection: 'required', adaptive_pricing: { enabled: false },
      line_items: { has_more: false, data: [{ quantity: 1, price: { id: offer.price } }] },
    })
    const resumed = await start()
    expect(await resumed.json()).toEqual({ url: link })
    expect(stripeForms).toHaveLength(1)
    const sandbox = replay.find(e => e.payment === 'second' && e.type === 'checkout.session.completed')!
    const now = Math.floor(Date.now() / 1000) - 60
    const { kind: _kind, ...recorded } = sandbox.fields
    const intent = 'pi_' + randomUUID()
    // Only the one-time checkout replays a redacted provider event.
    // Model Start and the other trials from their sandbox invoice previews.
    const completed = signedEvent(sandbox.type, {
      ...recorded, id: session, customer, client_reference_id: id, mode, metadata,
      ...(single ? { payment_intent: intent } : { amount_subtotal: 0, amount_total: 0, payment_intent: null,
        subscription: subscriptionId, invoice: 'in_' + randomUUID() }),
    }, single ? sandbox.created : now + 1, sandbox.api_version)
    const subscription = {
      object: 'subscription', id: subscriptionId, status: 'trialing', customer, metadata, currency: 'sek',
      trial_start: now, trial_end: now + days * 86400, cancel_at_period_end: false,
      items: { data: [{ quantity: 1, current_period_start: now, current_period_end: now + days * 86400,
        price: { id: offer.price, unit_amount: offer.amount, currency: 'sek' } }] },
    }
    reads.set('/v1/subscriptions/' + subscriptionId, subscription)
    const created = signedEvent('customer.subscription.created', subscription, now, sandbox.api_version)
    if (!single) expect((await created()).status).toBe(500)
    expect((await completed()).status).toBe(200)
    if (!single) expect((await created()).status).toBe(200)
    expect(await (await completed()).json()).toEqual({ received: true, duplicate: true })
    expect(await checkoutRows()).toMatchObject([{ ...reserved, status: 'completed', amount_tax: 0, gross_paid_minor: single ? offer.amount : 0 }])
    expect(await access()).toBe(true)
    expect((await start()).status).toBe(409)
    expect(stripeForms).toHaveLength(1)
    if (single) {
      expect(await access(otherPeriod)).toBe(false)
      expect((await db.query(`select fiscal_period_id, stripe_payment_intent_id from one_time_purchases where company_id=$1`,
        [companyId])).rows).toEqual([{ fiscal_period_id: fiscalPeriodId, stripe_payment_intent_id: intent }])
    } else {
      expect((await db.query(`select status, plan_version_id, external_subscription_id,
        extract(epoch from (current_period_end-current_period_start))::int duration from company_subscriptions where company_id=$1`,
      [companyId])).rows).toEqual([{ status: 'trialing', plan_version_id: offer.id,
        external_subscription_id: subscriptionId, duration: days * 86400 }])
    }
  } finally {
    await db.query('rollback')
    db.release()
  }
})
