-- Capacity can be purchased repeatedly, but keep only one checkout link
-- for a given service at a time, just like the checkout API.
begin;

create or replace function public.reserve_checkout_feature() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  new.reserved_feature := null;
  if new.checkout_kind = 'addon' and new.status in ('created','open') then
    select case
      when p.code = 'bankgiro_addon_monthly' then 'addon_bankgiro_operations'
      else p.code
    end into strict new.reserved_feature
    from public.platform_plan_versions v
    join public.platform_price_plans p on p.id = v.plan_id
    where v.id = new.plan_version_id;
  end if;
  return new;
end;
$$;

-- Recompute remaining pending add-ons. The existing unique index will
-- abort the transaction if previously issued links need reconciliation.
update public.billing_checkout_sessions
set reserved_feature = null
where checkout_kind = 'addon' and status in ('created','open')
  and reserved_feature is null;

commit;
