-- The dashboard needs presence, not totals or row contents. Keep the
-- existing company scope, filters and caller's row policies in one snapshot.
-- pg-test: tests/pg/dashboard-activity.pg.test.ts
create function public.dashboard_activity(p_company_id uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'customers', exists (select 1 from public.customers where company_id = p_company_id),
    'invoices', exists (select 1 from public.invoices where company_id = p_company_id),
    'receipts', exists (select 1 from public.receipts where company_id = p_company_id),
    'transactions', exists (select 1 from public.transactions where company_id = p_company_id),
    'posted', exists (select 1 from public.journal_entries where company_id = p_company_id and status = 'posted'),
    'sie_imports', exists (select 1 from public.sie_imports where company_id = p_company_id and status = 'completed'),
    'skatteverket', exists (select 1 from public.skatteverket_connections_v where company_id = p_company_id)
  )
  where exists (
    select 1 from public.resolve_company_access(p_company_id) a
    where a.company_id = p_company_id and a.can_read
  );
$$;

revoke all on function public.dashboard_activity(uuid) from public, anon;
grant execute on function public.dashboard_activity(uuid) to authenticated;
notify pgrst, 'reload schema';
