-- One count per visible agency over all statuses, before range pagination.
-- pg-test: tests/pg/agency-history.pg.test.ts
create view public.agency_client_history_v
with (security_invoker = true) as
select id, agency_id, company_id, status, created_at, approved_at, ended_at,
       count(*) over (partition by agency_id) as agency_total
from public.agency_clients;

revoke all on public.agency_client_history_v from public, anon;
grant select on public.agency_client_history_v to authenticated;
notify pgrst, 'reload schema';
