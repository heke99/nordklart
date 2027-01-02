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
            else if (k === 'platform_plan_versions.platform_price_plans.code' && op.startsWith('in.(') &&
                ['company_subscription_items', 'billing_checkout_sessions'].includes(table)) {
              const join = ',platform_plan_versions!inner(platform_price_plans!inner(code))'
              expect(select.endsWith(join)).toBe(true)
              select = select.slice(0, -join.length)
              where.push(`plan_version_id in (select v.id from platform_plan_versions v
                join platform_price_plans p on p.id=v.plan_id where p.code in (${op.slice(4, -1).split(',').map(bind)}))`)
            } else if (k === 'arsredovisning_narratives.company_id' && table === 'fiscal_periods' && op.startsWith('eq.')) {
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
const vatExamples = readFileSync('docs/audits/system/underlag/moms-159.tsv', 'utf8')
  .trim().split('\n').slice(1).map(row => row.split('\t'))

async function publish(db: PoolClient, admin: string, code: string, days: number) {
  const [, kind, lookup, currency, minor, interval] = offers.find(row => row[0] === code && Number(row[6]) === days)!
  const price = 'price_' + lookup
  const product = 'prod_' + lookup
  const { rows: [plan] } = await db.query('select id, product_id from platform_price_plans where code=$1', [code])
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
  await exerciseCheckout(code, days)
})

it('Å1 applies synthetic domestic VAT to just the purchased year-end period', async () => {
  await exerciseCheckout('year_end_one_time', 0, undefined, true)
})

const addons = [
  ['company_start', 'addon_extra_company_user', 'company.users', 1, 2],
  ['company_plus', 'addon_extra_external_advisor', 'external.advisors', 2, 3],
  ['company_pro', 'addon_extra_payroll_5_employees', 'payroll.employees', 25, 30],
  ['agency_start', 'addon_extra_agency_staff', 'agency.staff', 2, 3],
  ['agency_plus', 'addon_extra_agency_10_clients', 'agency.clients', 25, 35],
  ['company_start', 'addon_ai_automation', 'ai.assistant', false, true],
  ['company_plus', 'addon_api_webhooks', 'api.webhooks', false, true],
  ['company_start', 'addon_bankgiro_operations', 'bankgiro.application', false, true],
] as const

it.each(addons)('Å1 buys %s then %s through the checkout API and applies the add-on only once', async (
  code, extra, feature, before, after,
) => {
  await exerciseCheckout(code, 14, { extra, feature, before, after })
})

// Keep the sandbox's zero-tax cases above. These two delivery orders use
// synthetic domestic 25% VAT and the independently tabulated amounts in öre.
for (const invoiceOrder of ['before', 'after'] as const) {
  it.each(addons)(`Å1 %s and %s with 25% VAT and invoice.paid ${invoiceOrder} checkout.session.completed`,
    async (code, extra, feature, before, after) => {
      await exerciseCheckout(code, 14, { extra, feature, before, after, invoiceOrder })
    })
}

it('Å1 keeps the add-on checkout open when the same paid SEK invoice belongs to another subscription', async () => {
  await exerciseCheckout('company_plus', 14, {
    extra: 'addon_api_webhooks', feature: 'api.webhooks', before: false, after: true,
    invoiceOrder: 'before-wrong-subscription',
  })
})

type Addon = {
  extra: string
  feature: string
  before: number | boolean
  after: number | boolean
  invoiceOrder?: 'before' | 'after' | 'before-wrong-subscription'
}

