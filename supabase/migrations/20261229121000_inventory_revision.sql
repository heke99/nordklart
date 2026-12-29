-- F67: an old count must not become valid again after a correction restores
-- the original balance. All balances and the revision share one MVCC snapshot.
BEGIN;

CREATE FUNCTION public.inventory_snapshot(p_company_id uuid, p_fiscal_period_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH period AS (
    SELECT id, period_end, opening_balance_entry_id
    FROM public.fiscal_periods
    WHERE company_id = p_company_id AND id = p_fiscal_period_id
  ), balances AS MATERIALIZED (
    SELECT jsonb_object_agg(a, -public.__ledger_balance_at(p_company_id, a, a, period_end)) AS amounts
    FROM period, unnest(ARRAY['1410','1440','1450','1460','1465','1470']) AS a
  )
  SELECT jsonb_build_object(
    'balances', amounts,
    'balance_date', period_end,
    -- Posted lines are immutable. Reversals keep their originals and add new
    -- lines, so even a net zero correction increments this movement count.
    'version', md5(jsonb_build_array(p_company_id, id, period_end, opening_balance_entry_id, amounts, (
      SELECT count(*) FROM public.journal_entries e
      JOIN public.journal_entry_lines l ON l.journal_entry_id = e.id
      WHERE e.company_id = p_company_id AND e.entry_date <= period.period_end
        AND e.status IN ('posted','reversed')
        AND l.account_number IN ('1410','1440','1450','1460','1465','1470')
    ))::text)::uuid
  ) FROM period CROSS JOIN balances
$$;

REVOKE ALL ON FUNCTION public.inventory_snapshot(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inventory_snapshot(uuid, uuid) TO service_role;

-- Keep the existing balance, account and period checks internal to the new RPC.
ALTER FUNCTION public.commit_inventory_adjustment(uuid, uuid, uuid, jsonb)
  RENAME TO __commit_inventory_adjustment_checked;
REVOKE ALL ON FUNCTION public.__commit_inventory_adjustment_checked(uuid, uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.commit_inventory_adjustment(
  p_company_id uuid, p_fiscal_period_id uuid, p_draft_entry_id uuid,
  p_expected jsonb, p_expected_version uuid
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_error text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(
    concat_ws(':', 'inventory-adjustment', p_company_id, p_fiscal_period_id), 0
  ));

  BEGIN
    IF p_expected_version IS NULL OR p_expected_version IS DISTINCT FROM
        (public.inventory_snapshot(p_company_id, p_fiscal_period_id)->>'version')::uuid THEN
      RAISE EXCEPTION 'INVENTORY_BALANCE_CHANGED' USING ERRCODE = '40001';
    END IF;
    RETURN public.__commit_inventory_adjustment_checked(
      p_company_id, p_fiscal_period_id, p_draft_entry_id, p_expected
    );
  EXCEPTION WHEN OTHERS THEN
    v_error := SQLERRM;
    IF v_error NOT IN ('INVENTORY_BALANCE_CHANGED','INVENTORY_PERIOD_CLOSED',
                       'INVENTORY_PERIOD_NOT_FOUND','INVENTORY_DRAFT_INVALID') THEN
      RAISE;
    END IF;
  END;

  -- Return a domain error instead of raising again, so cancellation commits.
  UPDATE public.journal_entries SET status = 'cancelled'
  WHERE id = p_draft_entry_id AND company_id = p_company_id
    AND fiscal_period_id = p_fiscal_period_id AND source_type = 'year_end_inventory'
    AND status = 'draft';
  RETURN jsonb_build_object('error', v_error);
END;
$$;

REVOKE ALL ON FUNCTION public.commit_inventory_adjustment(uuid, uuid, uuid, jsonb, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_inventory_adjustment(uuid, uuid, uuid, jsonb, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
