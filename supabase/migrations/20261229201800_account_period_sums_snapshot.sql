-- A PostgREST row limit can split one report across multiple statement snapshots.
-- Return the full aggregate in a single scalar value. Keep the company, reversal
-- and period filters in account_period_sums, under the caller's existing rights.
CREATE OR REPLACE FUNCTION public.account_period_sums_snapshot(
  p_company_id uuid,
  p_fiscal_period_id uuid,
  p_from_date date DEFAULT NULL,
  p_to_date date DEFAULT NULL,
  p_exclude_entry_id uuid DEFAULT NULL,
  p_exclude_source_types text[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(jsonb_agg(s ORDER BY s.account_number), '[]'::jsonb)
  FROM public.account_period_sums(
    p_company_id, p_fiscal_period_id, p_from_date, p_to_date,
    p_exclude_entry_id, p_exclude_source_types
  ) AS s;
$$;

REVOKE ALL ON FUNCTION public.account_period_sums_snapshot(uuid, uuid, date, date, uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.account_period_sums_snapshot(uuid, uuid, date, date, uuid, text[]) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
