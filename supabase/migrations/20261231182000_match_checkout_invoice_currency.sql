-- pg-test: tests/pg/stripe-lifecycle-matrix.pg.test.ts
-- The first invoice and Checkout can arrive in either order. Compare only
-- records linked to the exact same invoice, never a later billing cycle.
create function public.check_checkout_invoice_currency()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  mismatch boolean;
begin
  -- Both webhook RPCs run at READ COMMITTED. Serialize the two independent
  -- inserts before reading the other table in a fresh statement snapshot.
  perform pg_advisory_xact_lock(hashtextextended('stripe-invoice:' || new.stripe_invoice_id, 0));
  if tg_table_name = 'billing_checkout_sessions' then
    select exists (
      select 1 from public.stripe_invoice_records i
      where i.stripe_invoice_id = new.stripe_invoice_id
        and upper(i.currency) is distinct from upper(new.currency)
    ) into mismatch;
  else
    select exists (
      select 1 from public.billing_checkout_sessions c
      where c.stripe_invoice_id = new.stripe_invoice_id
        and upper(c.currency) is distinct from upper(new.currency)
    ) into mismatch;
  end if;
  if mismatch then
    raise exception 'STRIPE_INVOICE_CHECKOUT_CURRENCY_CONFLICT' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.check_checkout_invoice_currency() from public, anon, authenticated;

create trigger check_checkout_invoice_currency
after insert or update of stripe_invoice_id, currency on public.billing_checkout_sessions
for each row when (new.stripe_invoice_id is not null)
execute function public.check_checkout_invoice_currency();

create trigger check_invoice_checkout_currency
after insert or update of stripe_invoice_id, currency on public.stripe_invoice_records
for each row when (new.stripe_invoice_id is not null)
execute function public.check_checkout_invoice_currency();
