-- pg-test: tests/pg/agency-list-change.pg.test.ts
-- An active member can read their own membership under agency_members_select.
-- Compute only this user's active agencies once per predicate. Compare each
-- engagement with that set, keeping the direct access checks row-specific.
alter policy agency_clients_select on public.agency_clients
using (
  (select public.is_platform_admin())
  or agency_id in (
    select am.agency_id from public.agency_members am
    where am.user_id = (select auth.uid()) and am.status = 'active'
  )
  or exists (
    select 1 from public.company_members cm
    where cm.company_id = agency_clients.company_id
      and cm.user_id = (select auth.uid())
      and cm.role in ('owner', 'admin')
  )
);

create or replace view public.agency_client_overview_v
with (security_invoker = true)
as
select
  ac.agency_id,
  ac.company_id,
  c.name as company_name,
  c.org_number,
  ac.status as agency_client_status,
  ac.primary_accountant_id,
  p.full_name as primary_accountant_name,
  coalesce(s.bank_status, case when exists (select 1 from public.bank_connections bc where bc.company_id = ac.company_id and bc.status = 'active') then 'connected' else 'not_connected' end) as bank_status,
  coalesce(s.review_items_count, (select count(*)::integer from public.review_queue_items rqi where rqi.company_id = ac.company_id and rqi.status in ('open','in_review'))) as review_items_count,
  coalesce(s.vat_status, 'unknown') as vat_status,
  coalesce(s.year_end_status, (select coalesce(max(yep.status), 'not_started') from public.year_end_projects yep where yep.company_id = ac.company_id)) as year_end_status,
  coalesce(s.invoice_status, case when exists (select 1 from public.invoices i where i.company_id = ac.company_id and i.status = 'overdue') then 'overdue' when exists (select 1 from public.invoices i where i.company_id = ac.company_id and i.status = 'sent') then 'unpaid' else 'ok' end) as invoice_status,
  coalesce(s.supplier_invoice_status, case when exists (select 1 from public.supplier_invoices si where si.company_id = ac.company_id and si.status = 'overdue') then 'overdue' when exists (select 1 from public.supplier_invoices si where si.company_id = ac.company_id and si.status in ('registered','approved','partially_paid')) then 'unpaid' else 'ok' end) as supplier_invoice_status,
  coalesce(s.bankgiro_status, (select coalesce(max(ba.status), 'not_requested') from public.bankgiro_applications ba where ba.company_id = ac.company_id)) as bankgiro_status,
  coalesce(s.next_deadline_at, (select min(d.due_date) from public.deadlines d where d.company_id = ac.company_id and d.is_completed = false)) as next_deadline_at,
  (
    coalesce(s.invoice_status = 'overdue', exists (
      select 1 from public.invoices i where i.company_id = ac.company_id and i.status = 'overdue'
    )) or
    coalesce(s.supplier_invoice_status = 'overdue', exists (
      select 1 from public.supplier_invoices si where si.company_id = ac.company_id and si.status = 'overdue'
    ))
  ) as has_overdue_invoice
from public.agency_clients ac
join public.companies c on c.id = ac.company_id
left join public.profiles p on p.id = ac.primary_accountant_id
left join lateral (
  select *
  from public.agency_client_status_snapshots s1
  where s1.agency_id = ac.agency_id and s1.company_id = ac.company_id
  order by s1.snapshot_date desc, s1.created_at desc
  limit 1
) s on true
where (select public.is_platform_admin())
  or ac.agency_id in (
    select am.agency_id from public.agency_members am
    where am.user_id = (select auth.uid()) and am.status = 'active'
  )
  or public.user_can_access_company_v2(ac.company_id);
