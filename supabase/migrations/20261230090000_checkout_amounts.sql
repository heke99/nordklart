-- Å1 / KÖP-6. Check a settled payment against the reserved offer before
-- delivering a service. Preserve the existing terms for older sessions.
-- pg-test: covered-by tests/pg/checkout-amounts.pg.test.ts
begin;

create or replace function public.stripe_finalize_checkout_v2(
  p_stripe_event_id text,
  p_stripe_checkout_session_id text,
  p_stripe_customer_id text,
  p_stripe_subscription_id text default null,
  p_payment_status text default null,
  p_amount_subtotal_minor bigint default null,
  p_amount_tax_minor bigint default null,
  p_amount_total_minor bigint default null,
  p_currency text default null,
  p_stripe_invoice_id text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_checkout public.billing_checkout_sessions%rowtype;
  v_version public.platform_plan_versions%rowtype;
  v_plan public.platform_price_plans%rowtype;
  v_product public.platform_products%rowtype;
  v_subscription_id uuid;
  v_item_id uuid;
  v_amount_excl numeric(12,2);
  v_tax numeric(12,2);
  v_total numeric(12,2);
  v_quote jsonb;
  v_event jsonb;
  v_expected numeric;
  v_discount numeric;
  v_inclusive boolean;
begin
  perform public.require_service_role();
  select * into v_checkout from public.billing_checkout_sessions
  where stripe_checkout_session_id = p_stripe_checkout_session_id for update;
  if not found then raise exception 'Checkout-session saknas i Nordklart.' using errcode = 'P0002'; end if;

  if p_payment_status in ('paid', 'no_payment_required') then
    -- Check a second delivery before the completed-session fast path. It
    -- must not give the subsequent lifecycle RPC a different gross amount.
    if upper(p_currency) <> upper(v_checkout.currency)
       or p_amount_subtotal_minor < 0 or p_amount_tax_minor < 0 or p_amount_total_minor < 0
       or p_amount_total_minor <> p_amount_subtotal_minor::numeric + p_amount_tax_minor
       or (v_checkout.status = 'completed' and (
         p_amount_total_minor <> v_checkout.amount_incl_vat * 100
         or p_amount_tax_minor <> v_checkout.amount_tax * 100
         or p_amount_subtotal_minor <> v_checkout.amount_excl_vat * 100
       ))
    then raise exception 'CHECKOUT_AMOUNT_MISMATCH' using errcode = '23514'; end if;

    -- Older sessions do not record the trial actually offered. Never
    -- reconstruct it or the original price from a later catalogue.
    v_quote := v_checkout.metadata->'checkout_quote';
    if v_quote is not null then
      select payload #> '{data,object}' into v_event
      from public.stripe_webhook_events
      where stripe_event_id = p_stripe_event_id and company_id = v_checkout.company_id
        and event_type in ('checkout.session.completed','checkout.session.async_payment_succeeded');

      -- Stripe's subtotal is before discount and includes tax for inclusive
      -- prices. Only use the published rate to reconstruct that unit price.
      -- The actual tax is reported by Stripe Tax and may be zero.
      v_inclusive := v_quote->>'tax_behavior' = 'inclusive';
      v_expected := (v_quote->>'price_excl_vat')::numeric * 100;
      if v_inclusive then
        v_expected := v_expected + round(v_expected * (v_quote->>'vat_rate')::numeric / 100);
      end if;
      if v_checkout.checkout_kind = 'subscription' and (v_quote->>'trial_days')::integer > 0 then
        v_expected := 0;
      end if;
      v_discount := coalesce((v_event #>> '{total_details,amount_discount}')::numeric, 0);

      if v_event is null or v_event->>'id' is distinct from p_stripe_checkout_session_id
         or v_event->>'payment_status' is distinct from p_payment_status
         or upper(v_event->>'currency') is distinct from upper(v_checkout.currency)
         or upper(p_currency) is distinct from upper(v_checkout.currency)
         or nullif(trim(v_quote->>'stripe_price_id'), '') is null
         or v_expected is null or v_expected < 0
         or (v_quote->>'tax_behavior' in ('inclusive','exclusive')) is not true
         or (v_checkout.status <> 'completed'
             and (v_quote->>'price_excl_vat')::numeric is distinct from v_checkout.amount_excl_vat)
         or (v_event->>'amount_subtotal')::numeric is distinct from v_expected
         or v_discount < 0 or v_discount > v_expected or v_discount <> trunc(v_discount)
         or coalesce((v_event #>> '{total_details,amount_shipping}')::numeric, 0) <> 0
         or p_amount_subtotal_minor is null or p_amount_tax_minor is null or p_amount_total_minor is null
         or (v_event #>> '{total_details,amount_tax}')::numeric is distinct from p_amount_tax_minor
         or (v_event->>'amount_total')::numeric is distinct from p_amount_total_minor
         or p_amount_total_minor <> v_expected - v_discount + (case when v_inclusive then 0 else p_amount_tax_minor end)
         or (v_expected = v_discount and p_amount_total_minor <> 0)
         or (p_payment_status = 'no_payment_required' and p_amount_total_minor <> 0)
      then raise exception 'CHECKOUT_AMOUNT_MISMATCH' using errcode = '23514'; end if;
    end if;
  end if;
  if v_checkout.status = 'completed' then return; end if;

  v_amount_excl := coalesce(p_amount_subtotal_minor::numeric / 100, v_checkout.amount_excl_vat);
  v_tax := case when p_amount_tax_minor is null then null else p_amount_tax_minor::numeric / 100 end;
  v_total := coalesce(p_amount_total_minor::numeric / 100, v_amount_excl + coalesce(v_tax, 0));

  update public.billing_checkout_sessions set
    stripe_customer_id = coalesce(nullif(trim(p_stripe_customer_id), ''), stripe_customer_id),
    stripe_subscription_id = coalesce(nullif(trim(p_stripe_subscription_id), ''), stripe_subscription_id),
    stripe_invoice_id = coalesce(nullif(trim(p_stripe_invoice_id), ''), stripe_invoice_id),
    amount_excl_vat = v_amount_excl,
    amount_tax = v_tax,
    amount_incl_vat = v_total,
    status = case when coalesce(p_payment_status, '') in ('paid', 'no_payment_required') then 'completed' else 'open' end,
    completed_at = case when coalesce(p_payment_status, '') in ('paid', 'no_payment_required') then now() else null end,
    updated_at = now()
  where id = v_checkout.id returning * into v_checkout;

  if coalesce(p_payment_status, '') not in ('paid', 'no_payment_required') then return; end if;

  insert into public.company_billing_profiles (company_id, stripe_customer_id, metadata)
  values (v_checkout.company_id, nullif(trim(p_stripe_customer_id), ''), jsonb_build_object('last_checkout_event_id', p_stripe_event_id))
  on conflict (company_id) do update set
    stripe_customer_id = coalesce(excluded.stripe_customer_id, company_billing_profiles.stripe_customer_id),
    metadata = company_billing_profiles.metadata || excluded.metadata,
    updated_at = now();

  select pv.* into v_version from public.platform_plan_versions pv where pv.id = v_checkout.plan_version_id;
  select pp.* into v_plan from public.platform_price_plans pp where pp.id = v_version.plan_id;
  select pr.* into v_product from public.platform_products pr where pr.id = v_plan.product_id;
  if v_product.status <> 'active' or v_plan.status <> 'active' then
    raise exception 'Köpet avser en plan som inte längre är aktiv.' using errcode = '23514';
  end if;
  if v_product.code = 'year_end' and v_checkout.fiscal_period_id is null then
    raise exception 'Bokslutsköp måste vara kopplat till ett räkenskapsår.' using errcode = '23514';
  end if;

  if v_checkout.checkout_kind = 'subscription' then
    if nullif(trim(p_stripe_subscription_id), '') is null then
      raise exception 'Stripe skickade inget abonnemangs-id för abonnemangsköpet.' using errcode = '23514';
    end if;
    update public.company_subscriptions cs
    set status = 'cancelled', cancelled_at = now(), current_period_end = coalesce(cs.current_period_end, now()), updated_at = now()
    from public.platform_price_plans pp join public.platform_products pr on pr.id = pp.product_id
    where cs.company_id = v_checkout.company_id
      and cs.plan_id = pp.id and pr.product_type = 'subscription'
      and cs.status in ('trialing', 'active', 'past_due', 'paused');

    insert into public.company_subscriptions (
      company_id, plan_id, plan_version_id, status, starts_at, current_period_start,
      external_provider, external_subscription_id, created_by, price_snapshot, override_note, cancel_at_period_end
    ) values (
      v_checkout.company_id, v_version.plan_id, v_version.id, 'active', now(), now(),
      'stripe', trim(p_stripe_subscription_id), v_checkout.created_by,
      public.plan_version_snapshot(v_version.id), 'Stripe Checkout', false
    ) returning id into v_subscription_id;
  elsif v_checkout.checkout_kind = 'addon' then
    if nullif(trim(p_stripe_subscription_id), '') is null then
      raise exception 'Stripe skickade inget abonnemangs-id för tillägget.' using errcode = '23514';
    end if;
    if v_checkout.parent_subscription_id is null or not exists (
      select 1 from public.company_subscriptions cs where cs.id = v_checkout.parent_subscription_id and cs.company_id = v_checkout.company_id
    ) then raise exception 'Tillägget saknar ett giltigt basabonnemang.' using errcode = '23514'; end if;

    select id into v_item_id from public.company_subscription_items
    where subscription_id = v_checkout.parent_subscription_id and plan_version_id = v_version.id
      and item_type = 'addon' and external_provider = 'stripe'
      and external_subscription_item_id = trim(p_stripe_subscription_id) limit 1;
    if v_item_id is null then
      insert into public.company_subscription_items (
        subscription_id, company_id, plan_version_id, item_type, status, quantity,
        starts_at, current_period_start, external_provider, external_subscription_item_id,
        price_snapshot, metadata, created_by, cancel_at_period_end
      ) values (
        v_checkout.parent_subscription_id, v_checkout.company_id, v_version.id, 'addon', 'active', 1,
        now(), now(), 'stripe', trim(p_stripe_subscription_id), public.plan_version_snapshot(v_version.id),
        jsonb_build_object('created_via', 'stripe_checkout'), v_checkout.created_by, false
      ) returning id into v_item_id;
    end if;
  elsif v_checkout.checkout_kind = 'one_time' then
    insert into public.one_time_purchases (
      company_id, product_id, plan_version_id, purchase_type, status, fiscal_period_id,
      price_excl_vat, currency, paid_at, access_starts_at, permanent_access, price_snapshot,
      metadata, created_by
    ) values (
      v_checkout.company_id, v_product.id, v_version.id,
      case when v_product.code = 'year_end' then 'year_end' else 'custom' end,
      'paid', v_checkout.fiscal_period_id, v_amount_excl, v_version.currency,
      now(), now(), false, public.plan_version_snapshot(v_version.id),
      jsonb_build_object('created_via', 'stripe_checkout', 'stripe_checkout_session_id', p_stripe_checkout_session_id,
        'tax_amount', v_tax, 'amount_incl_vat', v_total), v_checkout.created_by
    ) on conflict (company_id, fiscal_period_id) where purchase_type = 'year_end'
      and status in ('pending_payment', 'paid', 'active', 'fulfilled') do nothing;
  else
    raise exception 'Okänd checkout-typ.' using errcode = '22023';
  end if;

  insert into public.billing_events (company_id, event_type, source_table, source_id, amount_excl_vat, currency, metadata)
  values (v_checkout.company_id, 'stripe.checkout.completed', 'billing_checkout_sessions', v_checkout.id,
    v_amount_excl, upper(coalesce(nullif(trim(p_currency), ''), v_checkout.currency)),
    jsonb_build_object('stripe_event_id', p_stripe_event_id, 'stripe_checkout_session_id', p_stripe_checkout_session_id,
      'stripe_invoice_id', p_stripe_invoice_id, 'tax_amount', v_tax, 'amount_incl_vat', v_total));
end;
$$;

revoke all on function public.stripe_finalize_checkout_v2(text,text,text,text,text,bigint,bigint,bigint,text,text) from public, anon, authenticated;
grant execute on function public.stripe_finalize_checkout_v2(text,text,text,text,text,bigint,bigint,bigint,text,text) to service_role;

CREATE OR REPLACE FUNCTION public.stripe_apply_one_time_purchase_event(
  p_stripe_event_id text,
  p_event_type text,
  p_event_created_at timestamptz,
  p_checkout_session_id text DEFAULT NULL,
  p_payment_intent_id text DEFAULT NULL,
  p_charge_id text DEFAULT NULL,
  p_refund_id text DEFAULT NULL,
  p_payment_status text DEFAULT NULL,
  p_gross_paid_minor bigint DEFAULT NULL,
  p_refunded_minor bigint DEFAULT NULL,
  p_currency text DEFAULT NULL,
  p_dispute_status text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_checkout public.billing_checkout_sessions%ROWTYPE;
  v_purchase public.one_time_purchases%ROWTYPE;
  v_existing_result jsonb;
  v_claimed_event boolean := false;
  v_is_stale boolean := false;
  v_full_refund boolean := false;
  v_dispute_reason text;
  v_restoring boolean;
  v_replacement_id uuid;
  v_previous_refund bigint := 0;
  v_refund_changed boolean := false;
  v_successful_refunds bigint := 0;
  v_effective_refunded bigint := 0;
  v_effective_gross bigint := 0;
  v_result jsonb;
BEGIN
  PERFORM public.require_service_role();
  IF nullif(trim(p_stripe_event_id), '') IS NULL OR nullif(trim(p_event_type), '') IS NULL THEN
    RAISE EXCEPTION 'Stripe event provenance is required.'
      USING ERRCODE = '22023', DETAIL = '{"code":"STRIPE_EVENT_INVALID"}';
  END IF;

  SELECT * INTO v_checkout FROM public.billing_checkout_sessions
  WHERE (p_checkout_session_id IS NOT NULL AND stripe_checkout_session_id = p_checkout_session_id)
     OR (p_payment_intent_id IS NOT NULL AND stripe_payment_intent_id = p_payment_intent_id)
     OR (p_charge_id IS NOT NULL AND stripe_charge_id = p_charge_id)
  ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

  IF FOUND THEN
    -- Check after taking the session lock, before touching its totals. A
    -- concurrent delivery may just have committed the original application.
    -- Unmatched events have no application and must remain retryable.
    SELECT result INTO v_existing_result
      FROM public.stripe_one_time_event_applications
      WHERE stripe_event_id = p_stripe_event_id;
    IF v_existing_result IS NOT NULL THEN
      RETURN v_existing_result;
    END IF;

    -- A charge snapshot describes the same payment. A larger amount or a
    -- different currency cannot raise the threshold for a full refund.
    IF v_checkout.checkout_kind = 'one_time' AND (
      p_gross_paid_minor < 0 OR p_refunded_minor < 0
      OR upper(p_currency) <> upper(v_checkout.currency)
      OR (v_checkout.gross_paid_minor > 0 AND p_event_type = 'charge.refunded'
          AND p_gross_paid_minor <> v_checkout.gross_paid_minor)
      OR (v_checkout.metadata ? 'checkout_quote' AND v_checkout.completed_at IS NOT NULL AND (
        p_gross_paid_minor <> v_checkout.amount_incl_vat * 100
        OR p_refunded_minor > v_checkout.amount_incl_vat * 100
        OR (p_currency IS NULL AND (p_gross_paid_minor IS NOT NULL OR p_refunded_minor IS NOT NULL))
      ))
    ) THEN RAISE EXCEPTION 'PURCHASE_AMOUNT_MISMATCH' USING ERRCODE = '23514'; END IF;

    v_is_stale := v_checkout.last_stripe_event_created_at IS NOT NULL
      AND p_event_created_at IS NOT NULL
      AND p_event_created_at < v_checkout.last_stripe_event_created_at;

    UPDATE public.billing_checkout_sessions SET
      stripe_payment_intent_id = coalesce(nullif(p_payment_intent_id, ''), stripe_payment_intent_id),
      stripe_charge_id = coalesce(nullif(p_charge_id, ''), stripe_charge_id),
      payment_status = CASE WHEN v_is_stale OR p_event_type NOT LIKE 'checkout.session.%' THEN payment_status ELSE coalesce(nullif(p_payment_status, ''), payment_status) END,
      gross_paid_minor = greatest(gross_paid_minor, coalesce(p_gross_paid_minor, 0)),
      refunded_minor = CASE
        WHEN p_refund_id IS NULL THEN greatest(refunded_minor, coalesce(p_refunded_minor, 0))
        ELSE refunded_minor
      END,
      status = CASE
        WHEN NOT v_is_stale AND p_event_type = 'checkout.session.async_payment_failed' THEN 'failed'
        WHEN NOT v_is_stale
          AND p_event_type IN ('checkout.session.async_payment_succeeded', 'checkout.session.completed')
          AND coalesce(p_payment_status, '') IN ('paid', 'no_payment_required') THEN 'completed'
        ELSE status END,
      last_stripe_event_id = CASE WHEN v_is_stale THEN last_stripe_event_id ELSE p_stripe_event_id END,
      last_stripe_event_created_at = CASE WHEN v_is_stale THEN last_stripe_event_created_at ELSE coalesce(p_event_created_at, now()) END,
      updated_at = now()
    WHERE id = v_checkout.id RETURNING * INTO v_checkout;
  END IF;

  SELECT * INTO v_purchase FROM public.one_time_purchases
  WHERE (p_checkout_session_id IS NOT NULL AND stripe_checkout_session_id = p_checkout_session_id)
     OR (p_payment_intent_id IS NOT NULL AND stripe_payment_intent_id = p_payment_intent_id)
     OR (p_charge_id IS NOT NULL AND stripe_charge_id = p_charge_id)
     OR (v_checkout.id IS NOT NULL AND v_checkout.checkout_kind = 'one_time'
         AND stripe_checkout_session_id IS NULL
         AND metadata->>'stripe_checkout_session_id' = v_checkout.stripe_checkout_session_id
         AND company_id = v_checkout.company_id
         AND fiscal_period_id IS NOT DISTINCT FROM v_checkout.fiscal_period_id
         AND purchase_type = 'year_end')
  ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('applied', false, 'reason', 'purchase_not_found');
  END IF;

  INSERT INTO public.stripe_one_time_event_applications
    (stripe_event_id, event_type, purchase_id, company_id, event_created_at)
  VALUES
    (p_stripe_event_id, p_event_type, v_purchase.id, v_purchase.company_id, coalesce(p_event_created_at, now()))
  ON CONFLICT (stripe_event_id) DO NOTHING
  RETURNING true INTO v_claimed_event;

  IF NOT coalesce(v_claimed_event, false) THEN
    SELECT result INTO v_existing_result
    FROM public.stripe_one_time_event_applications
    WHERE stripe_event_id = p_stripe_event_id;
    RETURN coalesce(v_existing_result, jsonb_build_object(
      'applied', false,
      'duplicate', true,
      'purchase_id', v_purchase.id
    ));
  END IF;

  IF p_refund_id IS NOT NULL AND p_refunded_minor IS NOT NULL THEN
    SELECT coalesce(sum(amount_minor) FILTER (WHERE status = 'succeeded'),0)
      INTO v_previous_refund FROM public.stripe_one_time_refunds WHERE purchase_id = v_purchase.id;
    INSERT INTO public.stripe_one_time_refunds
      (purchase_id, company_id, stripe_refund_id, stripe_charge_id, amount_minor, status, last_event_id, last_event_created_at)
    VALUES
      (v_purchase.id, v_purchase.company_id, p_refund_id, p_charge_id,
       greatest(p_refunded_minor, 0), coalesce(nullif(p_payment_status, ''), 'unknown'),
       p_stripe_event_id, coalesce(p_event_created_at, now()))
    ON CONFLICT (stripe_refund_id) DO UPDATE SET
      amount_minor = EXCLUDED.amount_minor,
      status = EXCLUDED.status,
      stripe_charge_id = coalesce(EXCLUDED.stripe_charge_id, public.stripe_one_time_refunds.stripe_charge_id),
      last_event_id = EXCLUDED.last_event_id,
      last_event_created_at = EXCLUDED.last_event_created_at,
      updated_at = now()
    -- Provider timestamps have second precision. A pending notification
    -- cannot undo success, or success undo failure, within the same second.
    WHERE public.stripe_one_time_refunds.purchase_id = EXCLUDED.purchase_id
      AND (EXCLUDED.last_event_created_at > public.stripe_one_time_refunds.last_event_created_at
        OR (EXCLUDED.last_event_created_at = public.stripe_one_time_refunds.last_event_created_at
          AND public.stripe_one_time_refunds.status NOT IN ('failed','canceled')
          AND (public.stripe_one_time_refunds.status <> 'succeeded' OR EXCLUDED.status IN ('failed','canceled'))));
    v_refund_changed := FOUND;
  END IF;

  SELECT coalesce(sum(amount_minor) FILTER (WHERE status = 'succeeded'), 0)
  INTO v_successful_refunds
  FROM public.stripe_one_time_refunds
  WHERE purchase_id = v_purchase.id;

  v_effective_refunded := greatest(
    -- A failed refund can reduce the previous sum. Keep any unrelated
    -- charge-level total until its own correction arrives.
    CASE WHEN v_refund_changed AND v_previous_refund = v_purchase.refunded_minor
      THEN 0 ELSE v_purchase.refunded_minor END,
    v_successful_refunds,
    -- A snapshot before a confirmed reversal may include the reversed
    -- amount. A failed attempt that never reduced the balance is unrelated.
    CASE WHEN p_event_type = 'charge.refunded' AND EXISTS (
      SELECT 1 FROM public.stripe_one_time_event_applications
      WHERE purchase_id = v_purchase.id AND event_created_at >= p_event_created_at
        AND result->>'refund_reversed' = 'true'
    ) THEN 0
      WHEN p_refund_id IS NULL THEN coalesce(p_refunded_minor, 0) ELSE 0 END
  );
  v_effective_gross := greatest(v_purchase.gross_paid_minor, coalesce(p_gross_paid_minor, 0));
  -- The second of two individually valid refunds can exceed the remaining
  -- balance. Roll back the complete application so it can be reconciled.
  IF p_gross_paid_minor < 0 OR p_refunded_minor < 0
     OR upper(p_currency) <> upper(v_purchase.currency)
     OR (v_effective_gross > 0 AND v_effective_refunded > v_effective_gross)
  THEN RAISE EXCEPTION 'PURCHASE_AMOUNT_MISMATCH' USING ERRCODE = '23514'; END IF;
  v_full_refund := v_effective_gross > 0 AND v_effective_refunded >= v_effective_gross;
  v_is_stale := v_purchase.last_stripe_event_created_at IS NOT NULL
    AND p_event_created_at IS NOT NULL
    AND p_event_created_at < v_purchase.last_stripe_event_created_at;

  -- A dispute has its own timeline. A refund or checkout delivery must
  -- neither reopen a decided dispute nor clear an unrelated revocation.
  v_dispute_reason := coalesce(v_purchase.metadata->>'stripe_dispute_reason',
    CASE WHEN v_purchase.revocation_reason IN ('stripe_dispute_open','stripe_dispute_lost')
         THEN v_purchase.revocation_reason END);
  IF p_event_type IN ('charge.dispute.created','charge.dispute.closed') AND NOT EXISTS (
    SELECT 1 FROM public.stripe_one_time_event_applications a
    WHERE a.purchase_id = v_purchase.id AND a.stripe_event_id <> p_stripe_event_id
      AND a.event_type IN ('charge.dispute.created','charge.dispute.closed')
      AND (a.event_created_at > p_event_created_at OR
          (a.event_created_at = p_event_created_at AND a.event_type = 'charge.dispute.closed'))
  ) THEN
    v_dispute_reason := CASE
      WHEN p_event_type = 'charge.dispute.created' THEN 'stripe_dispute_open'
      WHEN p_dispute_status IN ('won','warning_closed') THEN NULL
      ELSE 'stripe_dispute_lost' END;
  END IF;
  v_restoring := v_purchase.revocation_reason IN ('stripe_full_refund','stripe_dispute_open','stripe_dispute_lost')
    AND v_dispute_reason IS NULL AND NOT v_full_refund;

  -- The customer may have bought the same period again while access was
  -- revoked. Preserve that reservation or purchase, record the correction
  -- against the original charge and flag the resulting balance for review.
  IF v_restoring AND v_purchase.purchase_type = 'year_end'
      AND (v_purchase.permanent_access OR v_purchase.access_expires_at IS NULL OR v_purchase.access_expires_at > now()) THEN
    SELECT id INTO v_replacement_id
      FROM public.one_time_purchases
      WHERE company_id = v_purchase.company_id AND fiscal_period_id = v_purchase.fiscal_period_id
        AND id <> v_purchase.id AND purchase_type = 'year_end'
        AND status IN ('pending_payment','paid','active','fulfilled')
      FOR SHARE;
    IF v_replacement_id IS NOT NULL THEN
      v_restoring := false;
    END IF;
  END IF;

  UPDATE public.one_time_purchases SET
    stripe_checkout_session_id = coalesce(nullif(p_checkout_session_id, ''), stripe_checkout_session_id),
    stripe_payment_intent_id = coalesce(nullif(p_payment_intent_id, ''), stripe_payment_intent_id),
    stripe_charge_id = coalesce(nullif(p_charge_id, ''), stripe_charge_id),
    latest_refund_id = coalesce(nullif(p_refund_id, ''), latest_refund_id),
    gross_paid_minor = v_effective_gross,
    refunded_minor = v_effective_refunded,
    payment_status = CASE WHEN v_is_stale OR p_event_type NOT LIKE 'checkout.session.%' THEN payment_status ELSE coalesce(nullif(p_payment_status, ''), payment_status) END,
    status = CASE
      WHEN v_dispute_reason IS NOT NULL OR v_replacement_id IS NOT NULL THEN 'cancelled'
      WHEN v_full_refund THEN 'refunded'
      WHEN v_restoring AND NOT permanent_access AND access_expires_at <= now() THEN 'expired'
      WHEN v_restoring THEN CASE WHEN access_starts_at IS NOT NULL THEN 'active' ELSE 'paid' END
      ELSE status END,
    access_revoked_at = CASE
      WHEN v_dispute_reason IS NOT NULL OR v_full_refund OR v_replacement_id IS NOT NULL THEN coalesce(access_revoked_at, now())
      WHEN v_restoring THEN NULL ELSE access_revoked_at END,
    revocation_reason = CASE
      WHEN v_dispute_reason IS NOT NULL THEN v_dispute_reason
      WHEN v_full_refund THEN 'stripe_full_refund'
      WHEN v_replacement_id IS NOT NULL THEN 'stripe_repurchase_review'
      WHEN v_restoring THEN NULL ELSE revocation_reason END,
    metadata = metadata || CASE WHEN v_replacement_id IS NOT NULL
      THEN jsonb_build_object('stripe_replacement_purchase_id', v_replacement_id)
      ELSE '{}'::jsonb END || jsonb_build_object(
      'stripe_dispute_reason', v_dispute_reason,
      'stripe_partial_refund_policy', 'access_retained_until_full_refund',
      'last_stripe_event_type', p_event_type,
      'last_stripe_event_id', p_stripe_event_id,
      'last_stripe_currency', upper(coalesce(p_currency, currency))
    ),
    last_stripe_event_id = CASE WHEN v_is_stale THEN last_stripe_event_id ELSE p_stripe_event_id END,
    last_stripe_event_created_at = CASE WHEN v_is_stale THEN last_stripe_event_created_at ELSE coalesce(p_event_created_at, now()) END,
    updated_at = now()
  WHERE id = v_purchase.id RETURNING * INTO v_purchase;

  IF v_checkout.id IS NOT NULL THEN
    UPDATE public.billing_checkout_sessions
    SET refunded_minor = v_effective_refunded, updated_at = now()
    WHERE id = v_checkout.id;
  END IF;

  v_result := jsonb_build_object(
    'applied', true, 'purchase_id', v_purchase.id, 'company_id', v_purchase.company_id,
    'status', v_purchase.status, 'payment_status', v_purchase.payment_status,
    'gross_paid_minor', v_purchase.gross_paid_minor, 'refunded_minor', v_purchase.refunded_minor,
    'access_revoked_at', v_purchase.access_revoked_at, 'revocation_reason', v_purchase.revocation_reason,
    'stale_event', v_is_stale,
    'refund_reversed', v_refund_changed AND v_previous_refund > v_successful_refunds
  );

  UPDATE public.stripe_one_time_event_applications
  SET result = v_result
  WHERE stripe_event_id = p_stripe_event_id;

  INSERT INTO public.billing_events (company_id, event_type, source_table, source_id, currency, metadata)
  VALUES (v_purchase.company_id, p_event_type, 'one_time_purchases', v_purchase.id,
    upper(coalesce(p_currency, v_purchase.currency)), v_result || jsonb_build_object('stripe_event_id', p_stripe_event_id));
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.stripe_apply_one_time_purchase_event(text,text,timestamptz,text,text,text,text,text,bigint,bigint,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stripe_apply_one_time_purchase_event(text,text,timestamptz,text,text,text,text,text,bigint,bigint,text,text) TO service_role;
commit;
