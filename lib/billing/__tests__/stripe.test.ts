import { createHmac } from 'crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { amountToMinorUnits, createStripeCheckoutSession, getStripeTaxSettings, isStripeCheckoutConfigured, verifyStripeWebhookSignature } from '@/lib/billing/stripe'

const previousSecret = process.env.STRIPE_WEBHOOK_SECRET
const previousTaxEnabled = process.env.STRIPE_TAX_ENABLED
const previousTaxMode = process.env.STRIPE_TAX_MODE

afterEach(() => {
  if (previousSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET
  else process.env.STRIPE_WEBHOOK_SECRET = previousSecret
  if (previousTaxEnabled === undefined) delete process.env.STRIPE_TAX_ENABLED
  else process.env.STRIPE_TAX_ENABLED = previousTaxEnabled
  if (previousTaxMode === undefined) delete process.env.STRIPE_TAX_MODE
  else process.env.STRIPE_TAX_MODE = previousTaxMode
})

describe('Stripe signing and tax helpers', () => {
  it('does not open checkout without a signing secret and automatic tax', () => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'rk_test_fixture')
    vi.stubEnv('STRIPE_TAX_ENABLED', 'true')
    vi.stubEnv('STRIPE_TAX_MODE', undefined)
    try {
      for (const secret of [undefined, '   ', 'whsec_', 'placeholder']) {
        vi.stubEnv('STRIPE_WEBHOOK_SECRET', secret)
        expect(isStripeCheckoutConfigured()).toBe(false)
      }
      vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_local')
      expect(isStripeCheckoutConfigured()).toBe(true)
      vi.stubEnv('STRIPE_TAX_ENABLED', 'false')
      expect(isStripeCheckoutConfigured()).toBe(false)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('accepts a valid signed raw webhook payload', () => {
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret'
    const timestamp = String(Math.floor(Date.now() / 1000))
    const rawBody = '{"id":"evt_test","type":"checkout.session.completed"}'
    const signature = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET)
      .update(`${timestamp}.${rawBody}`, 'utf8')
      .digest('hex')

    expect(verifyStripeWebhookSignature(rawBody, `t=${timestamp},v1=${signature}`)).toBe(true)
  })

  it('rejects a changed payload and expired signature', () => {
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret'
    const timestamp = String(Math.floor(Date.now() / 1000) - 301)
    const rawBody = '{"id":"evt_test"}'
    const signature = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET)
      .update(`${timestamp}.${rawBody}`, 'utf8')
      .digest('hex')

    expect(verifyStripeWebhookSignature('{"id":"evt_changed"}', `t=${timestamp},v1=${signature}`)).toBe(false)
  })

  it('converts Swedish price values to Stripe minor units deterministically', () => {
    expect(amountToMinorUnits(299)).toBe(29900)
    expect(amountToMinorUnits('2495.50')).toBe(249550)
  })

  it('fails closed until Stripe Tax is explicitly enabled', () => {
    delete process.env.STRIPE_TAX_ENABLED
    delete process.env.STRIPE_TAX_MODE
    expect(() => getStripeTaxSettings()).toThrow(/Moms är inte redo/i)

    process.env.STRIPE_TAX_ENABLED = 'true'
    process.env.STRIPE_TAX_MODE = 'automatic'
    expect(getStripeTaxSettings()).toEqual({
      automaticTax: { enabled: true },
      taxIdCollection: { enabled: true },
      customerUpdate: { address: 'auto', name: 'auto' },
    })
  })
})

