CREATE OR REPLACE FUNCTION public.stage_year_end_adjustments(
  p_company_id uuid,
  p_fiscal_period_id uuid,
  p_user_id uuid,
  p_adjustment_group text,
  p_items jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor uuid;
  v_period public.fiscal_periods%ROWTYPE;
  v_item jsonb;
  v_key text;
  v_line jsonb;
  v_debit numeric;
  v_credit numeric;
  v_id uuid;
  v_ids uuid[] := '{}';
BEGIN
  v_actor := public.__year_end_assert_actor(p_company_id, p_user_id);
  IF p_adjustment_group NOT IN ('accrual', 'disposition', 'depreciation', 'tax', 'other') THEN
    RAISE EXCEPTION 'YE_ADJUSTMENT_INVALID: invalid group' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'YE_ADJUSTMENT_INVALID: items must be an array' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    concat_ws(':', 'year-end-stage', p_company_id, p_fiscal_period_id, p_adjustment_group), 0
  ));
  SELECT fp.* INTO v_period
  FROM public.fiscal_periods fp
  WHERE fp.id = p_fiscal_period_id AND fp.company_id = p_company_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'YE_PERIOD_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_period.is_closed OR v_period.locked_at IS NOT NULL OR v_period.closing_entry_id IS NOT NULL THEN
    RAISE EXCEPTION 'YE_PERIOD_ALREADY_CLOSED' USING ERRCODE = '55000';
  END IF;

  -- Exact retries preserve ids, the adjustment hash and active previews.
  -- Match the complete persisted payload, even when the client reuses a key.
  SELECT coalesce(array_agg(a.id ORDER BY i.ord), '{}'::uuid[]) INTO v_ids
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS i(item, ord)
    JOIN public.year_end_staged_adjustments a
      ON a.company_id = p_company_id AND a.fiscal_period_id = p_fiscal_period_id
     AND a.adjustment_group = p_adjustment_group
     AND a.status IN ('approved', 'included_in_preview')
     AND a.stable_key = i.item->>'stable_key'
     AND a.adjustment_kind = i.item->>'adjustment_kind'
     AND a.description = i.item->>'description'
     AND a.entry_date = coalesce(nullif(i.item->>'entry_date','')::date, v_period.period_end)
     AND a.reversal_date IS NOT DISTINCT FROM nullif(i.item->>'reversal_date','')::date
     AND a.journal_lines = i.item->'journal_lines'
     AND a.calculation_payload = coalesce(i.item->'calculation_payload','{}'::jsonb)
     AND a.ruleset_version IS NOT DISTINCT FROM nullif(i.item->>'ruleset_version','');
  IF cardinality(v_ids) = jsonb_array_length(p_items)
     AND cardinality(v_ids) = (SELECT count(DISTINCT id) FROM unnest(v_ids) id)
     AND cardinality(v_ids) = (SELECT count(*) FROM public.year_end_staged_adjustments
       WHERE company_id = p_company_id AND fiscal_period_id = p_fiscal_period_id
         AND adjustment_group = p_adjustment_group
         AND status IN ('draft','approved','included_in_preview')) THEN
    RETURN jsonb_build_object('staged_ids', to_jsonb(v_ids), 'count', cardinality(v_ids),
      'adjustment_hash', public.__year_end_adjustment_hash(p_company_id, p_fiscal_period_id));
  END IF;
  v_ids := '{}';

  UPDATE public.year_end_staged_adjustments
  SET status = 'cancelled', updated_by = v_actor, updated_at = now(), version = version + 1
  WHERE company_id = p_company_id
    AND fiscal_period_id = p_fiscal_period_id
    AND adjustment_group = p_adjustment_group
    AND status IN ('draft', 'approved', 'included_in_preview');

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    IF coalesce(v_item->>'stable_key', '') = ''
       OR coalesce(v_item->>'adjustment_kind', '') = ''
       OR coalesce(v_item->>'description', '') = ''
       OR jsonb_typeof(v_item->'journal_lines') <> 'array'
       OR jsonb_array_length(v_item->'journal_lines') < 2 THEN
      RAISE EXCEPTION 'YE_ADJUSTMENT_INVALID: incomplete item' USING ERRCODE = '22023';
    END IF;

    v_debit := 0;
    v_credit := 0;
    FOR v_line IN SELECT value FROM jsonb_array_elements(v_item->'journal_lines')
    LOOP
      IF coalesce(v_line->>'account_number', '') !~ '^[0-9]{4}$'
         OR coalesce((v_line->>'debit_amount')::numeric, 0) < 0
         OR coalesce((v_line->>'credit_amount')::numeric, 0) < 0
         OR (
           coalesce((v_line->>'debit_amount')::numeric, 0) > 0
           AND coalesce((v_line->>'credit_amount')::numeric, 0) > 0
         ) THEN
        RAISE EXCEPTION 'YE_ADJUSTMENT_INVALID: invalid journal line' USING ERRCODE = '22023';
      END IF;
      v_debit := v_debit + coalesce((v_line->>'debit_amount')::numeric, 0);
      v_credit := v_credit + coalesce((v_line->>'credit_amount')::numeric, 0);
    END LOOP;
    IF abs(round(v_debit - v_credit, 2)) >= 0.005 OR round(v_debit, 2) <= 0 THEN
      RAISE EXCEPTION 'YE_ADJUSTMENT_INVALID: unbalanced or empty item' USING ERRCODE = '22023';
    END IF;

    v_key := coalesce(nullif(v_item->>'idempotency_key', ''),
        md5(concat_ws('|', p_company_id::text, p_fiscal_period_id::text,
          p_adjustment_group, v_item->>'stable_key', v_item::text)));
    -- A cancelled version can have the same content as a later revision.
    IF EXISTS (SELECT 1 FROM public.year_end_staged_adjustments
       WHERE company_id = p_company_id AND fiscal_period_id = p_fiscal_period_id
         AND idempotency_key = v_key) THEN
      v_key := gen_random_uuid()::text;
    END IF;
    INSERT INTO public.year_end_staged_adjustments (
      company_id, fiscal_period_id, adjustment_group, adjustment_kind,
      stable_key, description, entry_date, reversal_date, journal_lines,
      calculation_payload, ruleset_version, status, idempotency_key,
      created_by, updated_by
    ) VALUES (
      p_company_id, p_fiscal_period_id, p_adjustment_group,
      v_item->>'adjustment_kind', v_item->>'stable_key',
      v_item->>'description',
      coalesce(nullif(v_item->>'entry_date', '')::date, v_period.period_end),
      nullif(v_item->>'reversal_date', '')::date,
      v_item->'journal_lines',
      coalesce(v_item->'calculation_payload', '{}'::jsonb),
      nullif(v_item->>'ruleset_version', ''),
      'approved',
      v_key,
      v_actor, v_actor
    )
    RETURNING id INTO v_id;
    v_ids := array_append(v_ids, v_id);
  END LOOP;

  UPDATE public.year_end_previews
  SET status = 'stale'
  WHERE company_id = p_company_id
    AND fiscal_period_id = p_fiscal_period_id
    AND status = 'active';

  RETURN jsonb_build_object(
    'staged_ids', to_jsonb(v_ids),
    'count', cardinality(v_ids),
    'adjustment_hash', public.__year_end_adjustment_hash(p_company_id, p_fiscal_period_id)
  );
END;
$$;
