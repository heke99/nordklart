-- One role ranking for both the company picker and individual lookups.
-- Avoid an extra pair of function calls for every company in the database.
-- The internal SQL function is invoker-only and can be inlined by PostgreSQL.
-- The two existing entry points retain their signatures and grants.
-- pg-test: tests/pg/accessible-company-list.pg.test.ts

create function public.resolve_company_access_for_user_set(
  p_user_id uuid,
  p_company_id uuid,
  p_all boolean
)
returns table (
  company_id uuid,
  access_source text,
  agency_id uuid,
  effective_role text,
  can_read boolean,
  can_write boolean,
  can_review boolean,
  can_manage_company boolean,
  can_manage_agency boolean,
  can_manage_platform boolean
)
language sql
stable
security invoker
as $$
  with candidates as (
    select
      scope.company_id,
      'platform'::text as access_source,
      null::uuid as agency_id,
      'platform_admin'::text as effective_role,
      null::text as membership_status,
      100 as role_rank
    from (
      -- A single lookup preserves the platform role even before company creation.
      select p_company_id as company_id where not p_all
      union all
      select c.id from public.companies c where p_all and c.archived_at is null
    ) scope
    where exists (
      select 1 from public.platform_roles pr
      where pr.user_id = p_user_id
        and pr.role = 'platform_admin'
        and pr.revoked_at is null
    )

    union all

    select
      cm.company_id,
      'direct'::text,
      null::uuid,
      case cm.role
        when 'owner' then 'company_owner'
        when 'admin' then 'company_admin'
        when 'accountant' then 'accountant'
        when 'auditor' then 'auditor'
        when 'viewer' then 'read_only'
        when 'member' then 'client_user'
        else 'read_only'
      end,
      cm.status,
      case cm.role when 'owner' then 90 when 'admin' then 80 when 'accountant' then 55 when 'member' then 50 when 'auditor' then 35 else 10 end
    from public.company_members cm
    where (p_all or cm.company_id = p_company_id)
      and cm.user_id = p_user_id
      and public.company_member_is_active(cm.status)

    union all

    select
      ac.company_id,
      'agency'::text,
      am.agency_id,
      -- The client agreed to a scope (agency_clients.access_level). A
      -- review or audit engagement never yields more than that role,
      -- whatever the staff member's role inside the agency.
      case
        when am.role not in ('agency_owner', 'agency_admin', 'accountant', 'payroll', 'reviewer') then 'read_only'
        when ac.access_level = 'audit' then 'auditor'
        when ac.access_level = 'review' then 'reviewer'
        else case am.role
          when 'agency_owner' then 'company_admin'
          when 'agency_admin' then 'company_admin'
          when 'accountant' then 'accountant'
          when 'payroll' then 'accountant'
          when 'reviewer' then 'reviewer'
        end
      end,
      'active'::text,
      case
        when am.role not in ('agency_owner', 'agency_admin', 'accountant', 'payroll', 'reviewer') then 10
        when ac.access_level = 'audit' then 35
        when ac.access_level = 'review' then 40
        else case am.role
          when 'agency_owner' then 75
          when 'agency_admin' then 70
          when 'accountant' then 60
          when 'payroll' then 55
          when 'reviewer' then 40
        end
      end
    from public.agency_clients ac
    join public.agency_members am on am.agency_id = ac.agency_id
    where (p_all or ac.company_id = p_company_id)
      and ac.status = 'active'
      and am.status = 'active'
      and am.user_id = p_user_id
  ), selected as (
    select distinct on (company_id) *
    from candidates
    order by company_id, role_rank desc, access_source asc, agency_id asc
  )
  select
    company_id,
    access_source,
    agency_id,
    effective_role,
    true as can_read,
    effective_role in ('platform_admin', 'company_owner', 'company_admin', 'accountant', 'client_user')
      and coalesce(membership_status, 'active') = 'active' as can_write,
    effective_role in ('platform_admin', 'company_owner', 'company_admin', 'accountant', 'reviewer', 'auditor')
      and coalesce(membership_status, 'active') = 'active' as can_review,
    -- Managing the company (members, invitations, access requests, agency
    -- links) belongs to the client's own owner/admin. Agency staff do the
    -- bookkeeping; they do not decide who else gets into the client.
    effective_role in ('platform_admin', 'company_owner', 'company_admin')
      and access_source <> 'agency'
      and coalesce(membership_status, 'active') = 'active' as can_manage_company,
    effective_role = 'platform_admin' or (access_source = 'agency' and effective_role = 'company_admin') as can_manage_agency,
    effective_role = 'platform_admin' as can_manage_platform
  from selected;
$$;

revoke all on function public.resolve_company_access_for_user_set(uuid, uuid, boolean)
  from public, anon, authenticated, service_role;

create or replace function public.resolve_company_access_for_user(
  p_user_id uuid,
  p_company_id uuid
)
returns table (
  company_id uuid,
  access_source text,
  agency_id uuid,
  effective_role text,
  can_read boolean,
  can_write boolean,
  can_review boolean,
  can_manage_company boolean,
  can_manage_agency boolean,
  can_manage_platform boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select * from public.resolve_company_access_for_user_set(p_user_id, p_company_id, false);
$$;

create or replace function public.list_accessible_companies()
returns table (
  company_id uuid,
  company_name text,
  org_number text,
  entity_type text,
  archived_at timestamptz,
  access_source text,
  agency_id uuid,
  effective_role text,
  can_read boolean,
  can_write boolean,
  can_review boolean,
  can_manage_company boolean,
  can_manage_agency boolean,
  can_manage_platform boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id,
    c.name,
    c.org_number,
    c.entity_type,
    c.archived_at,
    a.access_source,
    a.agency_id,
    a.effective_role,
    a.can_read,
    a.can_write,
    a.can_review,
    a.can_manage_company,
    a.can_manage_agency,
    a.can_manage_platform
  from public.companies c
  join public.resolve_company_access_for_user_set(auth.uid(), null, true) a on a.company_id = c.id
  where c.archived_at is null
  order by c.created_at asc, c.id asc;
$$;

notify pgrst, 'reload schema';
