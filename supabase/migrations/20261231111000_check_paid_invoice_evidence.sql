-- Do not replace paid evidence with a different currency, paid amount
-- or tax allocation. Compare under the ON CONFLICT row lock.
-- pg-test: tests/pg/stripe-lifecycle-matrix.pg.test.ts

create or replace function public.stripe_record_invoice_event_v2(
  p_stripe_event_id text,
  p_stripe_invoice_id text,
  p_stripe_customer_id text,
  p_stripe_subscription_id text default null,
  p_invoice_status text default null,
  p_amount_subtotal_minor bigint default null,
  p_amount_tax_minor bigint default null,
  p_amount_total_minor bigint default null,
  p_currency text default null,
  p_hosted_invoice_url text default null,
  p_invoice_pdf_url text default null,
  p_invoice_date timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_customer text := nullif(trim(p_stripe_customer_id), '');
  v_subscription text := nullif(trim(p_stripe_subscription_id), '');
  v_profile_company uuid;
  v_owners uuid[];
  v_company_id uuid;
  v_saved_subscription text;
  v_saved_customer text;
begin
  perform public.require_service_role();
  if p_amount_subtotal_minor::numeric + p_amount_tax_minor <> p_amount_total_minor then
    raise exception 'STRIPE_INVOICE_AMOUNTS_UNRESOLVED' using errcode = '23514';
  end if;
  -- The billing profile is unique per Stripe customer. It can be linked
  -- before the subscription or its add-on has been activated by Checkout.
  select company_id into v_profile_company
  from public.company_billing_profiles where stripe_customer_id = v_customer;

  if v_subscription is not null then
    select array_agg(distinct linked.company_id) into v_owners from (
      select company_id from public.company_subscriptions
      where external_provider = 'stripe' and external_subscription_id = v_subscription
      union all
      select company_id from public.company_subscription_items
      where external_provider = 'stripe' and item_type = 'addon'
        and external_subscription_item_id = v_subscription
    ) linked;
    if cardinality(v_owners) > 1 or (v_profile_company is not null and v_owners[1] <> v_profile_company) then
      raise exception 'STRIPE_INVOICE_OWNER_CONFLICT' using errcode = '23514';
    end if;
  end if;
  v_company_id := coalesce(v_profile_company, v_owners[1]);
  if v_company_id is null then return; end if;

  -- A subscription match alone must not introduce a different customer
  -- when the billing profile already names the company's Stripe customer.
  if v_customer is not null and v_profile_company is null and exists (
    select 1 from public.company_billing_profiles
    where company_id = v_company_id and stripe_customer_id is not null
      and stripe_customer_id <> v_customer
  ) then
    raise exception 'STRIPE_INVOICE_CUSTOMER_CONFLICT' using errcode = '23514';
  end if;

  if v_subscription is not null and exists (
    select 1 from public.billing_checkout_sessions c
    where c.stripe_invoice_id = p_stripe_invoice_id and (
      c.checkout_kind = 'one_time' or c.company_id <> v_company_id
      or c.stripe_customer_id <> v_customer or c.stripe_subscription_id <> v_subscription
    )
  ) then
    raise exception 'STRIPE_INVOICE_CHECKOUT_CONFLICT' using errcode = '23514';
  end if;

  insert into public.stripe_invoice_records (
    company_id, stripe_invoice_id, stripe_customer_id, stripe_subscription_id, status, currency,
    amount_excl_vat, tax_amount, amount_incl_vat, hosted_invoice_url, invoice_pdf_url, invoice_date, metadata
  ) values (
    v_company_id, p_stripe_invoice_id, v_customer, v_subscription,
    nullif(trim(p_invoice_status), ''), upper(coalesce(nullif(trim(p_currency), ''), 'SEK')),
    case when p_amount_subtotal_minor is null then null else p_amount_subtotal_minor::numeric / 100 end,
    case when p_amount_tax_minor is null then null else p_amount_tax_minor::numeric / 100 end,
    case when p_amount_total_minor is null then null else p_amount_total_minor::numeric / 100 end,
    nullif(trim(p_hosted_invoice_url), ''), nullif(trim(p_invoice_pdf_url), ''), p_invoice_date,
    jsonb_build_object('last_stripe_event_id', p_stripe_event_id)
  ) on conflict (stripe_invoice_id) do update set
    status = excluded.status,
    amount_excl_vat = case when stripe_invoice_records.status = 'paid' and excluded.status = 'paid'
      then coalesce(excluded.amount_excl_vat, stripe_invoice_records.amount_excl_vat) else excluded.amount_excl_vat end,
    tax_amount = case when stripe_invoice_records.status = 'paid' and excluded.status = 'paid'
      then coalesce(excluded.tax_amount, stripe_invoice_records.tax_amount) else excluded.tax_amount end,
    amount_incl_vat = case when stripe_invoice_records.status = 'paid' and excluded.status = 'paid'
      then coalesce(excluded.amount_incl_vat, stripe_invoice_records.amount_incl_vat) else excluded.amount_incl_vat end,
    hosted_invoice_url = case when stripe_invoice_records.status = 'paid' and excluded.status = 'paid'
      then coalesce(excluded.hosted_invoice_url, stripe_invoice_records.hosted_invoice_url) else excluded.hosted_invoice_url end,
    invoice_pdf_url = case when stripe_invoice_records.status = 'paid' and excluded.status = 'paid'
      then coalesce(excluded.invoice_pdf_url, stripe_invoice_records.invoice_pdf_url) else excluded.invoice_pdf_url end,
    invoice_date = case when stripe_invoice_records.status = 'paid' and excluded.status = 'paid'
      then coalesce(excluded.invoice_date, stripe_invoice_records.invoice_date) else excluded.invoice_date end,
    metadata = stripe_invoice_records.metadata || excluded.metadata, updated_at = now()
  where stripe_invoice_records.company_id = excluded.company_id
    and stripe_invoice_records.currency = excluded.currency
    and (stripe_invoice_records.status is distinct from 'paid' or excluded.status is distinct from 'paid'
      or (
        (stripe_invoice_records.amount_incl_vat is null or excluded.amount_incl_vat is null
          or stripe_invoice_records.amount_incl_vat = excluded.amount_incl_vat)
        and (stripe_invoice_records.amount_excl_vat is null or excluded.amount_excl_vat is null
          or stripe_invoice_records.amount_excl_vat = excluded.amount_excl_vat)
        and (stripe_invoice_records.tax_amount is null or excluded.tax_amount is null
          or stripe_invoice_records.tax_amount = excluded.tax_amount)
        and (coalesce(excluded.amount_excl_vat, stripe_invoice_records.amount_excl_vat)
             + coalesce(excluded.tax_amount, stripe_invoice_records.tax_amount)
             <> coalesce(excluded.amount_incl_vat, stripe_invoice_records.amount_incl_vat)) is not true
      ))
    and (stripe_invoice_records.stripe_subscription_id is null or excluded.stripe_subscription_id is null
      or stripe_invoice_records.stripe_subscription_id = excluded.stripe_subscription_id)
    and (stripe_invoice_records.stripe_customer_id is not distinct from excluded.stripe_customer_id
      or (excluded.stripe_customer_id is null and stripe_invoice_records.stripe_subscription_id = excluded.stripe_subscription_id)
      or (stripe_invoice_records.stripe_customer_id is null
        and excluded.stripe_customer_id is not null
        and stripe_invoice_records.stripe_subscription_id = excluded.stripe_subscription_id
        and v_profile_company = excluded.company_id))
  returning stripe_subscription_id, stripe_customer_id into v_saved_subscription, v_saved_customer;

  -- ON CONFLICT has locked this exact invoice. A rejected identity match
  -- must not create a billing event for another company.
  if not found then
    raise exception 'STRIPE_INVOICE_REFERENCE_CONFLICT' using errcode = '23514';
  end if;
  -- The forward-only trigger may have preserved the old paid row. Update
  -- just its missing identity while the upsert still holds the row lock.
  if v_saved_customer is null and v_customer is not null then
    update public.stripe_invoice_records
    set stripe_customer_id = v_customer, updated_at = now()
    where stripe_invoice_id = p_stripe_invoice_id and stripe_customer_id is null
      and stripe_subscription_id = v_subscription
      and company_id = v_company_id and company_id = v_profile_company;
    if not found then
      raise exception 'STRIPE_INVOICE_CUSTOMER_UNCONFIRMED' using errcode = '23514';
    end if;
  end if;
  if v_saved_subscription is null and v_subscription is not null then
    -- A stale draft/open notification returns OLD from the status trigger.
    -- Update only the missing reference, preserving settled amounts and PDF.
    if v_customer is null or v_profile_company is distinct from v_company_id then
      raise exception 'STRIPE_INVOICE_CUSTOMER_UNCONFIRMED' using errcode = '23514';
    end if;
    update public.stripe_invoice_records
    set stripe_subscription_id = v_subscription, updated_at = now()
    where stripe_invoice_id = p_stripe_invoice_id and stripe_customer_id = v_customer
      and company_id = v_company_id and stripe_subscription_id is null;
    if not found then
      raise exception 'STRIPE_INVOICE_REFERENCE_CONFLICT' using errcode = '23514';
    end if;
  end if;

  insert into public.billing_events (company_id, event_type, source_table, source_id, amount_excl_vat, currency, metadata)
  values (v_company_id, 'stripe.invoice.' || coalesce(nullif(trim(p_invoice_status), ''), 'updated'), 'stripe_invoice_records', null,
    case when p_amount_subtotal_minor is null then null else p_amount_subtotal_minor::numeric / 100 end,
    upper(coalesce(nullif(trim(p_currency), ''), 'SEK')),
    jsonb_build_object('stripe_event_id', p_stripe_event_id, 'stripe_invoice_id', p_stripe_invoice_id,
      'stripe_subscription_id', p_stripe_subscription_id,
      'tax_amount', case when p_amount_tax_minor is null then null else p_amount_tax_minor::numeric / 100 end,
      'amount_incl_vat', case when p_amount_total_minor is null then null else p_amount_total_minor::numeric / 100 end));
end; $$;

revoke all on function public.stripe_record_invoice_event_v2(text,text,text,text,text,bigint,bigint,bigint,text,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.stripe_record_invoice_event_v2(text,text,text,text,text,bigint,bigint,bigint,text,text,text,timestamptz) to service_role;
