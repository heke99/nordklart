-- User-scoped navigation data only. Keep the company resolver and all
-- authorization checks on the destination independent of these UI hints.
create function public.dashboard_user_context()
returns table (
  user_id uuid,
  full_name text,
  can_manage_platform boolean,
  team_id uuid,
  team jsonb
)
language sql stable security invoker
set search_path = ''
as $$
  select u.id, p.full_name::text,
         exists (
           select 1 from public.platform_roles r
           where r.user_id = u.id and r.revoked_at is null
             and r.role in ('platform_admin', 'platform_support', 'platform_auditor')
         ),
         m.team_id,
         case when t.id is not null then
           jsonb_build_object('id', t.id, 'name', t.name, 'created_by', t.created_by,
                              'created_at', t.created_at, 'updated_at', t.updated_at)
         end
    from (select auth.uid() as id) u
    left join public.profiles p on p.id = u.id
    left join lateral (
      select tm.team_id
        from public.team_members tm
       where tm.user_id = u.id
       order by tm.joined_at, tm.team_id
       limit 1
    ) m on true
    left join public.teams t on t.id = m.team_id
   where u.id is not null;
$$;

revoke all on function public.dashboard_user_context() from public, anon;
grant execute on function public.dashboard_user_context() to authenticated;
notify pgrst, 'reload schema';
