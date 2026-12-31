-- Read only the active company's navigation data in the caller's snapshot.
-- Match the two badge predicates in lib/worklist/categories.ts. Retain RLS
-- for settings, identity and counts, including the absence of optional rows.
create function public.agency_dashboard_summary(p_company_id uuid)
returns table (
  company_id uuid,
  settings jsonb,
  agent jsonb,
  unbooked bigint,
  pending bigint
)
language sql stable security invoker
set search_path = ''
as $$
  select access.company_id,
         (select jsonb_build_object('company_name', s.company_name,
                                    'is_sandbox', s.is_sandbox,
                                    'ore_rounding', s.ore_rounding)
            from public.company_settings s
           where s.company_id = access.company_id),
         (select jsonb_build_object('display_name', a.display_name,
                                    'avatar_id', a.avatar_id,
                                    'verified_at', a.verified_at)
            from public.agent_profiles a
           where a.company_id = access.company_id),
         (select count(*) from public.transactions t
           where t.company_id = access.company_id
             and t.is_business is null and t.is_ignored = false),
         (select count(*) from public.pending_operations o
           where o.company_id = access.company_id and o.status = 'pending')
    from public.resolve_company_access(p_company_id) access
   where access.company_id = p_company_id and access.can_read;
$$;

revoke all on function public.agency_dashboard_summary(uuid) from public, anon;
grant execute on function public.agency_dashboard_summary(uuid) to authenticated;
notify pgrst, 'reload schema';
