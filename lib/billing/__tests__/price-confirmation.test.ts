import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createStripePrice, stripePriceMatchesPlan } from '../stripe'

vi.mock('server-only', () => ({}))

const plan = {
  priceId: 'price_local', productId: 'prod_local', versionId: 'v1',
  amount: '799.00', currency: 'SEK', interval: 'month', taxCode: 'txcd_10103001', taxBehavior: 'exclusive',
}
const product = { id: plan.productId, active: true, tax_code: plan.taxCode }
const recurring = { interval: 'month', interval_count: 1, usage_type: 'licensed' }
const snapshot = {
  id: plan.priceId, active: true, livemode: false, product, recurring,
  type: 'recurring', billing_scheme: 'per_unit', unit_amount: 79900,
  currency: 'sek', tax_behavior: 'exclusive', metadata: { nordklart_plan_version_id: plan.versionId },
}
const request = vi.fn()
beforeEach(() => {
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_local')
  vi.stubEnv('STRIPE_TAX_ENABLED', 'true')
  vi.stubEnv('STRIPE_TAX_MODE', 'automatic')
  vi.stubGlobal('fetch', request.mockReset())
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const catalogue = readFileSync('docs/audits/system/underlag/stripe-test-75.tsv', 'utf8')
  .trim().split('\n').slice(1).map(row => row.split('\t'))

it.each(catalogue)('Å1 verifies terms for %s v%s against the recorded sandbox catalogue',
  async (code, version, lookup, ore, interval, _trial, behavior, tax, mode) => {
    const priceId = 'price_' + lookup
    request.mockResolvedValueOnce(Response.json({
      ...snapshot, id: priceId, unit_amount: Number(ore), metadata: {},
      type: mode === 'payment' ? 'one_time' : 'recurring',
      recurring: mode === 'payment' ? null : recurring,
    }))
    expect(await stripePriceMatchesPlan({
      ...plan, versionId: code + version, priceId, amount: Number(ore) / 100, interval,
      taxBehavior: behavior, taxCode: tax,
    })).toBe(true)
    expect(request).toHaveBeenCalledExactlyOnceWith(
      'https://api.stripe.com/v1/prices/' + priceId + '?expand[]=product',
      expect.objectContaining({ method: 'GET', cache: 'no-store', signal: expect.any(AbortSignal) }),
    )
  })

it.each([
  { id: 'price_other' }, { active: false }, { livemode: true },
  { product: { ...product, active: false } }, { product: { ...product, id: 'other' } },
  { product: { ...product, tax_code: null } }, { product: 'prod_local' },
  { tax_behavior: 'inclusive' }, { currency: 'eur' }, { unit_amount: 79901 },
  { metadata: { nordklart_plan_version_id: 'v2' } }, { unit_amount: null },
  { type: 'one_time', recurring: null }, { recurring: { ...recurring, interval: 'year' } },
  { recurring: { ...recurring, interval_count: 3 } }, { recurring: { ...recurring, usage_type: 'metered' } },
  { billing_scheme: 'tiered' }, { transform_quantity: { divide_by: 10 } }, { custom_unit_amount: {} },
])('Å1 rejects divergent Stripe terms %#', async change => {
  request.mockResolvedValueOnce(Response.json({ ...snapshot, ...change }))
  expect(await stripePriceMatchesPlan(plan)).toBe(false)
})

it('rejects missing local product or unconfigured tax without contacting Stripe', async () => {
  expect(await stripePriceMatchesPlan({ ...plan, productId: null })).toBe(false)
  vi.stubEnv('STRIPE_TAX_ENABLED', 'false')
  await expect(stripePriceMatchesPlan(plan)).rejects.toMatchObject({ status: 503 })
  expect(request).not.toHaveBeenCalled()
})

it('keeps transport failures separate from price mismatches', async () => {
  request.mockResolvedValueOnce(Response.json({ error: { message: 'Unavailable' } }, { status: 503 }))
  await expect(stripePriceMatchesPlan(plan)).rejects.toMatchObject({ status: 503 })
})

it.each([
  ['799.00', '25.00', 99875],
  ['100.02', '25', 12503],
  ['100', '0', 10000],
])('Å1 creates and checks an inclusive price for %s net and %s percent', async (amount, vatRate, expected) => {
  const price = { ...snapshot, tax_behavior: 'inclusive', unit_amount: expected }
  request.mockResolvedValueOnce(Response.json(price))
  await createStripePrice({
    amountExclVat: amount, vatRate, productId: plan.productId, currency: 'SEK',
    billingInterval: 'month', taxBehavior: 'inclusive', metadata: {},
  })
  expect(new URLSearchParams(request.mock.calls[0][1].body).get('unit_amount')).toBe(String(expected))
  request.mockResolvedValueOnce(Response.json(price))
  expect(await stripePriceMatchesPlan({ ...plan, amount, vatRate, taxBehavior: 'inclusive' })).toBe(true)
})

it('Å1 rejects an inclusive net-only price and unknown VAT rates', async () => {
  const inclusive = { ...plan, taxBehavior: 'inclusive' }
  expect(await stripePriceMatchesPlan(inclusive)).toBe(false)
  expect(request).not.toHaveBeenCalled()
  request.mockResolvedValueOnce(Response.json({ ...snapshot, tax_behavior: 'inclusive' }))
  expect(await stripePriceMatchesPlan({ ...inclusive, vatRate: 25 })).toBe(false)
})
