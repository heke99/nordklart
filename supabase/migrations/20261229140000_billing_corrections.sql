begin;
-- Capture the exact cancellation targets atomically with the paid checkout.
-- An event retry must never cancel a newer plan acquired after this checkout.
alter table public.billing_checkout_sessions add column superseded_stripe_ids text[] not null default '{}';
create function public.capture_superseded_subscriptions() returns trigger
language plpgsql security invoker set search_path = public, pg_temp
as $$
begin
  if new.checkout_kind = 'subscription' and new.status = 'completed' and old.status <> 'completed' then
    new.superseded_stripe_ids := array(
      select distinct external_subscription_id from public.company_subscriptions
      where company_id = new.company_id and external_provider = 'stripe'
        and external_subscription_id <> new.stripe_subscription_id
        and status in ('trialing','active','past_due','paused')
    );
  end if;
  return new;
end;
$$;
revoke all on function public.capture_superseded_subscriptions() from public, anon, authenticated;
create trigger capture_superseded_subscriptions before update of status on public.billing_checkout_sessions
  for each row execute function public.capture_superseded_subscriptions();

create or replace function public.stripe_invoice_status_forward_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- A settled invoice stays settled; later draft/open events are late copies.
  if old.status in ('paid', 'void', 'uncollectible')
     and new.status is distinct from old.status
     and coalesce(new.status, '') in ('', 'draft', 'open', 'finalized', 'created', 'updated') then
    return old;
  end if;
  return new;
end;
$$;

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
    WHERE EXCLUDED.last_event_created_at >= public.stripe_one_time_refunds.last_event_created_at
      AND public.stripe_one_time_refunds.purchase_id = EXCLUDED.purchase_id;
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
    CASE WHEN p_refund_id IS NULL THEN coalesce(p_refunded_minor, 0) ELSE 0 END
  );
  v_effective_gross := greatest(v_purchase.gross_paid_minor, coalesce(p_gross_paid_minor, 0));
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

  UPDATE public.one_time_purchases SET
    stripe_checkout_session_id = coalesce(nullif(p_checkout_session_id, ''), stripe_checkout_session_id),
    stripe_payment_intent_id = coalesce(nullif(p_payment_intent_id, ''), stripe_payment_intent_id),
    stripe_charge_id = coalesce(nullif(p_charge_id, ''), stripe_charge_id),
    latest_refund_id = coalesce(nullif(p_refund_id, ''), latest_refund_id),
    gross_paid_minor = v_effective_gross,
    refunded_minor = v_effective_refunded,
    payment_status = CASE WHEN v_is_stale OR p_event_type NOT LIKE 'checkout.session.%' THEN payment_status ELSE coalesce(nullif(p_payment_status, ''), payment_status) END,
    status = CASE
      WHEN v_dispute_reason IS NOT NULL THEN 'cancelled'
      WHEN v_full_refund THEN 'refunded'
      WHEN v_restoring AND NOT permanent_access AND access_expires_at <= now() THEN 'expired'
      WHEN v_restoring THEN CASE WHEN access_starts_at IS NOT NULL THEN 'active' ELSE 'paid' END
      ELSE status END,
    access_revoked_at = CASE
      WHEN v_dispute_reason IS NOT NULL OR v_full_refund THEN coalesce(access_revoked_at, now())
      WHEN v_restoring THEN NULL ELSE access_revoked_at END,
    revocation_reason = CASE
      WHEN v_dispute_reason IS NOT NULL THEN v_dispute_reason
      WHEN v_full_refund THEN 'stripe_full_refund'
      WHEN v_restoring THEN NULL ELSE revocation_reason END,
    metadata = metadata || jsonb_build_object(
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
    'stale_event', v_is_stale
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
notify pgrst, 'reload schema';
commit;
