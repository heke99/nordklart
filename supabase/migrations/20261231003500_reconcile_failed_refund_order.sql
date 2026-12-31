-- KÖP-6. A failed refund can arrive before both its original success and
-- the charge total that included it. Retain the proven success interval
-- on that same refund so the total can be corrected in either order.
-- pg-test: covered-by tests/pg/duplicate-checkout-refunds.pg.test.ts
begin;

-- A later update to an already failed refund is not a new reversal.
-- Leave historical failures unmarked. Their balances can already have
-- been corrected by the prior function, without per-refund evidence.
ALTER TABLE public.stripe_one_time_refunds
  ADD COLUMN IF NOT EXISTS failed_since timestamptz;

-- A repeated success can be newer than the charge snapshot and arrive
-- before the original success. Retain the reported total independently
-- of the corrected balance so later evidence is applied exactly once.
ALTER TABLE public.billing_checkout_sessions
  ADD COLUMN IF NOT EXISTS stripe_refund_snapshot_minor bigint;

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
  v_unpaid_completion boolean := p_event_type = 'checkout.session.completed'
    AND coalesce(p_payment_status, '') NOT IN ('paid', 'no_payment_required');
  v_full_refund boolean := false;
  v_dispute_reason text;
  v_restoring boolean;
  v_replacement_id uuid;
  v_previous_refund bigint := 0;
  v_unlinked_checkout_id uuid;
  v_previous_balance bigint;
  v_success_at timestamptz;
  v_late_reversal_at timestamptz;
  v_snapshot_at timestamptz;
  v_snapshot_reversed bigint;
  v_reversed boolean;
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

    v_is_stale := (v_checkout.last_stripe_event_created_at IS NOT NULL
      AND p_event_created_at IS NOT NULL
      AND p_event_created_at < v_checkout.last_stripe_event_created_at)
      OR (v_unpaid_completion AND coalesce(v_checkout.payment_status, '') IN ('paid', 'no_payment_required'));

    UPDATE public.billing_checkout_sessions SET
      stripe_payment_intent_id = coalesce(nullif(p_payment_intent_id, ''), stripe_payment_intent_id),
      stripe_charge_id = coalesce(nullif(p_charge_id, ''), stripe_charge_id),
      payment_status = CASE WHEN v_is_stale OR p_event_type NOT LIKE 'checkout.session.%' THEN payment_status ELSE coalesce(nullif(p_payment_status, ''), payment_status) END,
      gross_paid_minor = greatest(gross_paid_minor, coalesce(p_gross_paid_minor, 0)),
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
    IF v_checkout.id IS NULL OR v_checkout.checkout_kind <> 'one_time'
       OR v_checkout.completed_at IS NULL OR v_checkout.gross_paid_minor <= 0
       OR p_refunded_minor IS NULL
       OR (p_refund_id IS NULL AND p_event_type <> 'charge.refunded') THEN
      RETURN jsonb_build_object('applied', false, 'reason', 'purchase_not_found');
    END IF;
    -- This paid session has a refund but no entitlement of its own. Track
    -- the amount under the locked session, leaving the event retryable.
    v_unlinked_checkout_id := v_checkout.id;
  END IF;

  IF v_purchase.id IS NOT NULL THEN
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
  END IF;

  IF p_refund_id IS NOT NULL AND p_refunded_minor IS NOT NULL THEN
    SELECT coalesce(sum(amount_minor),0), max(coalesce(succeeded_since, last_event_created_at)) FILTER (WHERE stripe_refund_id = p_refund_id)
      INTO v_previous_refund, v_success_at FROM public.stripe_one_time_refunds
      WHERE (purchase_id = v_purchase.id OR checkout_id = v_unlinked_checkout_id) AND status = 'succeeded';
    INSERT INTO public.stripe_one_time_refunds
      (purchase_id, checkout_id, company_id, stripe_refund_id, stripe_charge_id, amount_minor, status,
       last_event_id, last_event_created_at, succeeded_since, failed_since)
    VALUES
      (v_purchase.id, v_unlinked_checkout_id, coalesce(v_purchase.company_id, v_checkout.company_id), p_refund_id, p_charge_id,
       greatest(p_refunded_minor, 0), coalesce(nullif(p_payment_status, ''), 'unknown'),
       p_stripe_event_id, coalesce(p_event_created_at, now()),
       CASE WHEN p_payment_status = 'succeeded' THEN coalesce(p_event_created_at, now()) END,
       CASE WHEN p_payment_status IN ('failed','canceled') THEN coalesce(p_event_created_at, now()) END)
    ON CONFLICT (stripe_refund_id) DO UPDATE SET
      amount_minor = EXCLUDED.amount_minor,
      status = EXCLUDED.status,
      stripe_charge_id = coalesce(EXCLUDED.stripe_charge_id, public.stripe_one_time_refunds.stripe_charge_id),
      -- A later update for the same success must still reject intervening
      -- stale notifications, but does not move the success past a snapshot.
      succeeded_since = CASE WHEN EXCLUDED.status IN ('succeeded','failed','canceled')
          AND public.stripe_one_time_refunds.status = 'succeeded'
          AND public.stripe_one_time_refunds.amount_minor = EXCLUDED.amount_minor
        THEN coalesce(public.stripe_one_time_refunds.succeeded_since, public.stripe_one_time_refunds.last_event_created_at)
        WHEN EXCLUDED.status IN ('failed','canceled') AND public.stripe_one_time_refunds.status IN ('failed','canceled')
          AND public.stripe_one_time_refunds.amount_minor = EXCLUDED.amount_minor
        THEN public.stripe_one_time_refunds.succeeded_since
        ELSE EXCLUDED.succeeded_since END,
      failed_since = CASE WHEN EXCLUDED.status IN ('failed','canceled')
          AND public.stripe_one_time_refunds.status IN ('failed','canceled')
          AND public.stripe_one_time_refunds.amount_minor = EXCLUDED.amount_minor
        THEN public.stripe_one_time_refunds.failed_since ELSE EXCLUDED.failed_since END,
      last_event_id = EXCLUDED.last_event_id,
      last_event_created_at = EXCLUDED.last_event_created_at,
      updated_at = now()
    -- Provider timestamps have second precision. A pending notification
    -- cannot undo success, or success undo failure, within the same second.
    WHERE public.stripe_one_time_refunds.purchase_id IS NOT DISTINCT FROM EXCLUDED.purchase_id
      AND public.stripe_one_time_refunds.checkout_id IS NOT DISTINCT FROM EXCLUDED.checkout_id
      AND (EXCLUDED.last_event_created_at > public.stripe_one_time_refunds.last_event_created_at
        OR (EXCLUDED.last_event_created_at = public.stripe_one_time_refunds.last_event_created_at
          AND public.stripe_one_time_refunds.status NOT IN ('failed','canceled')
          AND (public.stripe_one_time_refunds.status <> 'succeeded' OR EXCLUDED.status IN ('failed','canceled'))));
    v_refund_changed := FOUND;
    -- Creation can arrive after an update. Record only the earlier proof
    -- of the same success, without changing its current status or event.
    IF NOT v_refund_changed AND p_payment_status = 'succeeded' THEN
      UPDATE public.stripe_one_time_refunds SET succeeded_since = p_event_created_at, updated_at = now()
      WHERE stripe_refund_id = p_refund_id
        AND purchase_id IS NOT DISTINCT FROM v_purchase.id
        AND checkout_id IS NOT DISTINCT FROM v_unlinked_checkout_id
        AND status = 'succeeded' AND amount_minor = p_refunded_minor
        AND p_event_created_at < coalesce(succeeded_since, last_event_created_at);
      -- A terminal refund alone proves no reversal. The delayed success
      -- for this exact payment and amount provides the missing evidence.
      -- Mark it once even for extra payments without an application row.
      UPDATE public.stripe_one_time_refunds SET succeeded_since = p_event_created_at, updated_at = now()
      WHERE stripe_refund_id = p_refund_id
        AND purchase_id IS NOT DISTINCT FROM v_purchase.id
        AND checkout_id IS NOT DISTINCT FROM v_unlinked_checkout_id
        AND status IN ('failed','canceled') AND amount_minor = p_refunded_minor AND amount_minor > 0
        AND p_event_created_at <= failed_since
        AND (succeeded_since IS NULL OR (p_event_created_at < succeeded_since
          AND (v_checkout.stripe_refund_snapshot_at IS NULL OR v_checkout.stripe_refund_snapshot_at < succeeded_since)))
      RETURNING failed_since INTO v_late_reversal_at;
    END IF;
    IF NOT v_refund_changed AND EXISTS (
      SELECT 1 FROM public.stripe_one_time_refunds
      WHERE stripe_refund_id = p_refund_id AND (
        purchase_id IS DISTINCT FROM v_purchase.id OR checkout_id IS DISTINCT FROM v_unlinked_checkout_id
      )
    ) THEN RAISE EXCEPTION 'PURCHASE_REFUND_REFERENCE_CONFLICT' USING ERRCODE = '23514'; END IF;
  END IF;

  v_snapshot_at := CASE WHEN p_event_type = 'charge.refunded' THEN p_event_created_at
    ELSE v_checkout.stripe_refund_snapshot_at END;
  SELECT coalesce(sum(amount_minor) FILTER (WHERE status = 'succeeded'), 0),
    sum(amount_minor) FILTER (WHERE status IN ('failed','canceled')
      AND v_snapshot_at BETWEEN succeeded_since AND failed_since)
  INTO v_successful_refunds, v_snapshot_reversed
  FROM public.stripe_one_time_refunds
  WHERE purchase_id = v_purchase.id OR checkout_id = v_unlinked_checkout_id;

  v_previous_balance := coalesce(v_purchase.refunded_minor, v_checkout.refunded_minor);
  v_reversed := (v_refund_changed AND v_previous_refund > v_successful_refunds) OR v_late_reversal_at IS NOT NULL;
  v_effective_refunded := greatest(
    -- A charge snapshot can arrive before all its individual refunds. If
    -- it covered this successful refund, subtract just the reversal.
    CASE WHEN v_late_reversal_at IS NOT NULL THEN
      CASE WHEN v_checkout.stripe_refund_snapshot_at BETWEEN p_event_created_at AND v_late_reversal_at
        THEN coalesce(v_checkout.stripe_refund_snapshot_minor - v_snapshot_reversed,
          v_previous_balance - p_refunded_minor)
        ELSE v_previous_balance END
      WHEN v_reversed AND (v_previous_refund = v_previous_balance
        OR v_checkout.stripe_refund_snapshot_at >= v_success_at)
      THEN v_previous_balance - (v_previous_refund - v_successful_refunds)
      ELSE v_previous_balance END,
    v_successful_refunds,
    -- A snapshot before a confirmed reversal may include the reversed
    -- amount. A failed attempt that never reduced the balance is unrelated.
    CASE WHEN p_event_type = 'charge.refunded' AND v_snapshot_reversed IS NOT NULL
      THEN greatest(0, p_refunded_minor - v_snapshot_reversed)
      WHEN p_event_type = 'charge.refunded' AND (v_checkout.stripe_refund_reversed_at >= p_event_created_at OR EXISTS (
      SELECT 1 FROM public.stripe_one_time_event_applications
      WHERE purchase_id = v_purchase.id AND event_created_at >= p_event_created_at
        AND result->>'refund_reversed' = 'true'
    )) THEN 0
      WHEN p_refund_id IS NULL THEN coalesce(p_refunded_minor, 0) ELSE 0 END
  );
  v_effective_gross := greatest(coalesce(v_purchase.gross_paid_minor, v_checkout.gross_paid_minor), coalesce(p_gross_paid_minor, 0));
  -- The second of two individually valid refunds can exceed the remaining
  -- balance. Roll back the complete application so it can be reconciled.
  IF p_gross_paid_minor < 0 OR p_refunded_minor < 0
     OR upper(p_currency) <> upper(v_purchase.currency)
     OR (v_effective_gross > 0 AND v_effective_refunded > v_effective_gross)
  THEN RAISE EXCEPTION 'PURCHASE_AMOUNT_MISMATCH' USING ERRCODE = '23514'; END IF;
  IF v_checkout.id IS NOT NULL THEN
    UPDATE public.billing_checkout_sessions SET
      refunded_minor = v_effective_refunded,
      stripe_refund_snapshot_at = CASE WHEN p_event_type = 'charge.refunded' AND p_refunded_minor IS NOT NULL
        THEN greatest(stripe_refund_snapshot_at, p_event_created_at) ELSE stripe_refund_snapshot_at END,
      stripe_refund_snapshot_minor = CASE WHEN p_event_type = 'charge.refunded' AND p_refunded_minor IS NOT NULL
        AND p_event_created_at IS NOT NULL THEN
          CASE WHEN stripe_refund_snapshot_at IS NULL OR p_event_created_at > stripe_refund_snapshot_at
            THEN p_refunded_minor
            WHEN p_event_created_at = stripe_refund_snapshot_at THEN greatest(stripe_refund_snapshot_minor, p_refunded_minor)
            ELSE stripe_refund_snapshot_minor END
        ELSE stripe_refund_snapshot_minor END,
      stripe_refund_reversed_at = CASE WHEN v_reversed
        THEN greatest(stripe_refund_reversed_at, coalesce(v_late_reversal_at, p_event_created_at)) ELSE stripe_refund_reversed_at END,
      updated_at = now()
    WHERE id = v_checkout.id;
  END IF;
  IF v_unlinked_checkout_id IS NOT NULL THEN
    RETURN jsonb_build_object('applied', false, 'reason', 'purchase_not_found',
      'refunded_minor', v_effective_refunded, 'gross_paid_minor', v_effective_gross);
  END IF;
  v_full_refund := v_effective_gross > 0 AND v_effective_refunded >= v_effective_gross;
  v_is_stale := (v_purchase.last_stripe_event_created_at IS NOT NULL
    AND p_event_created_at IS NOT NULL
    AND p_event_created_at < v_purchase.last_stripe_event_created_at)
    OR (v_unpaid_completion AND coalesce(v_purchase.payment_status, '') IN ('paid', 'no_payment_required'));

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

  v_result := jsonb_build_object(
    'applied', true, 'purchase_id', v_purchase.id, 'company_id', v_purchase.company_id,
    'status', v_purchase.status, 'payment_status', v_purchase.payment_status,
    'gross_paid_minor', v_purchase.gross_paid_minor, 'refunded_minor', v_purchase.refunded_minor,
    'access_revoked_at', v_purchase.access_revoked_at, 'revocation_reason', v_purchase.revocation_reason,
    'stale_event', v_is_stale,
    'refund_reversed', v_reversed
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
NOTIFY pgrst, 'reload schema';
commit;
