-- Å1. A paid checkout may outlive the subscription situation that opened
-- it. Keep the receipt and flag conflicts without replacing the new plan.
-- pg-test: covered-by tests/pg/billing-late-base.pg.test.ts
begin;

alter table public.billing_checkout_sessions
  add column if not exists base_replacement_review boolean not null default false,
  add column if not exists reserved_base_ids uuid[];

create or replace function public.capture_superseded_subscriptions() returns trigger
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  candidate record;
  targets uuid[] := '{}';
  stripe_ids text[] := '{}';
begin
  if new.checkout_kind <> 'subscription' then return new; end if;
  if tg_op = 'INSERT' then
    -- NULL is reserved for links issued before this migration.
    new.reserved_base_ids := array(
      select cs.id from public.company_subscriptions cs
      where cs.company_id = new.company_id and cs.status in ('trialing','active','past_due','paused')
    );
    return new;
  end if;
  if old.status = 'completed' and old.completed_at is not null then
    -- A later asynchronous failure or unpaid completion must not reopen an
    -- already finalized receipt or make it eligible for another replacement.
    new.status := old.status;
    new.completed_at := old.completed_at;
    if old.payment_status in ('paid', 'no_payment_required') then
      new.payment_status := old.payment_status;
    end if;
    return new;
  end if;
  if new.status <> 'completed' then return new; end if;

  for candidate in
    select cs.id, cs.created_at, cs.external_provider, cs.external_subscription_id
    from public.company_subscriptions cs
    join public.platform_price_plans pp on pp.id = cs.plan_id
    join public.platform_products pr on pr.id = pp.product_id
    where cs.company_id = new.company_id and pr.product_type = 'subscription'
      and cs.status in ('trialing','active','past_due','paused')
    order by cs.id for update of cs
  loop
    -- Older links lack the reservation snapshot. Only an unambiguously
    -- earlier base can be eligible for those links.
    if not coalesce(candidate.id = any(old.reserved_base_ids), candidate.created_at < old.created_at)
        or (candidate.external_provider = 'stripe' and candidate.external_subscription_id = new.stripe_subscription_id) then
      new.base_replacement_review := true;
      new.superseded_stripe_ids := '{}';
      return new;
    end if;
    targets := array_append(targets, candidate.id);
    if candidate.external_provider = 'stripe' and candidate.external_subscription_id is not null then
      stripe_ids := array_append(stripe_ids, candidate.external_subscription_id);
    end if;
  end loop;
  -- Use the same locked set for local cancellation and the provider call.
  new.reserved_base_ids := targets;
  new.superseded_stripe_ids := stripe_ids;
  return new;
end;
$$;
revoke all on function public.capture_superseded_subscriptions() from public, anon, authenticated;
create or replace trigger reserve_base_subscriptions before insert on public.billing_checkout_sessions
  for each row when (new.checkout_kind = 'subscription')
  execute function public.capture_superseded_subscriptions();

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
  if v_checkout.status = 'completed' or v_checkout.base_replacement_review then return; end if;

  if v_checkout.checkout_kind = 'subscription' and p_payment_status in ('paid', 'no_payment_required') then
    if nullif(trim(p_stripe_subscription_id), '') is null then
      raise exception 'Stripe skickade inget abonnemangs-id för abonnemangsköpet.' using errcode = '23514';
    end if;
    -- Serialize two different sessions even when there is no previous
    -- subscription row to lock. Capture targets only after acquiring this lock.
    perform 1 from public.companies where id = v_checkout.company_id for no key update;
  end if;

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

  if v_checkout.base_replacement_review then
    -- The webhook stops before invoking the lifecycle RPC, so retain the
    -- payment here. Do not overwrite the current plan's billing profile.
    update public.billing_checkout_sessions set
      payment_status = p_payment_status, gross_paid_minor = coalesce(p_amount_total_minor, gross_paid_minor),
      last_stripe_event_id = p_stripe_event_id
    where id = v_checkout.id;
    insert into public.billing_events (company_id, event_type, source_table, source_id, amount_excl_vat, currency, metadata)
    values (v_checkout.company_id, 'stripe.checkout.base_replacement_review', 'billing_checkout_sessions', v_checkout.id,
      v_amount_excl, v_checkout.currency,
      jsonb_build_object('stripe_event_id', p_stripe_event_id, 'stripe_checkout_session_id', p_stripe_checkout_session_id,
        'stripe_subscription_id', p_stripe_subscription_id, 'stripe_invoice_id', p_stripe_invoice_id,
        'tax_amount', v_tax, 'amount_incl_vat', v_total));
    return;
  end if;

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
    update public.company_subscriptions cs
    set status = 'cancelled', cancelled_at = now(), current_period_end = coalesce(cs.current_period_end, now()), updated_at = now()
    from public.platform_price_plans pp join public.platform_products pr on pr.id = pp.product_id
    where cs.company_id = v_checkout.company_id and cs.id = any(v_checkout.reserved_base_ids)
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