describe('Stripe Checkout form', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each([
    [3600, 3600], [1801, 1801], [1800, 1800], [86400, 86400], [86401, 86400], [864000, 86400], [null, null],
  ] as const)('Å1 caps Checkout lifetime in seconds for a remaining base period of %s', async (left, expected) => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture')
    vi.stubEnv('STRIPE_TAX_ENABLED', 'true')
    vi.stubEnv('STRIPE_TAX_MODE', 'automatic')
    const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ id: 'cs_test' }))
    vi.stubGlobal('fetch', request)
    const now = 1800000000
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(now * 1000)
      await createStripeCheckoutSession({
        customerId: 'cus_test', priceId: 'price_test', mode: 'subscription', currency: 'SEK',
        successUrl: 'https://example.invalid/success', cancelUrl: 'https://example.invalid/cancel',
        clientReferenceId: 'reference', metadata: { nordklart_checkout_kind: 'addon' },
        addonPeriodEnd: left == null ? undefined : (now + left) * 1000,
      })
      const form = new URLSearchParams(String(request.mock.calls[0][1].body))
      expect(form.get('expires_at')).toBe(expected == null ? null : String(now + expected))
      expect(form.get('currency')).toBe('sek')
      expect(form.get('adaptive_pricing[enabled]')).toBe('false')
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([1, 120000, 1799999])('Å1 refuses to extend a %s ms base window to Stripe minimum', async left => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture')
    vi.stubEnv('STRIPE_TAX_ENABLED', 'true')
    vi.stubEnv('STRIPE_TAX_MODE', 'automatic')
    const request = vi.fn(async () => Response.json({ id: 'cs_test' }))
    vi.stubGlobal('fetch', request)
    await expect(createStripeCheckoutSession({
      customerId: 'cus_test', priceId: 'price_test', mode: 'subscription', currency: 'SEK',
      successUrl: 'https://example.invalid/success', cancelUrl: 'https://example.invalid/cancel',
      clientReferenceId: 'reference', metadata: { nordklart_checkout_kind: 'addon' },
      addonPeriodEnd: Date.now() + left,
    })).rejects.toMatchObject({ status: 409 })
    expect(request).not.toHaveBeenCalled()
  })

  it.each(['subscription', 'payment'] as const)('sets automatic tax only at session level for %s', async mode => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture')
    vi.stubEnv('STRIPE_TAX_ENABLED', 'true')
    vi.stubEnv('STRIPE_TAX_MODE', 'automatic')
    const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ id: 'cs_test' }))
    vi.stubGlobal('fetch', request)
    await createStripeCheckoutSession({
      customerId: 'cus_test', priceId: 'price_test', mode, currency: 'EUR',
      successUrl: 'https://example.invalid/success', cancelUrl: 'https://example.invalid/cancel',
      clientReferenceId: 'reference', metadata: { plan: 'test' }, trialPeriodDays: 14,
    })
    const form = new URLSearchParams(String(request.mock.calls[0][1].body))
    expect(form.get('currency')).toBe('eur')
    expect(form.get('adaptive_pricing[enabled]')).toBe('false')
    expect(form.get('automatic_tax[enabled]')).toBe('true')
    expect(form.has('subscription_data[automatic_tax][enabled]')).toBe(false)
    expect(form.get('subscription_data[trial_period_days]')).toBe(mode === 'subscription' ? '14' : null)
    expect(form.get('subscription_data[metadata][plan]')).toBe(mode === 'subscription' ? 'test' : null)
  })

  it.each([{ currency: 'eur' }, { currency: 'sek', adaptive_pricing: { enabled: true } }])(
    'Å1 withholds a new link that can show a different currency %#', async mismatch => {
      vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture')
      vi.stubEnv('STRIPE_TAX_ENABLED', 'true')
      vi.stubEnv('STRIPE_TAX_MODE', 'automatic')
      const request = vi.fn(async () => Response.json({
        id: 'cs_test', url: 'https://stripe.test/session', status: 'open', payment_status: 'unpaid', ...mismatch,
      }))
      vi.stubGlobal('fetch', request)
      await expect(createStripeCheckoutSession({
        customerId: 'cus_test', priceId: 'price_test', mode: 'payment', currency: 'SEK',
        successUrl: 'https://example.invalid/success', cancelUrl: 'https://example.invalid/cancel',
        clientReferenceId: 'reference', metadata: { nordklart_checkout_kind: 'one_time' },
      })).rejects.toMatchObject({ status: 502, code: 'checkout_currency_mismatch' })
      expect(request).toHaveBeenCalledOnce()
    })
})
