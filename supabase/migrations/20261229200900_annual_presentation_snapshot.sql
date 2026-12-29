-- F77. A concept may cover several accounts. Do not spend one account's
-- abnormal debit twice or accept a report tested against a stale set of moves.
CREATE FUNCTION public.add_annual_presentation_change(
  p_company_id uuid, p_period_id uuid, p_project_id uuid, p_actor_id uuid,
  p_expected_ids uuid[], p_account_debit numeric, p_account_number text,
  p_source text, p_target text, p_label text, p_amount numeric, p_reason text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  active_ids uuid[];
  allocated numeric;
  saved public.annual_report_presentation_reclassifications%ROWTYPE;
BEGIN
  PERFORM public.require_service_role();
  PERFORM 1 FROM public.annual_report_projects
    WHERE id = p_project_id AND company_id = p_company_id AND fiscal_period_id = p_period_id
      AND annual_report_locked IS FALSE FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT coalesce(array_agg(id ORDER BY id), ARRAY[]::uuid[]),
         coalesce(sum(amount) FILTER (WHERE account_number = p_account_number), 0)
    INTO active_ids, allocated
    FROM public.annual_report_presentation_reclassifications
    WHERE company_id = p_company_id AND fiscal_period_id = p_period_id AND revoked_at IS NULL;
  IF active_ids IS DISTINCT FROM p_expected_ids OR p_amount IS NULL OR p_amount <= 0
     OR p_amount <> round(p_amount, 2) OR p_account_debit IS NULL
     OR allocated + p_amount > p_account_debit THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.annual_report_presentation_reclassifications(
    project_id, company_id, fiscal_period_id, account_number, source_concept, target_concept,
    original_presentation, target_presentation, amount, reason, creates_journal_entry, created_by
  ) VALUES (
    p_project_id, p_company_id, p_period_id, p_account_number, p_source, p_target,
    p_source, p_label, p_amount, p_reason, false, p_actor_id
  ) RETURNING * INTO saved;
  RETURN jsonb_build_object('id', saved.id, 'account_number', saved.account_number,
    'source_concept', saved.source_concept, 'target_concept', saved.target_concept,
    'amount', saved.amount, 'reason', saved.reason, 'created_at', saved.created_at);
END;
$$;
REVOKE ALL ON FUNCTION public.add_annual_presentation_change(uuid,uuid,uuid,uuid,uuid[],numeric,text,text,text,text,numeric,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_annual_presentation_change(uuid,uuid,uuid,uuid,uuid[],numeric,text,text,text,text,numeric,text) TO service_role;
