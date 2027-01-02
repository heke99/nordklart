import { ResultStep } from '@/components/bookkeeping/year-end/ResultStep'
import { makeFiscalPeriod, makeJournalEntry } from '@/tests/helpers'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PurchaseHistory } from '@/components/billing/PurchaseHistory'
import { selectYearEndPeriod } from '@/lib/year-end/period-selection'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { backendPid, getPool, openServiceRoleTx, waitUntilBlocked, withServiceRole } from './setup'
import { seedCompany,insertAuthUser,insertCompany,insertCompanyMember,insertFiscalPeriod } from './fixtures'

/**
 * Stripe one-time purchase lifecycle, end to end and out of order.
 *
 * Stripe delivers at-least-once, retries on any non-2xx, and makes no ordering
 * guarantee. Every one of those is a way to corrupt an entitlement: a retried
 * `checkout.session.completed` can grant twice, a late-arriving stale event can
 * resurrect access after a refund revoked it, and a dispute followed by its own
 * retry can flip access back and forth.
 *
 * These tests drive the same RPCs the webhook route calls in production
 * (stripe_finalize_checkout_v2 + stripe_apply_one_time_purchase_event) rather
 * than the route itself, so the invariants are pinned where they are enforced.
 */

async function activePlanVersion(planCode: string) {
  const { rows } = await getPool().query<{ version_id: string; product_id: string }>(
    `SELECT pv.id AS version_id, pr.id AS product_id
     FROM platform_plan_versions pv
     JOIN platform_price_plans pp ON pp.id = pv.plan_id
     JOIN platform_products pr ON pr.id = pp.product_id
     WHERE pp.code = $1 AND pv.status = 'active'
     ORDER BY pv.version_number DESC LIMIT 1`,
    [planCode],
  )
  expect(rows).toHaveLength(1)
  return { versionId: rows[0].version_id, productId: rows[0].product_id }
}

interface Checkout {
  companyId: string
  fiscalPeriodId: string
  sessionId: string
  versionId: string
}

async function openCheckout(seeded?: Awaited<ReturnType<typeof seedCompany>>): Promise<Checkout> {
  seeded ??= await seedCompany()
  const { versionId } = await activePlanVersion('year_end_one_time')
  const sessionId = `cs_test_${randomUUID()}`
  await getPool().query(
    `INSERT INTO public.billing_checkout_sessions
       (company_id, plan_version_id, checkout_kind, fiscal_period_id,
        stripe_checkout_session_id, status, amount_excl_vat)
     VALUES ($1, $2, 'one_time', $3, $4, 'open', 990)`,
    [seeded.companyId, versionId, seeded.fiscalPeriodId, sessionId],
  )
  return {
    companyId: seeded.companyId,
    fiscalPeriodId: seeded.fiscalPeriodId,
    sessionId,
    versionId,
  }
}

async function finalizeCheckout(params: {
  sessionId: string
  eventId?: string
  paymentStatus?: string
  grossMinor?: number
}) {
  return withServiceRole((client) => client.query(
    `SELECT public.stripe_finalize_checkout_v2($1, $2, $3, null, $4, $5, 24750, 123750, 'sek', null)`,
    [
      params.eventId ?? `evt_${randomUUID()}`,
      params.sessionId,
      `cus_test_${randomUUID()}`,
      params.paymentStatus ?? 'paid',
      params.grossMinor ?? 99000,
    ],
  ))
}

interface LifecycleResult {
  applied: boolean
  reason?: string
  duplicate?: boolean
  purchase_id?: string
  status?: string
  payment_status?: string
  gross_paid_minor?: number
  refunded_minor?: number
  access_revoked_at?: string | null
  revocation_reason?: string | null
  stale_event?: boolean
}

interface LifecycleEvent {
  eventId?: string
  type: string
  createdAt?: string
  checkoutSessionId?: string | null
  paymentIntentId?: string | null
  chargeId?: string | null
  refundId?: string | null
  paymentStatus?: string | null
  grossMinor?: number | null
  refundedMinor?: number | null
  disputeStatus?: string | null
}

const LIFECYCLE_SQL = `SELECT public.stripe_apply_one_time_purchase_event(
  $1, $2, $3::timestamptz, $4, $5, $6, $7, $8, $9::bigint, $10::bigint, 'sek', $11
) AS result`

function lifecycleParams(event: LifecycleEvent) {
  return [
    event.eventId ?? `evt_${randomUUID()}`,
    event.type,
    event.createdAt ?? '2026-05-01T10:00:00Z',
    event.checkoutSessionId ?? null,
    event.paymentIntentId ?? null,
    event.chargeId ?? null,
    event.refundId ?? null,
    event.paymentStatus ?? null,
    event.grossMinor ?? null,
    event.refundedMinor ?? null,
    event.disputeStatus ?? null,
  ]
}

async function applyEvent(event: LifecycleEvent): Promise<LifecycleResult> {
  return withServiceRole(async (client) => {
    const { rows } = await client.query<{ result: LifecycleResult }>(
      LIFECYCLE_SQL, lifecycleParams(event),
    )
    return rows[0].result
  })
}

async function purchaseFor(companyId: string, fiscalPeriodId: string) {
  const { rows } = await getPool().query<{
    id: string; status: string; payment_status: string | null
    gross_paid_minor: string; refunded_minor: string
    access_revoked_at: string | null; revocation_reason: string | null
    fiscal_period_id: string | null; product_id: string; purchase_type: string
    last_stripe_event_id: string | null
  }>(
    `SELECT id, status, payment_status, gross_paid_minor::text, refunded_minor::text,
            access_revoked_at::text, revocation_reason, fiscal_period_id, product_id,
            purchase_type, last_stripe_event_id
     FROM public.one_time_purchases
     WHERE company_id = $1 AND fiscal_period_id = $2 AND purchase_type = 'year_end'`,
    [companyId, fiscalPeriodId],
  )
  return rows
}

async function billingEventCount(companyId: string): Promise<number> {
  const { rows } = await getPool().query<{ count: string }>(
    `SELECT count(*)::text AS count FROM public.billing_events WHERE company_id = $1`,
    [companyId],
  )
  return Number(rows[0].count)
}

