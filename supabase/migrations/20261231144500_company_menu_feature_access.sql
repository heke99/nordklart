create or replace function public.company_menu_feature_access_catalog(
  p_company_id uuid,
  p_feature_codes text[]
)
returns table (
  feature_code text,
  feature_name text,
  category text,
  risk_level text,
  enabled boolean,
  reason text,
  source_type text,
  source_id uuid,
  expires_at timestamptz,
  limit_value numeric,
  limit_unit text
)
language plpgsql
stable
security invoker
set search_path = pg_catalog
as $$
declare
  v_is_service_role boolean := coalesce(auth.role(), '') = 'service_role';
begin
  if not v_is_service_role and not public.user_can_access_company_v2(p_company_id) then
    return;
  end if;

  return query
  select
    feature.code,
    feature.name,
    feature.category,
    feature.risk_level::text,
    access.allowed,
    access.reason,
    access.source_type,
    access.source_id,
    access.expires_at,
    access.limit_value,
    access.limit_unit
  from (
    select f.code, f.name, f.category, f.risk_level
    from public.platform_features f
    where f.code = any(p_feature_codes)
  ) feature
  cross join lateral public.company_feature_access(p_company_id, feature.code) access
  order by feature.category, feature.code;
end;
$$;

revoke all on function public.company_menu_feature_access_catalog(uuid, text[]) from public, anon;
grant execute on function public.company_menu_feature_access_catalog(uuid, text[]) to authenticated, service_role;

notify pgrst, 'reload schema';
