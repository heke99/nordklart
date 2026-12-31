-- pg-test: tests/pg/agency-company-selection.pg.test.ts
-- The directory needs both the saved locale and the currently readable
-- selection. Never choose a default or write a preference in this query.
create function public.agency_company_selection()
returns table (user_id uuid, active_company_id uuid, locale text)
language sql stable security invoker
set search_path = ''
as $$
  select p.user_id, p.active_company_id, p.locale
    from public.user_preferences p
    cross join lateral public.resolve_company_access(p.active_company_id) a
   where p.user_id = (select auth.uid())
     and p.active_company_id is not null
     and a.company_id = p.active_company_id and a.can_read;
$$;

revoke all on function public.agency_company_selection() from public, anon;
grant execute on function public.agency_company_selection() to authenticated;
notify pgrst, 'reload schema';
