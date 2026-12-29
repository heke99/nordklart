-- A verified balance belongs to a specific pair of periods and an opening
-- voucher. Revoke that attestation in the same statement as a change.
create or replace function public.invalidate_opening_balance_verification() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (old.opening_balance_entry_id is not null and new.opening_balance_entry_id is null)
    or (old.previous_period_id is not null and new.previous_period_id is null)
    or (old.opening_balances_set and not new.opening_balances_set) then
    new.continuity_verified := null;
  end if;
  return new;
end $$;
revoke all on function public.invalidate_opening_balance_verification() from public,anon,authenticated;
create trigger invalidate_opening_balance_verification before update of opening_balance_entry_id,
  previous_period_id, opening_balances_set on public.fiscal_periods
for each row execute function public.invalidate_opening_balance_verification();

update public.fiscal_periods fp set continuity_verified=null
where fp.continuity_verified and fp.opening_balance_entry_id is null and not fp.opening_balances_set
  and exists(select from public.sie_import_entry_reversals r join public.journal_entries j
    on j.id=r.original_entry_id and j.company_id=r.company_id
    where r.company_id=fp.company_id and j.fiscal_period_id=fp.id and j.source_type='opening_balance');