create or replace function public.stripe_sync_subscription_v3(
  p_stripe_event_id text,
  p_event_created_at timestamptz,
  p_stripe_subscription_id text,
  p_stripe_customer_id text,
  p_stripe_status text,
  p_stripe_price_id text default null,
  p_current_period_start timestamptz default null,
  p_current_period_end timestamptz default null,
  p_cancel_at_period_end boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sub_id uuid;
  v_sub_last timestamptz;
  v_item_id uuid;
  v_item_last timestamptz;
begin
  perform public.require_service_role();

  select cs.id, cs.last_stripe_event_at into v_sub_id, v_sub_last
    from public.company_subscriptions cs
   where cs.external_provider = 'stripe' and cs.external_subscription_id = p_stripe_subscription_id
   for update;

  if v_sub_id is null then
    select csi.id, csi.last_stripe_event_at into v_item_id, v_item_last
      from public.company_subscription_items csi
     where csi.external_provider = 'stripe' and csi.external_subscription_item_id = p_stripe_subscription_id
     for update;
  end if;

  if v_sub_id is null and v_item_id is null then
    return jsonb_build_object('applied', false, 'reason', 'subscription_not_found');
  end if;

  -- A delayed update can still report active while a provider cancellation
  -- is pending. Never grant a second base from an already replaced contract.
  if v_sub_id is not null and p_stripe_status not in ('canceled', 'incomplete_expired', 'unpaid') and exists (
    select 1 from public.company_subscriptions cs
    join public.billing_checkout_sessions c on c.company_id = cs.company_id
    where cs.id = v_sub_id and cs.status in ('cancelled', 'expired')
      and c.checkout_kind = 'subscription' and c.status = 'completed'
      and not c.base_replacement_review and p_stripe_subscription_id = any(c.superseded_stripe_ids)
  ) then
    return jsonb_build_object('applied', false, 'reason', 'subscription_superseded');
  end if;

  if p_event_created_at is not null
     and coalesce(v_sub_last, v_item_last) is not null
     and coalesce(v_sub_last, v_item_last) > p_event_created_at then
    return jsonb_build_object('applied', false, 'reason', 'stale_event');
  end if;

  perform public.stripe_sync_subscription_v2(
    p_stripe_event_id, p_stripe_subscription_id, p_stripe_customer_id, p_stripe_status,
    p_stripe_price_id, p_current_period_start, p_current_period_end, p_cancel_at_period_end
  );

  if p_event_created_at is not null then
    if v_sub_id is not null then
      update public.company_subscriptions
         set last_stripe_event_at = greatest(coalesce(last_stripe_event_at, p_event_created_at), p_event_created_at)
       where id = v_sub_id;
    else
      update public.company_subscription_items
         set last_stripe_event_at = greatest(coalesce(last_stripe_event_at, p_event_created_at), p_event_created_at)
       where id = v_item_id;
    end if;
  end if;

  return jsonb_build_object('applied', true);
end;
$$;

revoke all on function public.stripe_sync_subscription_v3(text, timestamptz, text, text, text, text, timestamptz, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function public.stripe_sync_subscription_v3(text, timestamptz, text, text, text, text, timestamptz, timestamptz, boolean)
  to service_role;

notify pgrst, 'reload schema';
commit;
