-- Guard new writes without rewriting historical accounting data (F65, F66, F217).
ALTER TABLE public.assets
  ADD CONSTRAINT assets_disposal_date_check CHECK (disposed_at >= acquisition_date) NOT VALID,
  ADD CONSTRAINT assets_salvage_ceiling CHECK (
    salvage_value <= CASE WHEN category = 'building'
      THEN least(acquisition_cost, coalesce(nullif(building_value, 0), acquisition_cost - coalesce(land_value,0)))
      ELSE acquisition_cost END
  ) NOT VALID;

-- Covers both direct depreciation and year-end proposals approved before a sale.
CREATE FUNCTION public.guard_depreciation_dates()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_asset public.assets%ROWTYPE;
BEGIN
  SELECT * INTO v_asset FROM public.assets
    WHERE id = NEW.asset_id AND company_id = NEW.company_id FOR NO KEY UPDATE;
  IF NOT FOUND OR v_asset.disposed_at IS NOT NULL OR NOT EXISTS (
    SELECT FROM public.fiscal_periods WHERE id = NEW.fiscal_period_id
      AND company_id = NEW.company_id AND period_end >= v_asset.acquisition_date
  ) THEN
    RAISE EXCEPTION 'Invalid depreciation period or disposed asset' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER depreciation_dates AFTER INSERT OR UPDATE OF journal_entry_id, fiscal_period_id, asset_id, company_id
  ON public.depreciation_schedules FOR EACH ROW EXECUTE FUNCTION public.guard_depreciation_dates();

CREATE FUNCTION public.commit_asset_disposal(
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
  SELECT coalesce(sum(s.planned_depreciation),0), max(e.entry_date)
    INTO v_accumulated, v_latest FROM public.depreciation_schedules s
    JOIN public.journal_entries e ON e.id = s.journal_entry_id AND e.company_id = s.company_id
    WHERE s.company_id = p_company_id AND s.asset_id = p_asset_id;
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
REVOKE ALL ON FUNCTION public.commit_asset_disposal(uuid,uuid,uuid,timestamptz,numeric,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_asset_disposal(uuid,uuid,uuid,timestamptz,numeric,jsonb,jsonb) TO service_role;
