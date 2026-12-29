-- A lost create-session response can leave the reservation without Stripe's id.
-- Bind it only from an already verified delivery. Normal handlers own all
-- payment, entitlement and expiry transitions, including on retry.
CREATE FUNCTION public.stripe_recover_checkout_reference(p_stripe_event_id text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  session_data jsonb;
  meta jsonb;
  tenant uuid;
  reservation public.billing_checkout_sessions%ROWTYPE;
BEGIN
  PERFORM public.require_service_role();
  SELECT e.payload #> '{data,object}', e.company_id INTO session_data, tenant
    FROM public.stripe_webhook_events e
   WHERE e.stripe_event_id = p_stripe_event_id AND e.status = 'received'
     AND e.payload->>'id' = e.stripe_event_id AND e.payload->>'type' = e.event_type
     AND e.event_type IN ('checkout.session.expired', 'checkout.session.completed',
                          'checkout.session.async_payment_failed', 'checkout.session.async_payment_succeeded');
  meta := session_data->'metadata';
  IF tenant IS NULL OR meta->>'nordklart_company_id' IS DISTINCT FROM tenant::text
    OR nullif(session_data->>'id', '') IS NULL OR nullif(session_data->>'customer', '') IS NULL
    OR session_data->>'client_reference_id' IS DISTINCT FROM meta->>'nordklart_checkout_id'
  THEN RAISE EXCEPTION 'CHECKOUT_EVENT_MISMATCH'; END IF;

  SELECT * INTO reservation FROM public.billing_checkout_sessions
   WHERE company_id = tenant AND id = (meta->>'nordklart_checkout_id')::uuid FOR UPDATE;
  IF NOT FOUND OR reservation.plan_version_id::text IS DISTINCT FROM meta->>'nordklart_plan_version_id'
    OR reservation.checkout_kind IS DISTINCT FROM meta->>'nordklart_checkout_kind'
    OR reservation.fiscal_period_id::text IS DISTINCT FROM meta->>'nordklart_fiscal_period_id'
    OR (reservation.stripe_customer_id IS NOT NULL AND reservation.stripe_customer_id <> session_data->>'customer')
  THEN RAISE EXCEPTION 'CHECKOUT_RESERVATION_MISMATCH'; END IF;
  IF reservation.stripe_checkout_session_id = session_data->>'id' THEN RETURN; END IF;
  IF reservation.status <> 'created' OR reservation.stripe_checkout_session_id IS NOT NULL
    OR (reservation.stripe_customer_id IS NULL AND NOT EXISTS (
      SELECT 1 FROM public.company_billing_profiles WHERE company_id = tenant
        AND stripe_customer_id = session_data->>'customer'
    ))
  THEN RAISE EXCEPTION 'CHECKOUT_REFERENCE_CONFLICT'; END IF;

  UPDATE public.billing_checkout_sessions
     SET stripe_checkout_session_id = session_data->>'id', stripe_customer_id = session_data->>'customer',
         updated_at = now()
   WHERE company_id = tenant AND id = reservation.id;
END;
$$;
REVOKE ALL ON FUNCTION public.stripe_recover_checkout_reference(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.stripe_recover_checkout_reference(text) TO service_role;
