-- Only one payment link for a non-stackable feature per company.
-- Resolve the service from the actual plan, not mutable checkout metadata.
-- Old and new Bankgiro plans deliver the same service.
begin;

alter table public.billing_checkout_sessions add column reserved_feature text;

create function public.reserve_checkout_feature() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  new.reserved_feature := null;
  if new.checkout_kind = 'addon' and new.status in ('created','open') then
    select case
      when p.code in ('addon_bankgiro_operations','bankgiro_addon_monthly') then 'addon_bankgiro_operations'
      when p.code in ('addon_ai_automation','addon_api_webhooks') then p.code
    end into strict new.reserved_feature
    from public.platform_plan_versions v
    join public.platform_price_plans p on p.id = v.plan_id
    where v.id = new.plan_version_id;
  end if;
  return new;
end;
$$;

revoke all on function public.reserve_checkout_feature() from public, anon, authenticated;
create trigger reserve_checkout_feature
before insert or update of checkout_kind, plan_version_id, status, reserved_feature
on public.billing_checkout_sessions
for each row execute function public.reserve_checkout_feature();

-- Recompute only pending feature reservations. A collision stops and
-- rolls back the migration for manual reconciliation. Never pick a winner
-- among links already issued, or silently change their payment state.
update public.billing_checkout_sessions c
set reserved_feature = null
from public.platform_plan_versions v
join public.platform_price_plans p on p.id = v.plan_id
where c.plan_version_id = v.id and c.checkout_kind = 'addon'
  and c.status in ('created','open')
  and p.code in ('addon_bankgiro_operations','bankgiro_addon_monthly','addon_ai_automation','addon_api_webhooks');

create unique index billing_checkout_one_open_feature
  on public.billing_checkout_sessions(company_id, reserved_feature)
  where reserved_feature is not null;

notify pgrst, 'reload schema';
commit;
