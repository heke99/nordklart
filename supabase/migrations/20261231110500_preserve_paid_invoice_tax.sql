-- pg-test: tests/pg/stripe-lifecycle-matrix.pg.test.ts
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

  -- A second paid snapshot may omit both tax and net. Carry forward
  -- only a reconciled pair for this exact invoice and unchanged total.
  if old.status = 'paid' and new.status = 'paid'
     and new.company_id = old.company_id and new.stripe_invoice_id = old.stripe_invoice_id
     and new.currency = old.currency and new.amount_incl_vat = old.amount_incl_vat
     and old.amount_excl_vat + old.tax_amount = old.amount_incl_vat
     and new.amount_excl_vat is null and new.tax_amount is null then
    new.amount_excl_vat := old.amount_excl_vat;
    new.tax_amount := old.tax_amount;
  end if;
  return new;
end;
$$;
