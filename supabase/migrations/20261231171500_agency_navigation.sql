-- pg-test: tests/pg/agency-navigation.pg.test.ts
-- The directory needs only the feature flags for navigation. Keep both
-- canonical resolvers and read purchases in the same caller snapshot.
create function public.agency_navigation(p_company_id uuid, p_feature_codes text[])
returns table (
  company_id uuid, settings jsonb, agent jsonb, unbooked bigint, pending bigint,
  features jsonb, purchases jsonb
)
language sql stable security invoker
set search_path = ''
as $$
  select summary.*,
    (select coalesce(jsonb_agg(jsonb_build_object(
        'feature_code', f.feature_code, 'enabled', f.enabled
      ) order by f.category, f.feature_code), '[]'::jsonb)
       from public.company_menu_feature_access_catalog(summary.company_id, p_feature_codes) f),
    (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'fiscal_period_id', p.fiscal_period_id,
        'permanent_access', p.permanent_access, 'access_starts_at', p.access_starts_at,
        'access_expires_at', p.access_expires_at, 'paid_at', p.paid_at,
        'access_revoked_at', p.access_revoked_at, 'status', p.status
      ) order by p.id), '[]'::jsonb)
       from public.one_time_purchases p
      where p.company_id = summary.company_id
        and p.purchase_type = 'year_end'
        and p.status in ('paid', 'active', 'fulfilled'))
  from public.agency_dashboard_summary(p_company_id) summary;
$$;

revoke all on function public.agency_navigation(uuid, text[]) from public, anon;
grant execute on function public.agency_navigation(uuid, text[]) to authenticated;
notify pgrst, 'reload schema';
