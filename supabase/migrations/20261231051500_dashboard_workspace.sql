-- Read the saved selection and its effective role in one statement. The
-- caller still resolves a default separately when the selection is absent
-- or no longer readable. Never update preferences during a dashboard read.
create function public.dashboard_workspace()
returns table (
  user_id uuid,
  active_company_id uuid,
  active_workspace_type text,
  active_agency_id uuid,
  company_access jsonb
)
language sql stable security invoker
set search_path = ''
as $$
  select p.user_id, p.active_company_id, p.active_workspace_type, p.active_agency_id,
         case when p.active_company_id is not null then
           (select to_jsonb(a) from public.resolve_company_access(p.active_company_id) a)
         end
    from public.user_preferences p
   where p.user_id = (select auth.uid());
$$;

revoke all on function public.dashboard_workspace() from public, anon;
grant execute on function public.dashboard_workspace() to authenticated;
notify pgrst, 'reload schema';