describe('Stripe checkout completion', () => {
  it.each(['aktiebolag', 'enskild_firma'] as const)('KÖP-7 hands the confirmed %s purchase to the selected year', async entityType => {
    const userId = await insertAuthUser()
    const companyId = await insertCompany({createdBy:userId, entityType, name:'Testföretag'})
    await insertCompanyMember({userId, companyId, role:'owner'})
    const fiscalPeriodId = await insertFiscalPeriod({userId,companyId,periodEnd:'2026-11-30'})
    const checkout = await openCheckout({userId,companyId,fiscalPeriodId})
    await finalizeCheckout({ sessionId:checkout.sessionId })
    const { rows } = await getPool().query(`
      SELECT to_jsonb(p) AS purchase, to_jsonb(f) AS period, c.entity_type, c.name
      FROM public.one_time_purchases p
      JOIN public.companies c ON c.id=p.company_id
      JOIN public.fiscal_periods f ON f.company_id=p.company_id AND f.id=p.fiscal_period_id
      WHERE p.company_id=$1 AND p.fiscal_period_id=$2`, [companyId, fiscalPeriodId])
    expect(rows).toHaveLength(1)
    const {purchase,period,entity_type,name} = rows[0]
    const html = renderToStaticMarkup(createElement(PurchaseHistory,{
      purchases:[purchase], periods:[period], entity:entity_type, companyName:name, companyId,
      unavailable:false, now:Date.now(),
    }))
    expect(html).toContain('Betalt')
    expect(html).toContain('2026-01-01 – 2026-11-30')
    expect(html).toContain(entityType === 'aktiebolag' ? 'INK2' : 'K1-utskrift')
    expect(html).not.toContain(entityType === 'aktiebolag' ? 'NE-bilaga' : 'INK2')
    const href = html.match(/href="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&')
    expect(href).toBe('/bookkeeping/year-end?period=' + fiscalPeriodId + '&company_id=' + companyId)
    const year = new URL(href!, 'https://example.test').searchParams.get('period')
    expect(selectYearEndPeriod([{...period,id:'another'},period], year)?.id).toBe(fiscalPeriodId)
    // Isolate the last step from the close transaction tested by year-end-journey-matrix.
    const finalView = (valid: boolean, periodStart: string) => renderToStaticMarkup(createElement(ResultStep, {
      companyId, entityType:entity_type, periodStart, periodEnd:period.period_end,
      result: {
        closingEntry:makeJournalEntry({id:'closing',company_id:companyId,fiscal_period_id:period.id,source_type:'year_end_closing'}),
        openingBalanceEntry:makeJournalEntry({id:'opening',company_id:companyId,fiscal_period_id:'next',source_type:'opening_balance'}),
        nextPeriod:makeFiscalPeriod({id:'next',company_id:companyId,name:'Nästa år'}),
        runId:'run', previewId:'preview', rulesetVersion:'test', ledgerHash:'ledger', readinessHash:'ready',
        adjustmentHash:'adjustments', revaluationEntry:null, acknowledgedAt:'2026-12-01',
        continuity:{valid, discrepancies:[], checked_accounts:1, period_name:period.name, previous_period_name:null},
      },
    }))
    const ready = finalView(true, period.period_start)
    expect(ready).toContain('/bookkeeping/year-end/reports?period=' + fiscalPeriodId + '&amp;company_id=' + companyId)
    expect(finalView(false, period.period_start)).not.toContain('/bookkeeping/year-end/')
    if (entityType === 'aktiebolag') {
      expect(ready).toContain('/bookkeeping/year-end/arsredovisning?period=' + fiscalPeriodId + '&amp;company_id=' + companyId)
      expect(ready).toContain('/bookkeeping/year-end/historical-support?period=' + fiscalPeriodId + '&amp;focus=profit_disposition&amp;company_id=' + companyId)
      expect(ready).not.toContain('NE-bilagan')
    } else {
      expect(ready).not.toContain('Skapa årsredovisning')
      expect(ready).toContain('Förenklat årsbokslut enligt K1')
      expect(finalView(true, '2025-12-01')).toContain('K1-utskrift saknas')
    }
  })

  it('creates exactly one purchase and is idempotent across retries', async () => {
    const checkout = await openCheckout()
    const eventId = `evt_${randomUUID()}`

    await finalizeCheckout({ sessionId: checkout.sessionId, eventId })
    // Stripe retries the identical delivery after a timeout.
    await finalizeCheckout({ sessionId: checkout.sessionId, eventId })
    // And redelivers under a fresh event id, which is also a real Stripe shape.
    await finalizeCheckout({ sessionId: checkout.sessionId })

    const purchases = await purchaseFor(checkout.companyId, checkout.fiscalPeriodId)
    expect(purchases).toHaveLength(1)
    expect(purchases[0].status).toBe('paid')
  })

  it('creates nothing for an unpaid checkout', async () => {
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId, paymentStatus: 'unpaid' })
    expect(await purchaseFor(checkout.companyId, checkout.fiscalPeriodId)).toHaveLength(0)
  })

  it('binds the purchase to product, company and fiscal period', async () => {
    // The critical invariant: a period-bound product must never become a
    // company-wide pass. A purchase that lost its fiscal_period_id would
    // silently unlock every year the company has.
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })

    const purchases = await purchaseFor(checkout.companyId, checkout.fiscalPeriodId)
    expect(purchases).toHaveLength(1)
    expect(purchases[0].fiscal_period_id).toBe(checkout.fiscalPeriodId)
    expect(purchases[0].purchase_type).toBe('year_end')

    const { rows } = await getPool().query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.one_time_purchases
       WHERE company_id = $1 AND fiscal_period_id IS NULL`,
      [checkout.companyId],
    )
    expect(rows[0].count).toBe('0')
  })
})

describe('Stripe event idempotency', () => {
  it('applies a lifecycle event once and replays the stored result', async () => {
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })
    const eventId = `evt_${randomUUID()}`
    const event: LifecycleEvent = {
      eventId,
      type: 'checkout.session.completed',
      checkoutSessionId: checkout.sessionId,
      paymentStatus: 'paid',
      grossMinor: 99000,
    }

    const first = await applyEvent(event)
    expect(first.applied).toBe(true)

    // The exact same provider event id, twice. The second delivery replays the
    // STORED result rather than re-applying, so it is byte-identical to the
    // first — the same canonical-replay contract the settlement RPCs use. A
    // `duplicate: true` marker only surfaces when the original application
    // crashed before its result was recorded.
    const replay = await applyEvent(event)
    expect(replay).toEqual(first)

    const { rows } = await getPool().query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.stripe_one_time_event_applications
       WHERE stripe_event_id = $1`,
      [eventId],
    )
    expect(rows[0].count).toBe('1')
  })

  it('reports purchase_not_found for an event with no local purchase', async () => {
    // Refund and dispute events can outrun the checkout event that creates the
    // purchase. The route turns this into a deliberate failure so Stripe
    // retries, rather than marking an economically relevant event processed.
    const result = await applyEvent({
      type: 'charge.refunded',
      chargeId: `ch_${randomUUID()}`,
      refundedMinor: 100,
    })
    expect(result.applied).toBe(false)
    expect(result.reason).toBe('purchase_not_found')
  })
})

describe('Stripe refunds', () => {
  it('keeps access on a partial refund and revokes it on a full one', async () => {
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })
    const chargeId = `ch_${randomUUID()}`

    await applyEvent({
      type: 'checkout.session.completed',
      checkoutSessionId: checkout.sessionId,
      chargeId,
      paymentStatus: 'paid',
      grossMinor: 99000,
      createdAt: '2026-05-01T10:00:00Z',
    })

    const partial = await applyEvent({
      type: 'refund.created',
      chargeId,
      refundId: `re_${randomUUID()}`,
      refundedMinor: 20000,
      paymentStatus: 'succeeded',
      createdAt: '2026-05-02T10:00:00Z',
    })
    expect(partial.applied).toBe(true)
    expect(Number(partial.refunded_minor)).toBe(20000)
    // Documented policy: access is retained until the refund is full.
    expect(partial.status).not.toBe('refunded')
    expect(partial.access_revoked_at).toBeNull()

    const rest = await applyEvent({
      type: 'refund.created',
      chargeId,
      refundId: `re_${randomUUID()}`,
      refundedMinor: 79000,
      paymentStatus: 'succeeded',
      createdAt: '2026-05-03T10:00:00Z',
    })
    // Two partial refunds must SUM rather than overwrite — the bug a
    // GREATEST() over a single amount would produce.
    expect(Number(rest.refunded_minor)).toBe(99000)
    expect(rest.status).toBe('refunded')
    expect(rest.access_revoked_at).not.toBeNull()
    expect(rest.revocation_reason).toBe('stripe_full_refund')
  })

  it('does not double count a refund whose event is redelivered', async () => {
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })
    const chargeId = `ch_${randomUUID()}`
    const refundId = `re_${randomUUID()}`

    await applyEvent({
      type: 'checkout.session.completed',
      checkoutSessionId: checkout.sessionId,
      chargeId,
      paymentStatus: 'paid',
      grossMinor: 99000,
    })

    const first = await applyEvent({
      type: 'refund.created',
      chargeId,
      refundId,
      refundedMinor: 40000,
      paymentStatus: 'succeeded',
      createdAt: '2026-05-02T10:00:00Z',
    })
    expect(Number(first.refunded_minor)).toBe(40000)

    // Same refund id, new event id: refund.updated for an unchanged refund.
    const second = await applyEvent({
      type: 'refund.updated',
      chargeId,
      refundId,
      refundedMinor: 40000,
      paymentStatus: 'succeeded',
      createdAt: '2026-05-02T11:00:00Z',
    })
    expect(Number(second.refunded_minor)).toBe(40000)
    expect(second.status).not.toBe('refunded')
  })

  it('ignores a refund that never succeeded', async () => {
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })
    const chargeId = `ch_${randomUUID()}`

    await applyEvent({
      type: 'checkout.session.completed',
      checkoutSessionId: checkout.sessionId,
      chargeId,
      paymentStatus: 'paid',
      grossMinor: 99000,
    })

    const failed = await applyEvent({
      type: 'refund.failed',
      chargeId,
      refundId: `re_${randomUUID()}`,
      refundedMinor: 99000,
      paymentStatus: 'failed',
      createdAt: '2026-05-02T10:00:00Z',
    })
    // A failed refund must not revoke access — only successful rows sum.
    expect(failed.status).not.toBe('refunded')
    expect(failed.access_revoked_at).toBeNull()
  })
})

