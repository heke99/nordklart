-- pg-test: tests/pg/agency-client-context.pg.test.ts
-- One caller snapshot for the directory shell. A missing or unreadable
-- selection is handled by the existing default-company flow in the app.
create function public.agency_client_context(p_feature_codes text[])
returns table (workspace jsonb, actor jsonb, company jsonb, navigation jsonb)
language sql stable security invoker
set search_path = ''
as $$
  select to_jsonb(w), to_jsonb(u), to_jsonb(c), to_jsonb(n)
    from public.dashboard_workspace() w
    join public.dashboard_user_context() u on u.user_id = w.user_id
    join public.companies c on c.id = w.active_company_id
    join lateral public.agency_navigation(c.id, p_feature_codes) n on n.company_id = c.id
   where w.user_id = (select auth.uid())
     and w.company_access->>'company_id' = c.id::text
     and w.company_access->'can_read' = 'true'::jsonb
     and exists (
       select 1 from public.agency_members am
       where am.user_id = (select auth.uid()) and am.status = 'active'
     );
$$;

revoke all on function public.agency_client_context(text[]) from public, anon;
grant execute on function public.agency_client_context(text[]) to authenticated;
notify pgrst, 'reload schema';
