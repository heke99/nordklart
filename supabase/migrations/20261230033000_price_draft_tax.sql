-- Å1. The admin RPC inserts drafts without specifying stripe_tax_behavior.
-- Snapshot the product setting when a new unbound draft is created.
-- Never reprice existing versions when a product is edited.
-- pg-test: covered-by tests/pg/price-version-tax.pg.test.ts
create function public.price_draft_tax_behavior() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  select product.stripe_tax_behavior into strict new.stripe_tax_behavior
    from public.platform_price_plans plan
    join public.platform_products product on product.id = plan.product_id
   where plan.id = new.plan_id;
  return new;
end;
$$;

revoke all on function public.price_draft_tax_behavior() from public, anon, authenticated;

create trigger price_draft_tax_behavior
  before insert on public.platform_plan_versions
  for each row when (new.status = 'draft' and new.stripe_price_id is null)
  execute function public.price_draft_tax_behavior();
