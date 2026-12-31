import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createStripeCheckoutSession, createStripePrice, stripeCataloguePrice, stripePriceMatchesPlan } from '../stripe'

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

it.each([
  ['JPY', 'one_time', 'exclusive', 79900],
  ['jpy', 'month', 'inclusive', 99875],
  ['KRW', 'month', 'exclusive', 79900],
  ['KWD', 'one_time', 'inclusive', 99875],
] as const)('Å1 rejects %s %s when a hundredths calculation would change the charge', async (currency, interval, taxBehavior, scaled) => {
  const oneTime = interval === 'one_time'
  const offer = { ...plan, currency, interval, taxBehavior, vatRate: 25 }
  // The provider can echo the very same scale error made at publication.
  request.mockImplementation(async () => Response.json({
    ...snapshot, currency: currency.toLowerCase(), unit_amount: scaled, tax_behavior: taxBehavior,
    type: oneTime ? 'one_time' : 'recurring', recurring: oneTime ? null : recurring,
  }))
  expect.soft(stripeCataloguePrice(offer)).toBeNull()
  expect.soft(await stripePriceMatchesPlan(offer)).toBe(false)
  await expect.soft(createStripePrice({
    amountExclVat: offer.amount, vatRate: offer.vatRate, productId: offer.productId,
    currency, billingInterval: interval, taxBehavior, metadata: {},
  })).rejects.toMatchObject({ status: 422 })
  await expect.soft(createStripeCheckoutSession({
    customerId: 'cus_local', priceId: offer.priceId, currency, mode: oneTime ? 'payment' : 'subscription',
    successUrl: 'https://example.invalid/success', cancelUrl: 'https://example.invalid/cancel',
    clientReferenceId: 'local', metadata: {},
  })).rejects.toMatchObject({ status: 422 })
  expect(request).not.toHaveBeenCalled()
})

it.each(['ISK', 'UGX'])('Å1 keeps the hundredths API representation of whole %s amounts only', async currency => {
  const input = { ...plan, currency, vatRate: 25 }
  expect(stripeCataloguePrice(input)?.unitAmount).toBe(79900)
  expect(stripeCataloguePrice({ ...input, amount: 799.01 })).toBeNull()
  expect(stripeCataloguePrice({ ...input, taxBehavior: 'inclusive' })).toBeNull()
  expect(stripeCataloguePrice({ ...input, amount: 800, taxBehavior: 'inclusive' })?.unitAmount).toBe(100000)
})

it.each(['one_time', 'month', 'year'] as const)('Å1 keeps SEK net and gross for %s at the half-öre boundary', interval => {
  const offer = { ...plan, interval, amount: '100.02', vatRate: 25 }
  expect(stripeCataloguePrice(offer)).toEqual({ unitAmount: 10002, vat: { gross: 125.03, rate: 25, inclusive: false } })
  expect(stripeCataloguePrice({ ...offer, taxBehavior: 'inclusive' }))
    .toEqual({ unitAmount: 12503, vat: { gross: 125.03, rate: 25, inclusive: true } })
})
