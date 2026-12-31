-- Count the visible active engagements in the same scan as the client rows.
-- The application filters on a single agency before paging this projection.
-- pg-test: tests/pg/agency-list-change.pg.test.ts
create view public.agency_active_directory_v
with (security_invoker = true) as
select agency_id, company_id, company_name, org_number, primary_accountant_name,
       bank_status, review_items_count, vat_status, year_end_status,
       next_deadline_at, has_overdue_invoice,
       count(*) over (partition by agency_id) as agency_total
from public.agency_client_overview_v
where agency_client_status = 'active';

revoke all on public.agency_active_directory_v from public, anon;
grant select on public.agency_active_directory_v to authenticated;
notify pgrst, 'reload schema';
