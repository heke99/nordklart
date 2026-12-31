-- A single JSON value keeps every balance in one statement snapshot and
-- avoids recomputing the entire history once per page of the chart.
create function public.compute_prior_opening_balances_snapshot(p_company_id uuid, p_period_start date)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(b order by b.account_number), '[]'::jsonb)
  from public.compute_prior_opening_balances(p_company_id, p_period_start) b;
$$;
revoke all on function public.compute_prior_opening_balances_snapshot(uuid,date) from public, anon;
grant execute on function public.compute_prior_opening_balances_snapshot(uuid,date) to authenticated, service_role;
notify pgrst, 'reload schema';
