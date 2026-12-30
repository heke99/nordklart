-- pg-test: tests/pg/asset-disposal.pg.test.ts
-- Existing service-only function. Preserve grants and historical entries.
CREATE OR REPLACE FUNCTION public.commit_asset_disposal(
  p_company_id uuid, p_actor_user_id uuid, p_asset_id uuid,
  p_expected_updated_at timestamptz, p_expected_accumulated numeric,
  p_journal jsonb, p_disposal jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_asset public.assets%ROWTYPE;
  v_entry public.journal_entries%ROWTYPE;
  v_date date := (p_disposal->>'disposed_at')::date;
  v_gross numeric := (p_disposal->>'disposed_proceeds')::numeric;
  v_vat numeric := (p_disposal->>'disposed_proceeds_vat')::numeric;
  v_accumulated numeric;
  v_latest date;
  v_chain_valid boolean;
BEGIN
  PERFORM public.require_service_role();
  IF NOT EXISTS (SELECT FROM public.resolve_company_access_for_user(p_actor_user_id,p_company_id)
                 WHERE can_write) THEN
    RAISE EXCEPTION 'Asset write denied' USING ERRCODE = '42501';
  END IF;

  -- Same lock order as year-end close. The draft helper rechecks date and lock.
  PERFORM 1 FROM public.fiscal_periods WHERE company_id = p_company_id
    AND id = (p_journal->>'fiscal_period_id')::uuid AND closing_entry_id IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Period unavailable' USING DETAIL = '{"code":"PERIOD_LOCKED"}';
  END IF;
  SELECT * INTO v_asset FROM public.assets
    WHERE id = p_asset_id AND company_id = p_company_id FOR UPDATE;
  IF NOT FOUND OR v_asset.disposed_at IS NOT NULL OR v_asset.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Asset changed' USING DETAIL = '{"code":"CONFLICT"}';
  END IF;
  -- Follow the same posted chain as assets/posted-depreciation.ts. The
  -- plan is attached only to the original. A reversal cancels its parent,
  -- and a correction is a new amount on the accumulated depreciation account.
  WITH RECURSIVE postings AS (
    SELECT e.id, e.status, e.reversed_by_id, e.entry_date,
           s.planned_depreciation::numeric AS amount, ARRAY[e.id] AS path,
           NULL::uuid AS parent_id, false AS is_reversal
      FROM public.depreciation_schedules s
      JOIN public.journal_entries e ON e.id = s.journal_entry_id AND e.company_id = s.company_id
      WHERE s.company_id = p_company_id AND s.asset_id = p_asset_id
        AND e.status IN ('posted', 'reversed')
    UNION ALL
    SELECT e.id, e.status, e.reversed_by_id, e.entry_date,
           CASE WHEN e.reverses_id = p.id THEN -p.amount
                ELSE coalesce((SELECT sum(coalesce(l.credit_amount,0) - coalesce(l.debit_amount,0))
                  FROM public.journal_entry_lines l
                  WHERE l.journal_entry_id = e.id
                    AND l.account_number = v_asset.bas_accumulated_account), 0)
           END, p.path || e.id, p.id, e.reverses_id IS NOT DISTINCT FROM p.id
      FROM postings p
      JOIN public.journal_entries e ON e.company_id = p_company_id
        AND (e.reverses_id = p.id OR e.correction_of_id = p.id)
      WHERE p.status = 'reversed' AND e.status IN ('posted', 'reversed')
        AND NOT e.id = ANY(p.path)
  ), children AS (
    SELECT parent_id, count(*) FILTER (WHERE is_reversal) AS reversals,
           count(*) FILTER (WHERE NOT is_reversal) AS corrections,
           (array_agg(id) FILTER (WHERE is_reversal))[1] AS reversal_id
      FROM postings WHERE parent_id IS NOT NULL GROUP BY parent_id
  )
  SELECT coalesce(sum(p.amount), 0), max(p.entry_date),
         count(*) = count(DISTINCT p.id) AND NOT EXISTS (
           SELECT FROM postings r LEFT JOIN children c ON c.parent_id = r.id
             WHERE r.status = 'reversed'
               AND (c.reversals IS DISTINCT FROM 1 OR c.corrections > 1
                    OR c.reversal_id IS DISTINCT FROM r.reversed_by_id)
         )
    INTO v_accumulated, v_latest, v_chain_valid FROM postings p;
  IF NOT v_chain_valid THEN
    RAISE EXCEPTION 'Ambiguous depreciation correction' USING DETAIL = '{"code":"CONFLICT"}';
  END IF;
  IF v_accumulated IS DISTINCT FROM p_expected_accumulated THEN
    RAISE EXCEPTION 'Depreciation changed' USING DETAIL = '{"code":"CONFLICT"}';
  END IF;
  IF v_date IS NULL OR v_date < v_asset.acquisition_date OR v_date < v_latest
     OR v_gross IS NULL OR v_vat IS NULL OR v_gross < v_vat OR v_vat < 0
     OR v_gross <> round(v_gross,2) OR v_vat <> round(v_vat,2) THEN
    RAISE EXCEPTION 'Invalid disposal date or proceeds' USING DETAIL = '{"code":"VALIDATION_ERROR"}';
  END IF;

  v_entry := public.create_planned_draft_entry(p_company_id,p_actor_user_id,p_journal,
    ARRAY['manual'],v_date,p_asset_id,'ASSET_DISPOSAL_FAILED');
  PERFORM public.commit_journal_entry(p_company_id,v_entry.id,'user_accept',NULL,'user',NULL);

  UPDATE public.assets SET disposed_at = v_date, disposed_proceeds = v_gross,
    disposed_proceeds_vat = v_vat, disposed_vat_treatment = p_disposal->>'disposed_vat_treatment',
    jamkning_amount = coalesce((p_disposal->>'jamkning_amount')::numeric,0),
    jamkning_remaining_months = (p_disposal->>'jamkning_remaining_months')::int,
    jamkning_total_months = (p_disposal->>'jamkning_total_months')::int,
    jamkning_original_input_vat = (p_disposal->>'jamkning_original_input_vat')::numeric
    WHERE id = p_asset_id AND company_id = p_company_id RETURNING * INTO STRICT v_asset;

  RETURN (SELECT jsonb_build_object('asset', to_jsonb(v_asset),
    'disposal_entry',to_jsonb(e) || jsonb_build_object('lines',(
      SELECT jsonb_agg(l ORDER BY l.sort_order) FROM public.journal_entry_lines l WHERE l.journal_entry_id = e.id
    ))) FROM public.journal_entries e WHERE e.id = v_entry.id);
END;
$$;
