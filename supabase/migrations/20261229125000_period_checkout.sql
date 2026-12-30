begin;
-- Preserve the first reservation even when two plan versions are on sale.
create unique index billing_checkout_one_open_period
  on public.billing_checkout_sessions(company_id, fiscal_period_id)
  where checkout_kind = 'one_time' and fiscal_period_id is not null and status in ('created','open');

create function public.check_period_checkout() returns trigger
language plpgsql security invoker set search_path = public, pg_temp
as $$
begin
  if new.checkout_kind <> 'one_time' or new.fiscal_period_id is null
     or new.status not in ('created','open') then
    return new;
  end if;

  -- Recheck after the checkout insert acquired the unique index reservation.
  update public.one_time_purchases set status = 'expired', updated_at = now()
    where company_id = new.company_id and fiscal_period_id = new.fiscal_period_id
      and purchase_type = 'year_end' and status in ('paid','active','fulfilled')
      and not permanent_access and access_expires_at <= now();
  if exists (
    select 1 from public.one_time_purchases
      where company_id = new.company_id and fiscal_period_id = new.fiscal_period_id
        and purchase_type = 'year_end' and status in ('pending_payment','paid','active','fulfilled')
  ) then
    raise exception 'Existing year-end purchase' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke all on function public.check_period_checkout() from public, anon, authenticated;
create trigger check_period_checkout after insert on public.billing_checkout_sessions
  for each row execute function public.check_period_checkout();
commit;