describe('Stripe disputes', () => {
  it('revokes on dispute created and restores when the dispute is won', async () => {
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })
    const chargeId = `ch_${randomUUID()}`

    await applyEvent({
      type: 'checkout.session.completed',
      checkoutSessionId: checkout.sessionId,
      chargeId,
      paymentStatus: 'paid',
      grossMinor: 99000,
    })

    const opened = await applyEvent({
      type: 'charge.dispute.created',
      chargeId,
      disputeStatus: 'needs_response',
      createdAt: '2026-05-02T10:00:00Z',
    })
    expect(opened.status).toBe('cancelled')
    expect(opened.access_revoked_at).not.toBeNull()
    expect(opened.revocation_reason).toBe('stripe_dispute_open')

    const won = await applyEvent({
      type: 'charge.dispute.closed',
      chargeId,
      disputeStatus: 'won',
      createdAt: '2026-05-03T10:00:00Z',
    })
    expect(won.access_revoked_at).toBeNull()
    expect(won.revocation_reason).toBeNull()
    expect(won.status).not.toBe('cancelled')
  })

  it('keeps access revoked when the dispute is lost', async () => {
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })
    const chargeId = `ch_${randomUUID()}`

    await applyEvent({
      type: 'checkout.session.completed',
      checkoutSessionId: checkout.sessionId,
      chargeId,
      paymentStatus: 'paid',
      grossMinor: 99000,
    })
    await applyEvent({
      type: 'charge.dispute.created',
      chargeId,
      disputeStatus: 'needs_response',
      createdAt: '2026-05-02T10:00:00Z',
    })
    const lost = await applyEvent({
      type: 'charge.dispute.closed',
      chargeId,
      disputeStatus: 'lost',
      createdAt: '2026-05-03T10:00:00Z',
    })
    expect(lost.status).toBe('cancelled')
    expect(lost.access_revoked_at).not.toBeNull()
    expect(lost.revocation_reason).toBe('stripe_dispute_lost')
  })

  it('does not let a won dispute resurrect access after a full refund', async () => {
    // Ordering trap: refunded money is gone regardless of who won the dispute.
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })
    const chargeId = `ch_${randomUUID()}`

    await applyEvent({
      type: 'checkout.session.completed',
      checkoutSessionId: checkout.sessionId,
      chargeId,
      paymentStatus: 'paid',
      grossMinor: 99000,
    })
    await applyEvent({
      type: 'refund.created',
      chargeId,
      refundId: `re_${randomUUID()}`,
      refundedMinor: 99000,
      paymentStatus: 'succeeded',
      createdAt: '2026-05-02T10:00:00Z',
    })
    const won = await applyEvent({
      type: 'charge.dispute.closed',
      chargeId,
      disputeStatus: 'won',
      createdAt: '2026-05-03T10:00:00Z',
    })

    expect(won.status).toBe('refunded')
    expect(won.access_revoked_at).not.toBeNull()
  })
})

describe('Stripe out-of-order and stale events', () => {
  it('does not let an older event overwrite newer lifecycle state', async () => {
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })
    const chargeId = `ch_${randomUUID()}`

    await applyEvent({
      type: 'checkout.session.completed',
      checkoutSessionId: checkout.sessionId,
      chargeId,
      paymentStatus: 'paid',
      grossMinor: 99000,
      createdAt: '2026-05-01T10:00:00Z',
    })
    const newestEventId = `evt_${randomUUID()}`
    const newest = await applyEvent({
      eventId: newestEventId,
      type: 'charge.dispute.created',
      chargeId,
      disputeStatus: 'needs_response',
      createdAt: '2026-05-05T10:00:00Z',
    })
    expect(newest.status).toBe('cancelled')

    // A delayed delivery from BEFORE the dispute now arrives.
    const staleEventId = `evt_${randomUUID()}`
    const stale = await applyEvent({
      eventId: staleEventId,
      type: 'checkout.session.completed',
      checkoutSessionId: checkout.sessionId,
      chargeId,
      paymentStatus: 'paid',
      grossMinor: 99000,
      createdAt: '2026-05-02T10:00:00Z',
    })
    expect(stale.stale_event).toBe(true)

    const purchases = await purchaseFor(checkout.companyId, checkout.fiscalPeriodId)
    // The stale event must not roll the state or the event pointer back: the
    // purchase still points at the dispute, not at the late arrival.
    expect(purchases[0].access_revoked_at).not.toBeNull()
    expect(purchases[0].status).toBe('cancelled')
    expect(purchases[0].last_stripe_event_id).toBe(newestEventId)
    expect(purchases[0].last_stripe_event_id).not.toBe(staleEventId)
  })

  it('treats a repeated final-state event as a no-op', async () => {
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })
    const chargeId = `ch_${randomUUID()}`

    await applyEvent({
      type: 'checkout.session.completed',
      checkoutSessionId: checkout.sessionId,
      chargeId,
      paymentStatus: 'paid',
      grossMinor: 99000,
    })
    const refundId = `re_${randomUUID()}`
    const first = await applyEvent({
      type: 'refund.created',
      chargeId,
      refundId,
      refundedMinor: 99000,
      paymentStatus: 'succeeded',
      createdAt: '2026-05-02T10:00:00Z',
    })
    expect(first.status).toBe('refunded')

    const again = await applyEvent({
      type: 'refund.updated',
      chargeId,
      refundId,
      refundedMinor: 99000,
      paymentStatus: 'succeeded',
      createdAt: '2026-05-02T12:00:00Z',
    })
    expect(again.status).toBe('refunded')
    expect(Number(again.refunded_minor)).toBe(99000)
    expect(again.revocation_reason).toBe('stripe_full_refund')
  })

  it('marks an async payment failure without granting access', async () => {
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })

    const failed = await applyEvent({
      type: 'checkout.session.async_payment_failed',
      checkoutSessionId: checkout.sessionId,
      paymentStatus: 'unpaid',
      createdAt: '2026-05-02T10:00:00Z',
    })
    expect(failed.applied).toBe(true)

    const { rows } = await getPool().query<{ status: string }>(
      `SELECT status FROM public.billing_checkout_sessions WHERE stripe_checkout_session_id = $1`,
      [checkout.sessionId],
    )
    expect(rows[0].status).toBe('failed')
  })
})

