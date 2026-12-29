-- Aggregate once, even when the previous chart exceeds the PostgREST row cap.
-- One compact JSON value, with net movements as decimal strings and a check
-- count. No voucher descriptions, transaction lines or user data are returned.
CREATE OR REPLACE FUNCTION public.sie_comparative_result(
  p_company_id uuid, p_fiscal_period_id uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.fiscal_periods
     WHERE id = p_fiscal_period_id AND company_id = p_company_id
  ) THEN
    RAISE EXCEPTION 'SIE comparison period unavailable' USING ERRCODE = 'P0002';
  END IF;

  RETURN (
    SELECT jsonb_build_object(
      'row_count', count(*),
      'movements', coalesce(jsonb_object_agg(s.account_number, (s.debit - s.credit)::text), '{}'::jsonb)
    )
    FROM public.account_period_sums(
      p_company_id, p_fiscal_period_id,
      p_exclude_source_types => ARRAY['year_end', 'year_end_closing']::text[]
    ) s
    WHERE left(s.account_number, 1) IN ('3','4','5','6','7','8','9')
      AND s.debit IS DISTINCT FROM s.credit
  );
END;
$$;
REVOKE ALL ON FUNCTION public.sie_comparative_result(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sie_comparative_result(uuid, uuid) TO authenticated, service_role;
