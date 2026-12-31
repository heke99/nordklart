-- pg-test: tests/pg/stripe-lifecycle-matrix.pg.test.ts
-- pg-test: tests/pg/stripe-checkout-activation.pg.test.ts
-- Extend the currency check under the same per-invoice lock. An invoice
-- can precede Checkout, and a later notification can supply missing IDs.
create or replace function public.check_checkout_invoice_currency()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  currency_conflict boolean;
  link_conflict boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('stripe-invoice:' || new.stripe_invoice_id, 0));

  -- AFTER triggers see the stored rows. Missing links may be completed
  -- later, but known links must agree in both delivery orders.
  select bool_or(upper(i.currency) is distinct from upper(c.currency)),
         bool_or(i.company_id <> c.company_id
              or i.stripe_customer_id <> c.stripe_customer_id
              or i.stripe_subscription_id <> c.stripe_subscription_id
              or (c.checkout_kind = 'one_time' and i.stripe_subscription_id is not null))
    into currency_conflict, link_conflict
    from public.stripe_invoice_records i
    join public.billing_checkout_sessions c on c.stripe_invoice_id = i.stripe_invoice_id
   where i.stripe_invoice_id = new.stripe_invoice_id;

  if currency_conflict then
    raise exception 'STRIPE_INVOICE_CHECKOUT_CURRENCY_CONFLICT' using errcode = '23514';
  end if;
  if link_conflict then
    raise exception 'STRIPE_INVOICE_CHECKOUT_CONFLICT' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace trigger check_checkout_invoice_currency
after insert or update of stripe_invoice_id, currency, company_id, stripe_customer_id, stripe_subscription_id, checkout_kind
on public.billing_checkout_sessions
for each row when (new.stripe_invoice_id is not null)
execute function public.check_checkout_invoice_currency();

create or replace trigger check_invoice_checkout_currency
after insert or update of stripe_invoice_id, currency, company_id, stripe_customer_id, stripe_subscription_id
on public.stripe_invoice_records
for each row when (new.stripe_invoice_id is not null)
execute function public.check_checkout_invoice_currency();
