-- pg-test: tests/pg/agency-client-snapshot.pg.test.ts
-- The directory and the history use the same caller snapshot. A missing row
-- asks the app to use its paged path. Never return a truncated directory.
create function public.agency_client_snapshot()
returns table (agency_id uuid, clients jsonb, history jsonb)
language sql stable security invoker
set search_path = ''
as $$
  with memberships as materialized (
    select m.agency_id from public.agency_members m
    where m.user_id = (select auth.uid()) and m.status = 'active'
    limit 2
  ), selected as (
    select m.agency_id from memberships m
    where (select count(*) from memberships) = 1
  ), links as materialized (
    select h.id, h.agency_id, h.company_id, h.status, h.created_at, h.approved_at, h.ended_at
    from public.agency_clients h
    where h.agency_id = (select s.agency_id from selected s)
    limit 201
  ), directory as materialized (
    select d.agency_id, d.company_id, d.company_name, d.org_number, d.primary_accountant_name,
           d.bank_status, d.review_items_count, d.vat_status, d.year_end_status,
           d.next_deadline_at, d.has_overdue_invoice
    from public.agency_active_directory_v d
    where d.agency_id = (select s.agency_id from selected s)
      and (select count(*) from links) <= 200
    limit 201
  )
  select s.agency_id,
         coalesce((select jsonb_agg(d order by d.company_name, d.agency_id, d.company_id)
                   from directory d), '[]'::jsonb),
         coalesce((select jsonb_agg(h order by h.created_at desc, h.id)
                   from links h), '[]'::jsonb)
  from selected s
  where (select count(*) from links) <= 200
    and (select count(*) from directory) <= 200;
$$;

revoke all on function public.agency_client_snapshot() from public, anon;
grant execute on function public.agency_client_snapshot() to authenticated;
notify pgrst, 'reload schema';