describe('Stripe concurrency', () => {
  it('serializes two deliveries of the same event and applies it once', async () => {
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })
    const chargeId = `ch_${randomUUID()}`
    const eventId = `evt_${randomUUID()}`
    const event: LifecycleEvent = {
      eventId,
      type: 'refund.created',
      chargeId,
      refundId: `re_${randomUUID()}`,
      refundedMinor: 50000,
      paymentStatus: 'succeeded',
      createdAt: '2026-05-02T10:00:00Z',
    }

    await applyEvent({
      type: 'checkout.session.completed',
      checkoutSessionId: checkout.sessionId,
      chargeId,
      paymentStatus: 'paid',
      grossMinor: 99000,
    })

    const first = await openServiceRoleTx()
    const second = await openServiceRoleTx()
    let firstResult: LifecycleResult | undefined
    let secondResult: LifecycleResult | undefined
    try {
      const { rows } = await first.client.query<{ result: LifecycleResult }>(
        LIFECYCLE_SQL, lifecycleParams(event),
      )
      firstResult = rows[0].result
      expect(firstResult.applied).toBe(true)

      // The same webhook delivered twice in parallel — Stripe does this on a
      // slow response. The purchase row lock must hold the second until the
      // first resolves, or both would apply the refund.
      const secondPid = await backendPid(second.client)
      const secondCall = second.client.query<{ result: LifecycleResult }>(
        LIFECYCLE_SQL, lifecycleParams(event),
      )
      expect(await waitUntilBlocked(secondPid)).toBe(true)

      await first.commit()
      secondResult = (await secondCall).rows[0].result
      await second.commit()
    } finally {
      await first.rollback()
      await second.rollback()
    }

    // Same canonical replay as the sequential case: the loser returns the
    // winner's stored result, so the refund lands exactly once.
    expect(secondResult).toEqual(firstResult)

    const purchases = await purchaseFor(checkout.companyId, checkout.fiscalPeriodId)
    expect(Number(purchases[0].refunded_minor)).toBe(50000)

    const { rows: applications } = await getPool().query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.stripe_one_time_event_applications
       WHERE stripe_event_id = $1`,
      [eventId],
    )
    expect(applications[0].count).toBe('1')
  })

  it('records one billing_events row per applied event, not per delivery', async () => {
    const checkout = await openCheckout()
    await finalizeCheckout({ sessionId: checkout.sessionId })
    const eventId = `evt_${randomUUID()}`
    const event: LifecycleEvent = {
      eventId,
      type: 'checkout.session.completed',
      checkoutSessionId: checkout.sessionId,
      paymentStatus: 'paid',
      grossMinor: 99000,
    }

    const before = await billingEventCount(checkout.companyId)
    await applyEvent(event)
    await applyEvent(event)
    await applyEvent(event)
    const after = await billingEventCount(checkout.companyId)

    expect(after - before).toBe(1)
  })
})

describe('economic corrections', () => {
  it('BET-1 ignores a late dispute opening after a win', async () => {
    const { sessionId } = await openCheckout()
    await finalizeCheckout({ sessionId })
    const chargeId = 'ch_' + randomUUID()
    await applyEvent({ type: 'checkout.session.completed', checkoutSessionId: sessionId, chargeId, paymentStatus: 'paid', grossMinor: 99000 })
    await applyEvent({ type: 'charge.dispute.closed', chargeId, disputeStatus: 'won', createdAt: '2026-05-03T10:00:00Z' })
    const stale = await applyEvent({ type: 'charge.dispute.created', chargeId, disputeStatus: 'needs_response', createdAt: '2026-05-02T10:00:00Z' })
    expect(stale.stale_event).toBe(true)
    expect(stale.access_revoked_at).toBeNull()
    expect(['active','paid']).toContain(stale.status)
  })

  it('BET-6 restores a failed full refund unless a dispute still blocks access', async () => {
    const { sessionId } = await openCheckout()
    await finalizeCheckout({ sessionId })
    const chargeId = 'ch_' + randomUUID()
    await applyEvent({ type:'checkout.session.completed', checkoutSessionId:sessionId, chargeId, paymentStatus:'paid', grossMinor:99000 })
    const refund = { chargeId, refundId:'re_'+randomUUID(), refundedMinor:99000 }
    await applyEvent({ ...refund, type:'refund.created', paymentStatus:'succeeded', createdAt:'2026-05-02T10:00:00Z' })
    const failed = await applyEvent({ ...refund, type:'refund.failed', paymentStatus:'failed', createdAt:'2026-05-03T10:00:00Z' })
    expect(failed.refunded_minor).toBe(0)
    expect(failed.access_revoked_at).toBeNull()
    expect(['active','paid']).toContain(failed.status)
    await applyEvent({ type:'charge.dispute.created', chargeId, createdAt:'2026-05-04T10:00:00Z' })
    const late = await applyEvent({ ...refund, type:'refund.updated', paymentStatus:'failed', createdAt:'2026-05-05T10:00:00Z' })
    expect(late.access_revoked_at).not.toBeNull()
  })

  it('BET-2 protects the amount, tax and links of a paid invoice', async () => {
    const { companyId } = await seedCompany()
    const id = 'in_' + randomUUID()
    const db = getPool()
    await db.query(`insert into stripe_invoice_records(company_id,stripe_invoice_id,status,amount_excl_vat,tax_amount,amount_incl_vat,invoice_pdf_url)
                    values ($1,$2,'paid',100,25,125,'test.pdf')`, [companyId,id])
    await db.query(`update stripe_invoice_records set status='draft',amount_excl_vat=80,tax_amount=20,amount_incl_vat=100,invoice_pdf_url=null where stripe_invoice_id=$1`, [id])
    const { rows } = await db.query(`select status,amount_excl_vat::int,tax_amount::int,amount_incl_vat::int,invoice_pdf_url from stripe_invoice_records where stripe_invoice_id=$1`,[id])
    expect(rows[0]).toEqual({status:'paid',amount_excl_vat:100,tax_amount:25,amount_incl_vat:125,invoice_pdf_url:'test.pdf'})
  })
})

describe('KÖP-6 lost Stripe response', () => {
  async function lostResponse(type: string) {
    const { companyId, fiscalPeriodId } = await seedCompany()
    const { versionId } = await activePlanVersion('year_end_one_time')
    const customer = 'cus_' + randomUUID()
    const checkout = randomUUID()
    const session = 'cs_' + randomUUID()
    const db = getPool()
    await db.query(
      `insert into billing_checkout_sessions
         (id, company_id, fiscal_period_id, plan_version_id, stripe_customer_id, amount_excl_vat, checkout_kind)
       values ($1,$2,$3,$4,$5,990,'one_time')`,
      [checkout, companyId, fiscalPeriodId, versionId, customer],
    )
    const store = async (overrides = {}) => {
      const id = 'evt_' + randomUUID()
      const object = {
        id: session, customer, client_reference_id: checkout,
        metadata: { nordklart_company_id: companyId, nordklart_checkout_id: checkout,
          nordklart_plan_version_id: versionId, nordklart_checkout_kind: 'one_time',
          nordklart_fiscal_period_id: fiscalPeriodId },
        ...overrides,
      }
      await db.query(
        'insert into stripe_webhook_events(stripe_event_id,event_type,company_id,payload) values ($1,$2,$3,$4)',
        [id, type, companyId, { id, type, data: { object } }],
      )
      return id
    }
    const recover = (event: string) => withServiceRole(client =>
      client.query('select stripe_recover_checkout_reference($1)', [event]))
    const read = async () => (await db.query(
      'select stripe_checkout_session_id, status from billing_checkout_sessions where id=$1', [checkout],
    )).rows[0]
    return { companyId, fiscalPeriodId, versionId, session, customer, store, recover, read }
  }

  it('only a matching expiry releases the reserved year and a different session cannot overwrite it', async () => {
    const c = await lostResponse('checkout.session.expired')
    await expect(c.recover(await c.store({ customer: 'cus_wrong' }))).rejects.toThrow('CHECKOUT_RESERVATION_MISMATCH')
    await expect(c.recover(await c.store({ client_reference_id: randomUUID() }))).rejects.toThrow('CHECKOUT_EVENT_MISMATCH')
    expect(await c.read()).toEqual({ stripe_checkout_session_id: null, status: 'created' })
    const event = await c.store()
    await Promise.all([c.recover(event), c.recover(event)])
    expect(await c.read()).toEqual({ stripe_checkout_session_id: c.session, status: 'created' })
    await withServiceRole(client => client.query('select stripe_mark_checkout_expired($1,$2)', [event, c.session]))
    await c.recover(event)
    await expect(c.recover(await c.store({ id: 'cs_other' }))).rejects.toThrow('CHECKOUT_REFERENCE_CONFLICT')
    expect((await c.read()).status).toBe('expired')
    await getPool().query(
      `insert into billing_checkout_sessions (company_id,fiscal_period_id,plan_version_id,amount_excl_vat,checkout_kind)
       values ($1,$2,$3,990,'one_time')`, [c.companyId,c.fiscalPeriodId,c.versionId])
  })
  it('recovers a paid checkout once and ignores a late expiry', async () => {
    const c = await lostResponse('checkout.session.completed')
    const event = await c.store()
    for (let n = 0; n < 2; n++) {
      await c.recover(event)
      await withServiceRole(client => client.query(
        "select stripe_finalize_checkout_v2($1,$2,$3,null,'paid',99000,24750,123750,'sek',null)",
        [event, c.session, c.customer]))
    }
    await withServiceRole(client => client.query('select stripe_mark_checkout_expired($1,$2)', ['evt_late', c.session]))
    expect((await c.read()).status).toBe('completed')
    expect((await getPool().query(
      'select id from one_time_purchases where company_id=$1 and fiscal_period_id=$2',
      [c.companyId, c.fiscalPeriodId])).rowCount).toBe(1)
  })
})

describe('KÖP-3/6 missing fiscal year, interruption, settlement and duplicate charge',()=>{
  it.each(['aktiebolag','enskild_firma'] as const)('delivers only the confirmed year for %s', async entity=>{
    const db=getPool()
    const userId=await insertAuthUser()
    const companyId=await insertCompany({createdBy:userId,entityType:entity})
    await insertCompanyMember({userId,companyId,role:'owner'})
    const other=await insertFiscalPeriod({userId,companyId})
    const {versionId}=await activePlanVersion('year_end_one_time')
    const prepare=async()=> (await withServiceRole(client=>client.query(
      "select prepare_purchase_year($1,$2,'2025-01-01','2025-12-31') id",[companyId,userId]))).rows[0].id
    const year=await prepare()
    const access=async(id:string)=>(await withServiceRole(client=>client.query(
      'select allowed,access_source from resolve_year_end_period_capability_for_user($1,$2,$3,true)',
      [userId,companyId,id]))).rows[0]
    const reserve=async()=>{
      const session='cs_test_'+randomUUID()
      await db.query(`insert into billing_checkout_sessions
        (company_id,plan_version_id,checkout_kind,fiscal_period_id,stripe_checkout_session_id,status,amount_excl_vat)
        values ($1,$2,'one_time',$3,$4,'open',990)`,[companyId,versionId,year,session])
      return session
    }
    const expire=(session:string)=>withServiceRole(client=>client.query(
      'select stripe_mark_checkout_expired($1,$2)', ['evt_'+randomUUID(),session]))
    const original=await reserve()
    await expire(original)
    expect(await prepare()).toBe(year)
    expect((await access(year)).allowed).toBe(false)
    expect((await db.query('select id from journal_entries where company_id=$1',[companyId])).rowCount).toBe(0)
    const replacement=await reserve()
    await finalizeCheckout({sessionId:replacement})
    const paid=async(session:string,charge:string)=>applyEvent({type:'checkout.session.completed',
      checkoutSessionId:session,chargeId:charge,paymentStatus:'paid',grossMinor:123750})
    const first='ch_'+randomUUID()
    const second='ch_'+randomUUID()
    expect((await paid(replacement,first)).applied).toBe(true)
    expect(await access(year)).toMatchObject({allowed:true,access_source:'one_time_purchase'})
    expect((await access(other)).allowed).toBe(false)
    // Model conflicting historical notifications. The second charge needs
    // review, never a reassignment of the first payment or its refund.
    await finalizeCheckout({sessionId:original})
    expect(await paid(original,second)).toMatchObject({applied:false,reason:'purchase_not_found'})
    const refund=async(chargeId:string)=>applyEvent({type:'charge.refunded',chargeId,refundedMinor:123750})
    expect((await refund(second)).applied).toBe(false)
    expect((await access(year)).allowed).toBe(true)
    const links=(await db.query(`select stripe_checkout_session_id,stripe_charge_id from one_time_purchases
      where company_id=$1 and fiscal_period_id=$2`,[companyId,year])).rows
    expect(links).toEqual([{stripe_checkout_session_id:replacement,stripe_charge_id:first}])
    expect((await refund(first)).applied).toBe(true)
    expect((await access(year)).allowed).toBe(false)
  })
})

describe('KÖP-6 / KÖP-8 reversed payment notifications', () => {
  it.each(['refund', 'dispute'] as const)('KÖP-6 records a late %s reversal without stealing access from a repurchase', async kind => {
    const seed = await seedCompany()
    const { userId, companyId, fiscalPeriodId } = seed
    const pay = async (createdAt: string) => {
      const { sessionId } = await openCheckout(seed)
      const paymentIntentId = 'pi_' + randomUUID()
      await finalizeCheckout({ sessionId })
      const result = await applyEvent({ type: 'checkout.session.completed', checkoutSessionId: sessionId,
        paymentIntentId, paymentStatus: 'paid', grossMinor: 123750, createdAt })
      expect(result.applied).toBe(true)
      return { paymentIntentId, id: result.purchase_id, sessionId }
    }
    const first = await pay('2026-07-01T10:00:00Z')
    const refs = { paymentIntentId: first.paymentIntentId, chargeId: 'ch_' + randomUUID() }
    const refund = { refundId: 're_' + randomUUID(), refundedMinor: 123750 }
    const revoke = await applyEvent({ ...refs, createdAt: '2026-07-02T10:00:00Z', ...(kind === 'refund'
      ? { ...refund, type: 'refund.created', paymentStatus: 'succeeded' }
      : { type: 'charge.dispute.created', disputeStatus: 'needs_response' }) })
    expect(revoke.access_revoked_at).toBeTruthy()
    const second = await pay('2026-07-03T10:00:00Z')
    expect(second.id).not.toBe(first.id)
    const reversal = { ...refs, eventId: 'evt_' + randomUUID(), createdAt: '2026-07-04T10:00:00Z', ...(kind === 'refund'
      ? { ...refund, type: 'refund.failed', paymentStatus: 'failed' }
      : { type: 'charge.dispute.closed', disputeStatus: 'won' }) }
    const result = await applyEvent(reversal)
    expect(result).toMatchObject({ applied: true, purchase_id: first.id, refunded_minor: 0, gross_paid_minor: 123750,
      status: 'cancelled', revocation_reason: 'stripe_repurchase_review', access_revoked_at: revoke.access_revoked_at })
    const count = await billingEventCount(companyId)
    expect(await applyEvent(reversal)).toEqual(result)
    expect(await billingEventCount(companyId)).toBe(count)
    const { rows } = await getPool().query(`
      select p.id, p.stripe_payment_intent_id as intent, p.status, p.access_revoked_at is null as available,
        c.stripe_checkout_session_id as session_id, c.gross_paid_minor::int as gross, c.refunded_minor::int as refunded
      from one_time_purchases p join billing_checkout_sessions c using (stripe_checkout_session_id)
      where p.company_id=$1 and p.fiscal_period_id=$2 order by available`, [companyId, fiscalPeriodId])
    expect(rows).toEqual([
      { id: first.id, intent: first.paymentIntentId, session_id: first.sessionId, status: 'cancelled', available: false, gross: 123750, refunded: 0 },
      { id: second.id, intent: second.paymentIntentId, session_id: second.sessionId, status: 'paid', available: true, gross: 123750, refunded: 0 },
    ])
    const access = await withServiceRole(client => client.query(
      'select allowed,access_source,purchase_id from resolve_year_end_period_capability_for_user($1,$2,$3,true)',
      [userId, companyId, fiscalPeriodId]))
    expect(access.rows).toEqual([{ allowed: true, access_source: 'one_time_purchase', purchase_id: second.id }])
    const review = await getPool().query(`
      select metadata->>'stripe_replacement_purchase_id' as replacement from one_time_purchases where id=$1`, [first.id])
    expect(review.rows).toEqual([{ replacement: second.id }])
    if (kind === 'dispute') {
      // If the second charge is refunded before the original is reconciled,
      // the paid balance flagged for review must still prevent a third charge.
      await applyEvent({ paymentIntentId: second.paymentIntentId, type: 'charge.refunded', refundedMinor: 123750,
        createdAt: '2026-07-04T11:00:00Z' })
      await expect(openCheckout(seed)).rejects.toMatchObject({ code: '23505' })
    }
    const reconciled = await applyEvent({ ...refs, type: 'refund.updated', paymentStatus: 'succeeded',
      refundId: 're_' + randomUUID(), refundedMinor: 123750, createdAt: '2026-07-05T10:00:00Z' })
    expect(reconciled).toMatchObject({ purchase_id: first.id, status: 'refunded', refunded_minor: 123750 })
    const replacement = (await purchaseFor(companyId, fiscalPeriodId)).find(p => p.id === second.id)
    if (kind === 'dispute') {
      expect(replacement).toMatchObject({ status: 'refunded', refunded_minor: '123750' })
      expect((await openCheckout(seed)).sessionId).toBeTruthy()
    } else {
      expect(replacement).toMatchObject({ status: 'paid', refunded_minor: '0', access_revoked_at: null })
    }
  })

  it('KÖP-6 accepts a delayed charge total when a separate refund never succeeded', async () => {
    const { sessionId } = await openCheckout()
    const chargeId = 'ch_' + randomUUID()
    await finalizeCheckout({ sessionId })
    await applyEvent({ type: 'checkout.session.completed', checkoutSessionId: sessionId, chargeId, paymentStatus: 'paid', grossMinor: 123750 })
    await applyEvent({ chargeId, refundId: 're_' + randomUUID(), type: 'refund.failed', paymentStatus: 'failed',
      refundedMinor: 100000, createdAt: '2026-07-01T11:00:00Z' })
    expect(await applyEvent({ chargeId, type: 'charge.refunded', refundedMinor: 23750, createdAt: '2026-07-01T10:00:00Z' }))
      .toMatchObject({ refunded_minor: 23750, access_revoked_at: null })
  })

  it('KÖP-6 handles refund updates delivered in reverse order within the same second', async () => {
    const { sessionId } = await openCheckout()
    const chargeId = 'ch_' + randomUUID()
    await finalizeCheckout({ sessionId })
    await applyEvent({ type: 'checkout.session.completed', checkoutSessionId: sessionId, chargeId, paymentStatus: 'paid', grossMinor: 123750 })
    const refund = { chargeId, refundId: 're_' + randomUUID(), refundedMinor: 123750, createdAt: '2026-07-01T10:00:00Z' }
    await applyEvent({ ...refund, type: 'refund.updated', paymentStatus: 'succeeded' })
    expect(await applyEvent({ ...refund, type: 'refund.created', paymentStatus: 'pending' }))
      .toMatchObject({ status: 'refunded', refunded_minor: 123750 })
    await applyEvent({ ...refund, type: 'refund.failed', paymentStatus: 'failed' })
    expect(await applyEvent({ ...refund, type: 'charge.refund.updated', paymentStatus: 'succeeded' }))
      .toMatchObject({ refunded_minor: 0, access_revoked_at: null })
    expect(await applyEvent({ chargeId, type: 'charge.refunded', refundedMinor: 123750, createdAt: refund.createdAt }))
      .toMatchObject({ refunded_minor: 0, access_revoked_at: null })
  })

  it('KÖP-6 keeps the corrected balance after replayed and delayed charge totals', async () => {
    const { sessionId, companyId, fiscalPeriodId } = await openCheckout()
    const chargeId = 'ch_' + randomUUID()
    await finalizeCheckout({ sessionId })
    await applyEvent({ type: 'checkout.session.completed', checkoutSessionId: sessionId, chargeId, paymentStatus: 'paid', grossMinor: 123750 })
    await applyEvent({ type: 'refund.created', refundId: 're_' + randomUUID(), chargeId,
      paymentStatus: 'succeeded', refundedMinor: 23750, createdAt: '2026-07-01T09:00:00Z' })
    const refund = { chargeId, refundId: 're_' + randomUUID(), refundedMinor: 100000 }
    await applyEvent({ ...refund, type: 'refund.created', paymentStatus: 'succeeded', createdAt: '2026-07-01T10:00:00Z' })
    const aggregate = { chargeId, eventId: 'evt_' + randomUUID(), type: 'charge.refunded',
      refundedMinor: 123750, grossMinor: 123750, createdAt: '2026-07-01T10:00:01Z' }
    const original = await applyEvent(aggregate)
    expect(original.status).toBe('refunded')
    const corrected = await applyEvent({ ...refund, type: 'refund.failed', paymentStatus: 'failed', createdAt: '2026-07-01T11:00:00Z' })
    expect(corrected).toMatchObject({ refunded_minor: 23750, access_revoked_at: null })
    expect(await applyEvent(aggregate)).toEqual(original)
    const session = async () => (await getPool().query(
      'select refunded_minor::int from billing_checkout_sessions where stripe_checkout_session_id=$1', [sessionId])).rows[0]
    expect(await session()).toEqual({ refunded_minor: 23750 })
    const delayed = await applyEvent({ ...aggregate, eventId: 'evt_' + randomUUID() })
    expect(delayed).toMatchObject({ refunded_minor: 23750, access_revoked_at: null, stale_event: true })
    expect(await session()).toEqual({ refunded_minor: 23750 })
    expect((await purchaseFor(companyId, fiscalPeriodId))[0]).toMatchObject({ refunded_minor: '23750', access_revoked_at: null })
  })

  it('KÖP-6 keeps the failed attempt at zero when an earlier unpaid completion arrives during a retry', async () => {
    const seed = await seedCompany()
    const original = await openCheckout(seed)
    const unpaid = {
      checkoutSessionId: original.sessionId, paymentIntentId: 'pi_' + randomUUID(),
      paymentStatus: 'unpaid', grossMinor: null,
    }
    const failure = {
      ...unpaid, type: 'checkout.session.async_payment_failed',
      eventId: 'evt_' + randomUUID(), createdAt: '2026-07-01T10:01:00Z',
    }
    await applyEvent(failure)
    const retry = await openCheckout(seed)
    // The webhook sends only timestamped lifecycle events for unpaid sessions.
    // Calling stripe_finalize_checkout_v2 here would reopen the failed session
    // and conflict with the new reservation for the same fiscal period.
    await applyEvent({ ...unpaid, type: 'checkout.session.completed', createdAt: '2026-07-01T10:00:00Z' })
    const { rows } = await getPool().query(`
      select stripe_checkout_session_id as session_id, status, gross_paid_minor::int as gross, last_stripe_event_id
      from billing_checkout_sessions where company_id=$1 and fiscal_period_id=$2 order by status`,
    [seed.companyId, seed.fiscalPeriodId])
    expect(rows).toEqual([
      { session_id: original.sessionId, status: 'failed', gross: 0, last_stripe_event_id: failure.eventId },
      { session_id: retry.sessionId, status: 'open', gross: 0, last_stripe_event_id: null },
    ])
    expect(await purchaseFor(seed.companyId, seed.fiscalPeriodId)).toHaveLength(0)
    await finalizeCheckout({ sessionId: retry.sessionId })
    expect(await applyEvent({
      type: 'checkout.session.completed', checkoutSessionId: retry.sessionId, grossMinor: 123750,
      paymentStatus: 'paid', createdAt: '2026-07-01T10:02:00Z',
    })).toMatchObject({ applied: true, gross_paid_minor: 123750 })
    expect(await purchaseFor(seed.companyId, seed.fiscalPeriodId)).toHaveLength(1)
  })

  it.each(['original', 'replacement'] as const)('KÖP-6 keeps both balances separate when the %s payment arrives first', async first => {
    const seed = await seedCompany()
    const { userId, companyId, fiscalPeriodId } = seed
    const payment = (checkout: Checkout, createdAt: string) => ({
      type: 'checkout.session.async_payment_succeeded', checkoutSessionId: checkout.sessionId,
      paymentIntentId: 'pi_' + randomUUID(), paymentStatus: 'paid', grossMinor: 123750,
      eventId: 'evt_' + randomUUID(), createdAt,
    })
    const original = payment(await openCheckout(seed), '2026-07-01T10:00:00Z')
    await withServiceRole(client => client.query('select stripe_mark_checkout_expired($1,$2)',
      ['evt_' + randomUUID(), original.checkoutSessionId]))
    const replacement = payment(await openCheckout(seed), '2026-07-01T11:00:00Z')
    const [linked, extra] = first === 'original' ? [original, replacement] : [replacement, original]
    const deliver = async (event: typeof original) => {
      await finalizeCheckout({ sessionId: event.checkoutSessionId, eventId: event.eventId })
      return applyEvent(event)
    }
    const refund = {
      type: 'charge.refunded', eventId: 'evt_' + randomUUID(), paymentIntentId: extra.paymentIntentId,
      chargeId: 'ch_' + randomUUID(), grossMinor: 123750, refundedMinor: 123750, createdAt: '2026-07-02T10:00:00Z',
    }
    const access = async () => (await withServiceRole(client => client.query(
      'select allowed,access_source from resolve_year_end_period_capability_for_user($1,$2,$3,true)',
      [userId, companyId, fiscalPeriodId]))).rows[0]
    const unmatched = { applied: false, reason: 'purchase_not_found' }
    expect(await applyEvent(refund)).toMatchObject(unmatched)
    expect(await purchaseFor(companyId, fiscalPeriodId)).toHaveLength(0)
    expect((await access()).allowed).toBe(false)
    expect((await deliver(linked)).applied).toBe(true)
    expect(await applyEvent(refund)).toMatchObject(unmatched)
    expect(await deliver(extra)).toMatchObject(unmatched)
    // The conflicting checkout has a balance but no entitlement of its own.
    // It must remain available for review without revoking the linked purchase.
    expect(await applyEvent(refund)).toMatchObject(unmatched)
    const checkBalances = async () => {
      const { rows } = await getPool().query(`
        select stripe_checkout_session_id as session_id, stripe_payment_intent_id as intent,
          gross_paid_minor::int as gross, refunded_minor::int as refunded, (gross_paid_minor-refunded_minor)::int as net
        from billing_checkout_sessions where company_id=$1 and fiscal_period_id=$2 and checkout_kind='one_time'
        order by refunded_minor`, [companyId, fiscalPeriodId])
      expect(rows).toEqual([
        { session_id: linked.checkoutSessionId, intent: linked.paymentIntentId, gross: 123750, refunded: 0, net: 123750 },
        { session_id: extra.checkoutSessionId, intent: extra.paymentIntentId, gross: 123750, refunded: 123750, net: 0 },
      ])
      const purchases = await getPool().query(`
        select id, stripe_checkout_session_id as session_id, stripe_payment_intent_id as intent,
          gross_paid_minor::int as gross, refunded_minor::int as refunded, access_revoked_at
        from one_time_purchases where company_id=$1 and fiscal_period_id=$2`, [companyId, fiscalPeriodId])
      expect(purchases.rows).toEqual([{
        id: expect.any(String), session_id: linked.checkoutSessionId, intent: linked.paymentIntentId,
        gross: 123750, refunded: 0, access_revoked_at: null,
      }])
      expect(await access()).toMatchObject({ allowed: true, access_source: 'one_time_purchase' })
      return purchases.rows[0].id
    }
    const purchaseId = await checkBalances()
    const count = await billingEventCount(companyId)
    expect(await deliver(extra)).toMatchObject(unmatched)
    await deliver(linked)
    expect(await applyEvent(refund)).toMatchObject(unmatched)
    expect(await checkBalances()).toBe(purchaseId)
    expect(await billingEventCount(companyId)).toBe(count)
  })

  it('can retry a refund that arrived before its payment without granting the same period twice', async () => {
    const { companyId, fiscalPeriodId, sessionId } = await openCheckout()
    const paymentIntentId = 'pi_' + randomUUID()
    const refund = {
      type: 'charge.refund.updated', eventId: 'evt_' + randomUUID(), paymentIntentId, chargeId: 'ch_' + randomUUID(),
      refundId: 're_' + randomUUID(), paymentStatus: 'succeeded', refundedMinor: 123750, createdAt: '2026-07-02T10:00:00Z',
    }
    const paid = {
      type: 'checkout.session.async_payment_succeeded', checkoutSessionId: sessionId, paymentIntentId,
      paymentStatus: 'paid', eventId: 'evt_' + randomUUID(), grossMinor: 123750, createdAt: '2026-07-01T10:00:00Z',
    }
    expect(await applyEvent(refund)).toMatchObject({ applied: false, reason: 'purchase_not_found' })
    expect(await purchaseFor(companyId, fiscalPeriodId)).toHaveLength(0)
    await finalizeCheckout({ sessionId, eventId: paid.eventId })
    expect((await applyEvent(paid)).applied).toBe(true)
    expect(await applyEvent(refund)).toMatchObject({ status: 'refunded', refunded_minor: 123750 })
    const storedRefund = await getPool().query(`
      select e.event_type, r.stripe_refund_id, r.amount_minor::int, r.status
      from stripe_one_time_refunds r
      join stripe_one_time_event_applications e
        on e.stripe_event_id = r.last_event_id and e.purchase_id = r.purchase_id
      where r.company_id = $1 and e.stripe_event_id = $2`, [companyId, refund.eventId])
    expect(storedRefund.rows).toEqual([{
      event_type: 'charge.refund.updated', stripe_refund_id: refund.refundId, amount_minor: 123750, status: 'succeeded',
    }])
    const count = await billingEventCount(companyId)
    await applyEvent(refund)
    await finalizeCheckout({ sessionId, eventId: paid.eventId })
    await applyEvent(paid)
    expect(await billingEventCount(companyId)).toBe(count)
    await applyEvent({ ...refund, type: 'refund.updated', eventId: 'evt_' + randomUUID() })
    await applyEvent({ ...paid, type: 'checkout.session.completed', eventId: 'evt_' + randomUUID() })
    const rows = await purchaseFor(companyId, fiscalPeriodId)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'refunded', gross_paid_minor: '123750', refunded_minor: '123750' })
    expect(rows[0].access_revoked_at).not.toBeNull()
  })

  async function invoiceCase() {
    const { companyId } = await seedCompany()
    const customer = 'cus_' + randomUUID()
    const subscription = 'sub_' + randomUUID()
    const invoice = 'in_' + randomUUID()
    const db = getPool()
    await db.query(`insert into company_billing_profiles(company_id,stripe_customer_id) values ($1,$2)
      on conflict (company_id) do update set stripe_customer_id=excluded.stripe_customer_id`, [companyId, customer])
    const record = (sub: string | null, status = 'paid', customerId: string | null = customer) =>
      withServiceRole(client => client.query(
        'select stripe_record_invoice_event_v2($1,$2,$3,$4,$5,$6,$7,$8,$9,null,$10)',
        ['evt_' + randomUUID(), invoice, customerId, sub, status,
          ...(status === 'paid' ? [10000, 2500, 12500, 'sek', 'paid.pdf'] : [8000, 2000, 10000, 'sek', null])],
      ))
    const read = async () => (await db.query(`select company_id,stripe_customer_id,stripe_subscription_id,status,
      amount_excl_vat::int,tax_amount::int,amount_incl_vat::int,invoice_pdf_url from stripe_invoice_records
      where stripe_invoice_id=$1`, [invoice])).rows[0]
    return { companyId, customer, invoice, subscription, record, read }
  }

  it('Å1 preserves a balanced paid split on a status update only for an unchanged gross amount', async () => {
    const item = await invoiceCase()
    await item.record(null)
    const update = (gross: number) => getPool().query(
      `update stripe_invoice_records set status='paid', amount_excl_vat=null, tax_amount=null, amount_incl_vat=$3
       where company_id=$1 and stripe_invoice_id=$2`, [item.companyId, item.invoice, gross],
    )
    await update(125)
    expect(await item.read()).toMatchObject({ amount_excl_vat: 100, tax_amount: 25, amount_incl_vat: 125 })
    await update(120)
    expect(await item.read()).toMatchObject({ amount_excl_vat: null, tax_amount: null, amount_incl_vat: 120 })
  })

  it('Å1 distinguishes unknown invoice tax from zero and accepts later evidence for the same paid total', async () => {
    const item = await invoiceCase()
    const incomplete = () => withServiceRole(client => client.query(
      "select stripe_record_invoice_event_v2($1,$2,$3,null,'paid',null,null,12500,'sek')",
      ['evt_' + randomUUID(), item.invoice, item.customer],
    ))
    await incomplete()
    expect(await item.read()).toMatchObject({ amount_excl_vat: null, tax_amount: null, amount_incl_vat: 125 })
    await item.record(null)
    expect(await item.read()).toMatchObject({ amount_excl_vat: 100, tax_amount: 25, amount_incl_vat: 125 })
    await incomplete()
    expect(await item.read()).toMatchObject({ amount_excl_vat: 100, tax_amount: 25, amount_incl_vat: 125 })
    await withServiceRole(client => client.query(
      "select stripe_record_invoice_event_v2($1,$2,$3,null,'paid',null,null,null,'sek')",
      ['evt_' + randomUUID(), item.invoice, item.customer],
    ))
    expect(await item.read()).toMatchObject({
      amount_excl_vat: 100, tax_amount: 25, amount_incl_vat: 125, invoice_pdf_url: 'paid.pdf',
    })
  })

  it.each([
    [null, null, 12000, 'sek'],
    [null, null, 12500, 'eur'],
    [11000, 1500, 12500, 'sek'],
    [10000, 0, 12500, 'sek'],
  ])('Å1 refuses conflicting paid invoice evidence %#', async (net, tax, total, currency) => {
    const item = await invoiceCase()
    await item.record(null)
    const event = 'evt_' + randomUUID()
    await expect(withServiceRole(client => client.query(
      "select stripe_record_invoice_event_v2($1,$2,$3,null,'paid',$4,$5,$6,$7)",
      [event, item.invoice, item.customer, net, tax, total, currency],
    ))).rejects.toMatchObject({ code: '23514' })
    expect(await item.read()).toMatchObject({
      amount_excl_vat: 100, tax_amount: 25, amount_incl_vat: 125, invoice_pdf_url: 'paid.pdf',
    })
    expect((await getPool().query("select 1 from billing_events where company_id=$1 and metadata->>'stripe_event_id'=$2",
      [item.companyId, event])).rowCount).toBe(0)
  })

  it.each(['paid', 'draft'])('Å1 links a missing subscription on a later %s notification while retaining paid evidence', async status => {
    const item = await invoiceCase()
    await item.record(null)
    expect((await item.read()).stripe_subscription_id).toBeNull()
    await item.record(item.subscription, status)
    await item.record(item.subscription, status)
    expect(await item.read()).toEqual({
      company_id: item.companyId, stripe_customer_id: item.customer, stripe_subscription_id: item.subscription,
      status: 'paid', amount_excl_vat: 100, tax_amount: 25, amount_incl_vat: 125, invoice_pdf_url: 'paid.pdf',
    })
  })

  it('Å1 rejects a different subscription or a conflicting customer without moving the invoice or billing history', async () => {
    const item = await invoiceCase()
    const other = await invoiceCase()
    await item.record(item.subscription)
    const before = await item.read()
    await expect(item.record(other.subscription, 'void')).rejects.toMatchObject({ code: '23514' })
    await expect(item.record(item.subscription, 'void', other.customer)).rejects.toMatchObject({ code: '23514' })
    expect(await item.read()).toEqual(before)
    const { rows } = await getPool().query(
      "select company_id from billing_events where metadata->>'stripe_invoice_id'=$1", [item.invoice])
    expect(rows).toEqual([{ company_id: item.companyId }])
  })

  it('Å1 does not attach a subscription to a known one-time checkout for the same customer', async () => {
    const item = await invoiceCase()
    const { versionId } = await activePlanVersion('year_end_one_time')
    await getPool().query(`insert into billing_checkout_sessions(
      company_id,plan_version_id,checkout_kind,stripe_customer_id,stripe_invoice_id,status,amount_excl_vat)
      values ($1,$2,'one_time',$3,$4,'completed',100)`, [item.companyId, versionId, item.customer, item.invoice])
    await item.record(null)
    await expect(item.record(item.subscription)).rejects.toMatchObject({ code: '23514' })
    expect((await item.read()).stripe_subscription_id).toBeNull()
  })

  it.each(['first', 'last'])('Å1 rejects a different currency when the checkout arrives %s', async order => {
    const item = await invoiceCase()
    const { versionId } = await activePlanVersion('company_start')
    const db = getPool()
    const checkout = (currency: string) => db.query(`insert into billing_checkout_sessions(
      company_id,plan_version_id,checkout_kind,stripe_customer_id,stripe_subscription_id,
      stripe_invoice_id,status,amount_excl_vat,currency)
      values ($1,$2,'subscription',$3,$4,$5,'completed',100,$6)`,
    [item.companyId, versionId, item.customer, item.subscription, item.invoice, currency])
    const foreign = () => withServiceRole(client => client.query(
      "select stripe_record_invoice_event_v2($1,$2,$3,$4,'paid',10000,2500,12500,'eur')",
      ['evt_' + randomUUID(), item.invoice, item.customer, item.subscription],
    ))
    const conflict = { code: '23514', message: 'STRIPE_INVOICE_CHECKOUT_CURRENCY_CONFLICT' }
    if (order === 'first') {
      await checkout('SEK')
      await expect(foreign()).rejects.toMatchObject(conflict)
      expect(await item.read()).toBeUndefined()
      await item.record(item.subscription)
    } else {
      await item.record(item.subscription)
      await expect(checkout('EUR')).rejects.toMatchObject(conflict)
      await checkout('SEK')
    }
    await expect(db.query("update billing_checkout_sessions set currency='EUR' where stripe_invoice_id=$1",
      [item.invoice])).rejects.toMatchObject(conflict)
    await expect(db.query("update stripe_invoice_records set currency='EUR' where stripe_invoice_id=$1",
      [item.invoice])).rejects.toMatchObject(conflict)
    expect((await db.query(`select i.currency, c.currency as checkout from stripe_invoice_records i
      join billing_checkout_sessions c using (stripe_invoice_id) where i.stripe_invoice_id=$1`,
    [item.invoice])).rows).toEqual([{ currency: 'SEK', checkout: 'SEK' }])
  })

  it.each(['currency', 'subscription'])('Å1 waits for the checkout before accepting the invoice %s', async field => {
    const item = await invoiceCase()
    const { versionId } = await activePlanVersion('company_start')
    const first = await openServiceRoleTx()
    const second = await openServiceRoleTx()
    try {
      await first.client.query(`insert into billing_checkout_sessions(
        company_id,plan_version_id,checkout_kind,stripe_customer_id,stripe_subscription_id,
        stripe_invoice_id,status,amount_excl_vat,currency)
        values ($1,$2,'subscription',$3,$4,$5,'completed',100,'SEK')`,
      [item.companyId, versionId, item.customer, item.subscription, item.invoice])
      const pid = await backendPid(second.client)
      const result = second.client.query(
        "select stripe_record_invoice_event_v2($1,$2,$3,$4,'paid',10000,2500,12500,$5)",
        ['evt_' + randomUUID(), item.invoice, item.customer,
          field === 'currency' ? item.subscription : 'sub_' + randomUUID(), field === 'currency' ? 'eur' : 'sek'],
      ).catch(error => error)
      expect(await waitUntilBlocked(pid)).toBe(true)
      await first.commit()
      expect(await result).toMatchObject({
        code: '23514',
        message: field === 'currency' ? 'STRIPE_INVOICE_CHECKOUT_CURRENCY_CONFLICT' : 'STRIPE_INVOICE_CHECKOUT_CONFLICT',
      })
    } finally {
      await first.rollback()
      await second.rollback()
    }
    expect(await item.read()).toBeUndefined()
    await item.record(item.subscription)
    expect(await item.read()).toMatchObject({ status: 'paid' })
  })

  it.each(['company', 'customer', 'subscription', 'one_time'] as const)(
    'Å1 rejects an early invoice with a conflicting %s link even when both use SEK', async mismatch => {
      const item = await invoiceCase()
      const other = await invoiceCase()
      const { versionId } = await activePlanVersion(mismatch === 'one_time' ? 'year_end_one_time' : 'company_start')
      await item.record(item.subscription)
      const before = await item.read()
      await expect(getPool().query(`insert into billing_checkout_sessions(
        company_id,plan_version_id,checkout_kind,stripe_customer_id,stripe_subscription_id,
        stripe_invoice_id,status,amount_excl_vat,currency)
        values ($1,$2,$3,$4,$5,$6,'completed',100,'SEK')`, [
        mismatch === 'company' ? other.companyId : item.companyId, versionId,
        mismatch === 'one_time' ? 'one_time' : 'subscription',
        mismatch === 'customer' ? other.customer : item.customer,
        mismatch === 'one_time' ? null : mismatch === 'subscription' ? other.subscription : item.subscription,
        item.invoice,
      ])).rejects.toMatchObject({ code: '23514', message: 'STRIPE_INVOICE_CHECKOUT_CONFLICT' })
      expect(await item.read()).toEqual(before)
    },
  )

  it('Å1 rechecks links on late invoice details without discarding a compatible partial invoice', async () => {
    const item = await invoiceCase()
    const { versionId } = await activePlanVersion('company_start')
    const db = getPool()
    await item.record(null)
    await db.query(`insert into billing_checkout_sessions(
      company_id,plan_version_id,checkout_kind,stripe_customer_id,stripe_subscription_id,
      stripe_invoice_id,status,amount_excl_vat,currency)
      values ($1,$2,'subscription',$3,$4,$5,'completed',100,'SEK')`,
    [item.companyId, versionId, item.customer, item.subscription, item.invoice])
    const conflict = { code: '23514', message: 'STRIPE_INVOICE_CHECKOUT_CONFLICT' }
    await expect(db.query('update stripe_invoice_records set stripe_subscription_id=$1 where stripe_invoice_id=$2',
      ['sub_' + randomUUID(), item.invoice])).rejects.toMatchObject(conflict)
    await item.record(item.subscription)
    await expect(db.query('update billing_checkout_sessions set stripe_customer_id=$1 where stripe_invoice_id=$2',
      ['cus_' + randomUUID(), item.invoice])).rejects.toMatchObject(conflict)
    expect(await item.read()).toMatchObject({ stripe_subscription_id: item.subscription, stripe_customer_id: item.customer })
  })

  async function knownSubscriptionInvoice() {
    const item = await invoiceCase()
    const { versionId } = await activePlanVersion('company_start')
    const saved = await getPool().query(`insert into company_subscriptions(
      company_id,plan_id,plan_version_id,status,external_provider,external_subscription_id)
      select $1,plan_id,id,'active','stripe',$2 from platform_plan_versions where id=$3`,
    [item.companyId, item.subscription, versionId])
    expect(saved.rowCount).toBe(1)
    return item
  }

  it.each([['open', 'paid'], ['paid', 'draft']])(
    'Å1 fills a missing customer on the same known subscription (%s then %s)', async (first, next) => {
      const item = await knownSubscriptionInvoice()
      await item.record(item.subscription, first, null)
      const initial = await item.read()
      expect(initial).toMatchObject({
        company_id: item.companyId, stripe_customer_id: null, stripe_subscription_id: item.subscription, status: first,
      })
      const other = await invoiceCase()
      await expect(item.record(item.subscription, 'void', other.customer)).rejects.toMatchObject({ code: '23514' })
      expect(await item.read()).toEqual(initial)

      await item.record(item.subscription, next, item.customer)
      await item.record(item.subscription, next, item.customer)
      expect(await item.read()).toEqual({
        company_id: item.companyId, stripe_customer_id: item.customer, stripe_subscription_id: item.subscription,
        status: 'paid', amount_excl_vat: 100, tax_amount: 25, amount_incl_vat: 125, invoice_pdf_url: 'paid.pdf',
      })
    },
  )

  it('Å1 rejects an unknown customer on the first invoice when the company has another billing profile', async () => {
    const item = await knownSubscriptionInvoice()
    await expect(item.record(item.subscription, 'open', 'cus_' + randomUUID())).rejects.toMatchObject({ code: '23514' })
    expect(await item.read()).toBeUndefined()
    await item.record(item.subscription)
    expect(await item.read()).toMatchObject({ stripe_customer_id: item.customer, status: 'paid' })
  })

  it('Å1 requires the same customer even when the subscription owner can be resolved', async () => {
    const item = await knownSubscriptionInvoice()
    const other = await invoiceCase()
    await item.record(null)
    const before = await item.read()
    await expect(item.record(item.subscription, 'void', null)).rejects.toMatchObject({ code: '23514' })
    await expect(item.record(item.subscription, 'void', other.customer)).rejects.toMatchObject({ code: '23514' })
    expect(await item.read()).toEqual(before)
    await item.record(item.subscription)
    expect((await item.read()).stripe_subscription_id).toBe(item.subscription)
  })

  it('shows why a paid subscription invoice needs retry if the company is not yet attached', async () => {
    const { companyId } = await seedCompany()
    const customer = 'cus_' + randomUUID()
    const subscription = 'sub_' + randomUUID()
    const invoice = 'in_' + randomUUID()
    const paidEventId = 'evt_' + randomUUID()
    const record = (status: 'paid' | 'open') => withServiceRole(client => client.query(
      "select stripe_record_invoice_event_v2($1,$2,$3,$4,$5,10000,2500,12500,'sek')",
      [status === 'paid' ? paidEventId : 'evt_' + randomUUID(), invoice, customer, subscription, status],
    ))
    const invoices = async () => (await getPool().query(
      'select company_id,stripe_subscription_id,status,amount_incl_vat::int from stripe_invoice_records where stripe_invoice_id=$1',
      [invoice],
    )).rows
    await record('paid')
    expect(await invoices()).toEqual([])
    await getPool().query(`insert into company_billing_profiles(company_id,stripe_customer_id) values ($1,$2)
      on conflict (company_id) do update set stripe_customer_id=excluded.stripe_customer_id`, [companyId, customer])
    await record('paid')
    await record('open')
    expect(await invoices()).toEqual([{
      company_id: companyId, stripe_subscription_id: subscription, status: 'paid', amount_incl_vat: 125,
    }])
  })
})