async function exerciseCheckout(code: string, days: number, addon?: Addon, domesticOneTime = false) {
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
    await db.query("insert into platform_roles(user_id,role) values ($1,'platform_admin')", [admin])
    const customer = 'cus_' + randomUUID()
    await buy(code, days)
    if (addon) {
      const currentBase = async () => (await db.query(`select id, status, plan_version_id, external_subscription_id,
        current_period_end from company_subscriptions where company_id=$1`, [companyId])).rows
      const base = await currentBase()
      const entitlement = async () => {
        const { data: [limit] } = await service.rpc('company_commercial_limit', {
          p_company_id: companyId, p_feature_code: addon.feature,
        }, { get: true }).throwOnError()
        return typeof addon.before === 'number' ? Number(limit.limit_value) : limit.allowed
      }
      expect(await entitlement()).toBe(addon.before)
      const purchase = await buy(addon.extra, 0, base[0].id)
      if (!purchase) {
        expect(addon.invoiceOrder).toBe('before-wrong-subscription')
        expect(await entitlement()).toBe(false)
        expect(await currentBase()).toEqual(base)
        const { data: [access] } = await actor.supabase.rpc('company_feature_access', {
          p_company_id: companyId, p_feature_code: addon.feature,
        }, { get: true }).throwOnError()
        expect(access.allowed).toBe(false)
        return
      }
      expect(addon.invoiceOrder).not.toBe('before-wrong-subscription')
      const { cancel, start } = purchase
      expect(await entitlement()).toBe(addon.after)
      expect(await currentBase()).toEqual(base)
      if (addon.feature === 'bankgiro.application') {
        const { data: [operations] } = await actor.supabase.rpc('company_feature_access', {
          p_company_id: companyId, p_feature_code: 'bankgiro.operations',
        }, { get: true }).throwOnError()
        expect(operations).toMatchObject({ allowed: false, reason: 'provisioning_pending' })
      }
      if (typeof addon.after === 'boolean') {
        await cancel()
        expect(await entitlement()).toBe(addon.before)
        expect(await currentBase()).toEqual(base)
      }
      // Capacity packs can be bought again immediately. A feature offer
      // is only available again after its previous contract terminates.
      expect((await start()).status).toBe(200)
      expect(await entitlement()).toBe(typeof addon.after === 'boolean' ? addon.before : addon.after)
    }

    async function buy(plan: string, days: number, parent?: string) {
      const offer = await publish(db, admin, plan, days)
      const single = offer.kind === 'one_time'
      expect(offer.kind).toBe(parent ? 'addon' : single ? 'one_time' : 'subscription')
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
        if (!parent && init?.method === 'POST' && path === '/v1/customers') {
          return Response.json({ id: customer, email: actor.user.email, name: null })
        }
        if (init?.method === 'POST' && path === '/v1/checkout/sessions') {
          const form = new URLSearchParams(String(init.body))
          stripeForms.push(form)
          const nextSession = stripeForms.length === 1 ? session : 'cs_' + randomUUID()
          return Response.json({ id: nextSession, customer, url: 'https://stripe.test/' + nextSession, status: 'open', payment_status: 'unpaid',
            currency: 'sek', adaptive_pricing: { enabled: false },
            ...(parent && { expires_at: Number(form.get('expires_at')) }) })
        }
        if (init?.method === 'GET' && reads.has(path)) return Response.json(reads.get(path))
        throw new Error('Unexpected provider request: ' + path)
      })
      const start = (displayedCompany = companyId) => checkout(new Request('http://localhost/api/billing/checkout', {
        method: 'POST', body: JSON.stringify({ companyId: displayedCompany, planVersionId: offer.id, ...(single && { fiscalPeriodId, externalCompletion: true }) }),
      }))
      // A valid price cannot compensate for a missing delivery configuration.
      vi.stubEnv('STRIPE_WEBHOOK_SECRET', '  ')
      expect((await start()).status).toBe(503)
      expect(stripeForms).toHaveLength(0)
      expect((await db.query('select id from billing_checkout_sessions where company_id=$1 and plan_version_id=$2',
        [companyId, offer.id])).rows).toHaveLength(0)
      vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_local_test')
      // A stale tab must not acquire a reservation for the new company.
      const stale = await start(randomUUID())
      expect(stale.status).toBe(409)
      expect((await stale.json()).error).toMatch(/aktivt företag/i)
      expect(stripeForms).toHaveLength(0)
      expect((await db.query('select id from billing_checkout_sessions where company_id=$1 and plan_version_id=$2',
        [companyId, offer.id])).rows).toHaveLength(0)
      if (parent) {
        // An older checkout need not contain metadata.plan_code. It still
        // belongs to the same service through its retired plan version.
        const { rows: [previous] } = await db.query(`insert into billing_checkout_sessions
          (company_id, plan_version_id, checkout_kind, parent_subscription_id, status, amount_excl_vat)
          select $1, id, 'addon', $2, 'open', price_excl_vat from platform_plan_versions
          where plan_id=(select id from platform_price_plans where code=$3) and id<>$4
          order by version_number desc limit 1 returning id`, [companyId, parent,
          plan === 'addon_bankgiro_operations' ? 'bankgiro_addon_monthly' : plan, offer.id])
        expect((await start()).status).toBe(409)
        expect(stripeForms).toHaveLength(0)
        await db.query("update billing_checkout_sessions set status='expired' where id=$1", [previous.id])
      }
      const result = await start()
      const answer = await result.json()
      expect(result.status, JSON.stringify(answer)).toBe(200)
      expect(answer).toEqual({ url: link })
      expect(stripeForms).toHaveLength(1)
      const [form] = stripeForms
      const id = form.get('client_reference_id')
      for (const key of ['success_url', 'cancel_url']) {
        expect(new URL(form.get(key)!).searchParams.get('checkout_id')).toBe(id)
      }
      expect(form.get('mode')).toBe(mode)
      expect(form.get('customer')).toBe(customer)
      expect(form.get('currency')).toBe('sek')
      expect(form.get('automatic_tax[enabled]')).toBe('true')
      expect(form.get('adaptive_pricing[enabled]')).toBe('false')
      expect(form.get('line_items[0][price]')).toBe(offer.price)
      expect(form.get('line_items[0][quantity]')).toBe('1')
      expect(form.get('subscription_data[trial_period_days]')).toBe(days ? String(days) : null)
      const metadata = Object.fromEntries([...form].filter(([key]) => key.startsWith('metadata['))
        .map(([key, value]) => [key.slice(9, -1), value]))
      expect(metadata).toEqual({
        nordklart_checkout_id: id, nordklart_company_id: companyId, nordklart_plan_version_id: offer.id,
        ...(parent && { nordklart_parent_subscription_id: parent }),
        nordklart_checkout_kind: offer.kind, ...(single && { nordklart_fiscal_period_id: fiscalPeriodId }),
      })
      if (!single) for (const [k, v] of Object.entries(metadata)) expect(form.get('subscription_data[metadata][' + k + ']')).toBe(v)
      const checkoutRows = async () => (await db.query(`select id, status, plan_version_id, fiscal_period_id, parent_subscription_id, stripe_checkout_session_id,
          stripe_customer_id,stripe_invoice_id,stripe_subscription_id,metadata,gross_paid_minor::int,
          (amount_excl_vat*100)::int as net_minor,(amount_tax*100)::int as tax_minor,(amount_incl_vat*100)::int as total_minor
          from billing_checkout_sessions where company_id=$1 and plan_version_id=$2`,
      [companyId, offer.id])).rows
      const reserved = {
        id, plan_version_id: offer.id, stripe_checkout_session_id: session, stripe_customer_id: customer,
        fiscal_period_id: single ? fiscalPeriodId : null, parent_subscription_id: parent ?? null,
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
      expect(await access()).toBe(Boolean(parent))
      reads.set('/v1/checkout/sessions/' + session, {
        id: session, mode, customer, client_reference_id: id, metadata, currency: 'sek', status: 'open',
        ...(parent && { expires_at: Number(form.get('expires_at')) }),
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
      // Model the subscriptions and add-ons from their sandbox invoice previews.
      const amount = single || parent ? offer.amount : 0
      const order = parent ? addon?.invoiceOrder : undefined
      const taxMinor = order || domesticOneTime ? amount / 4 : 0
      const gross = amount + taxMinor
      if (order || domesticOneTime) {
        const expected = vatExamples.find(([code]) => code === plan)
        expect(expected?.slice(2, 5).map(Number)).toEqual([amount, taxMinor, gross])
      }
      const end = now + (parent ? 31 : days) * 86400
      const firstInvoice = 'in_' + randomUUID()
      const completed = signedEvent(sandbox.type, {
        ...recorded, id: session, customer, client_reference_id: id, mode, metadata,
        ...(single ? {
          payment_intent: intent,
          ...(domesticOneTime && { amount_subtotal: amount, amount_total: gross,
            total_details: { ...recorded.total_details, amount_tax: taxMinor } }),
        } : { amount_subtotal: amount, amount_total: gross, payment_intent: null,
          total_details: { ...recorded.total_details, amount_tax: taxMinor }, subscription: subscriptionId, invoice: firstInvoice }),
      }, single ? sandbox.created : now + 1, sandbox.api_version)
      function invoiceObject(invoiceId: string, start: number, finish: number, issued: number, reason: 'subscription_create' | 'subscription_cycle') {
        const net = offer.amount
        const tax = net / 4
        const total = net + tax
        return {
          object: 'invoice', id: invoiceId, customer, currency: 'sek', status: 'paid', billing_reason: reason,
          parent: { type: 'subscription_details', subscription_details: { subscription: subscriptionId, metadata } },
          created: start, status_transitions: { finalized_at: issued, paid_at: issued + 1 },
          invoice_pdf: 'https://invoice.stripe.com/i/' + invoiceId + '/pdf',
          lines: { data: [{ amount: net, period: { start, end: finish } }], has_more: false },
          automatic_tax: { enabled: true, status: 'complete' }, subtotal: net, total_excluding_tax: net,
          total_taxes: [{ amount: tax, tax_behavior: 'exclusive', taxability_reason: 'standard_rated' }],
          total, amount_due: total, amount_paid: total, amount_remaining: 0,
        }
      }
      async function checkInvoice(invoice: ReturnType<typeof invoiceObject>, expectedSubscription = subscriptionId) {
        const net = offer.amount
        const tax = net / 4
        const total = net + tax
        const { data: invoices } = await actor.supabase.from('stripe_invoice_records')
          .select('stripe_invoice_id,stripe_customer_id,stripe_subscription_id,status,currency,amount_excl_vat,tax_amount,amount_incl_vat,invoice_date,invoice_pdf_url')
          .eq('company_id', companyId).throwOnError()
        expect(invoices).toEqual([{
          stripe_invoice_id: invoice.id, stripe_customer_id: customer, stripe_subscription_id: expectedSubscription, status: 'paid',
          currency: 'SEK', amount_excl_vat: net / 100, tax_amount: tax / 100, amount_incl_vat: total / 100,
          invoice_date: expect.any(String), invoice_pdf_url: invoice.invoice_pdf,
        }])
        expect(Date.parse(invoices[0].invoice_date)).toBe(invoice.status_transitions.finalized_at * 1000)
        expect((await db.query(`select (amount_excl_vat * 100)::int as net, currency, metadata
          from billing_events where company_id=$1 and event_type='stripe.invoice.paid'`, [companyId])).rows)
          .toMatchObject([{ net, currency: 'SEK', metadata: { stripe_invoice_id: invoice.id,
            stripe_subscription_id: expectedSubscription, tax_amount: tax / 100, amount_incl_vat: total / 100 } }])
      }
      const subscription = {
        object: 'subscription', id: subscriptionId, status: parent ? 'active' : 'trialing', customer, metadata, currency: 'sek',
        trial_start: parent ? null : now, trial_end: parent ? null : end, cancel_at_period_end: false,
        items: { data: [{ quantity: 1, current_period_start: now, current_period_end: end,
          price: { id: offer.price, unit_amount: offer.amount, currency: 'sek' } }] },
      }
      reads.set('/v1/subscriptions/' + subscriptionId, subscription)
      const created = signedEvent('customer.subscription.created', subscription, now, sandbox.api_version)
      if (!single) expect((await created()).status).toBe(500)
      const addonInvoice = order ? invoiceObject(firstInvoice, now, end, now, 'subscription_create') : null
      const invoiceSubscription = order === 'before-wrong-subscription' ? 'sub_other_' + randomUUID() : subscriptionId
      if (addonInvoice) addonInvoice.parent.subscription_details.subscription = invoiceSubscription
      const paidAddon = addonInvoice ? signedEvent('invoice.paid', addonInvoice, now + 1, sandbox.api_version) : null
      if (paidAddon && addonInvoice && order !== 'after') {
        expect((await paidAddon()).status).toBe(200)
        await checkInvoice(addonInvoice, invoiceSubscription)
        // An invoice can be linked via the base customer's profile. It
        // must not complete the reservation or grant the add-on itself.
        expect(await checkoutRows()).toMatchObject([{ ...reserved, status: 'open' }])
        expect((await db.query(`select id from company_subscription_items
          where company_id=$1 and item_type='addon'`, [companyId])).rows).toEqual([])
        if (order === 'before-wrong-subscription') {
          // Only the subscription differs. Keep the invoice as evidence and
          // leave the unconfirmed purchase retryable without granting access.
          expect((await completed()).status).toBe(500)
          expect(await checkoutRows()).toMatchObject([{
            ...reserved, status: 'open', stripe_invoice_id: null, stripe_subscription_id: null,
          }])
          await checkInvoice(addonInvoice, invoiceSubscription)
          expect((await db.query(`select id from company_subscription_items
            where company_id=$1 and item_type='addon'`, [companyId])).rows).toEqual([])
          expect((await db.query(`select id from billing_events
            where company_id=$1 and source_id=$2 and event_type='stripe.checkout.completed'`, [companyId, id])).rows).toEqual([])
          expect((await db.query(`select status from stripe_webhook_events
            where company_id=$1 and event_type='checkout.session.completed'
              and payload #>> '{data,object,id}'=$2`, [companyId, session])).rows).toEqual([{ status: 'failed' }])
          return null
        }
      }
      expect((await completed()).status).toBe(200)
      if (!single) expect((await created()).status).toBe(200)
      expect(await (await completed()).json()).toEqual({ received: true, duplicate: true })
      if (paidAddon && addonInvoice) {
        if (order === 'after') {
          expect((await db.query('select id from stripe_invoice_records where company_id=$1', [companyId])).rows).toEqual([])
          expect((await paidAddon()).status).toBe(200)
        }
        expect(await (await paidAddon()).json()).toEqual({ received: true, duplicate: true })
        await checkInvoice(addonInvoice)
        expect((await db.query(`select (amount_excl_vat * 100)::int as net, currency, metadata
          from billing_events where company_id=$1 and source_id=$2 and event_type='stripe.checkout.completed'`, [companyId, id])).rows)
          .toMatchObject([{ net: amount, currency: 'SEK', metadata: { stripe_invoice_id: firstInvoice,
            stripe_checkout_session_id: session, tax_amount: taxMinor / 100, amount_incl_vat: gross / 100 } }])
      }
      expect(await checkoutRows()).toMatchObject([{
        ...reserved, status: 'completed', tax_minor: taxMinor, net_minor: amount,
        total_minor: gross, gross_paid_minor: gross,
        ...(!single && { stripe_subscription_id: subscriptionId, stripe_invoice_id: firstInvoice }),
      }])
      expect(await access()).toBe(true)
      if (!parent || typeof addon?.after === 'boolean') expect((await start()).status).toBe(409)
      expect(stripeForms).toHaveLength(1)
      if (single) {
        expect(await access(otherPeriod)).toBe(false)
        expect((await db.query(`select fiscal_period_id, stripe_payment_intent_id, gross_paid_minor::int from one_time_purchases where company_id=$1`,
          [companyId])).rows).toEqual([{ fiscal_period_id: fiscalPeriodId, stripe_payment_intent_id: intent, gross_paid_minor: gross }])
      } else if (parent) {
        expect((await db.query(`select status, plan_version_id, subscription_id, external_subscription_item_id,
          quantity::int from company_subscription_items where company_id=$1 and item_type='addon'`, [companyId])).rows)
          .toEqual([{ status: 'active', plan_version_id: offer.id, subscription_id: parent,
            external_subscription_item_id: subscriptionId, quantity: 1 }])
      } else {
        expect((await db.query(`select status, plan_version_id, external_subscription_id,
          extract(epoch from (current_period_end-current_period_start))::int duration from company_subscriptions where company_id=$1`,
        [companyId])).rows).toEqual([{ status: 'trialing', plan_version_id: offer.id,
          external_subscription_id: subscriptionId, duration: days * 86400 }])
        if (!addon) {
          // The sandbox preview covers the free trial only. Model the first
          // monthly renewal with synthetic 25% VAT, not a Stripe Tax decision.
          expect(offer.interval).toBe('month')
          const renewal = new Date(end * 1000)
          const anchorDay = renewal.getUTCDate()
          renewal.setUTCMonth(renewal.getUTCMonth() + 2, 0)
          renewal.setUTCDate(Math.min(anchorDay, renewal.getUTCDate()))
          const nextEnd = renewal.getTime() / 1000
          const invoiceId = 'in_' + randomUUID()
          const active = {
            ...subscription, status: 'active', latest_invoice: invoiceId,
            items: { data: [{ ...subscription.items.data[0], current_period_start: end, current_period_end: nextEnd }] },
          }
          reads.set('/v1/subscriptions/' + subscriptionId, active)
          const updated = signedEvent('customer.subscription.updated', active, end, sandbox.api_version)
          expect((await updated()).status).toBe(200)
          const net = offer.amount
          const issued = end + 3600
          const invoice = invoiceObject(invoiceId, end, nextEnd, issued, 'subscription_cycle')
          // Neither incomplete delivery may establish a currency or tax
          // allocation that would conflict with later confirmed evidence.
          for (const fields of [
            { currency: null },
            { automatic_tax: { enabled: true, status: 'failed' }, total_taxes: [{ amount: 0 }],
              total: net, amount_paid: net, amount_due: net },
          ]) {
            const incomplete = signedEvent('invoice.paid', { ...invoice, ...fields }, issued + 1, sandbox.api_version)
            expect((await incomplete()).status).toBe(500)
          }
          expect((await db.query(`select status, processing_error from stripe_webhook_events
            where company_id=$1 and event_type='invoice.paid' order by processing_error`, [companyId])).rows)
            .toEqual([
              { status: 'failed', processing_error: 'STRIPE_INVOICE_CURRENCY_UNRESOLVED' },
              { status: 'failed', processing_error: 'STRIPE_INVOICE_TAX_UNRESOLVED' },
            ])
          expect((await db.query('select id from stripe_invoice_records where company_id=$1', [companyId])).rows).toEqual([])
          expect((await db.query(`select id from billing_events
            where company_id=$1 and event_type='stripe.invoice.paid'`, [companyId])).rows).toEqual([])
          const paid = signedEvent('invoice.paid', invoice, issued + 2, sandbox.api_version)
          expect((await paid()).status).toBe(200)
          expect(await (await paid()).json()).toEqual({ received: true, duplicate: true })
          expect((await db.query(`select status, plan_version_id, external_subscription_id,
            extract(epoch from current_period_start)::int as period_start, extract(epoch from current_period_end)::int as period_end
            from company_subscriptions where company_id=$1`, [companyId])).rows).toEqual([{
            status: 'active', plan_version_id: offer.id, external_subscription_id: subscriptionId, period_start: end, period_end: nextEnd,
          }])
          await checkInvoice(invoice)
          expect(await checkoutRows()).toMatchObject([{ ...reserved, status: 'completed', tax_minor: 0, gross_paid_minor: 0 }])
          expect(await access()).toBe(true)
          expect(stripeForms).toHaveLength(1)
        }
      }
      return { start, cancel: async () => {
        const cancel = signedEvent('customer.subscription.deleted', { ...subscription, status: 'canceled' }, now + 3, sandbox.api_version)
        expect((await cancel()).status).toBe(200)
      } }
    }
  } finally {
    await db.query('rollback')
    db.release()
  }
}
