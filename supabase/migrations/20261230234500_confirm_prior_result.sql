-- A transfer is a separate, user-confirmed economic action in the open
-- year. It does not imply a dividend decision or adoption of a report.
CREATE FUNCTION public.year_end_prior_result(
  p_company_id uuid, p_fiscal_period_id uuid, p_user_id uuid,
  p_confirm_amount numeric, p_confirm_date date
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  target public.fiscal_periods%ROWTYPE;
  prior public.fiscal_periods%ROWTYPE;
  net numeric(18,2);
  closed_net numeric;
  entry_id uuid;
  preview boolean := p_confirm_amount IS NULL AND p_confirm_date IS NULL;
BEGIN
  PERFORM public.require_service_role();
  IF NOT EXISTS (
    SELECT 1 FROM public.resolve_year_end_period_capability_for_user(
      p_user_id, p_company_id, p_fiscal_period_id, true
    ) a WHERE a.allowed
  ) THEN
    RAISE EXCEPTION 'PRIOR_RESULT_DENIED' USING ERRCODE = '42501';
  END IF;
  PERFORM public.__year_end_assert_actor(p_company_id, p_user_id);

  -- Use the close lock and the same period order as an approved reopen.
  IF NOT preview THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(
      concat_ws(':', 'year-end-execute', p_company_id, p_fiscal_period_id), 0
    ));
    PERFORM 1 FROM public.fiscal_periods p
      JOIN public.fiscal_periods t ON t.previous_period_id = p.id AND t.company_id = p.company_id
      WHERE t.id = p_fiscal_period_id AND t.company_id = p_company_id FOR UPDATE OF p;
    PERFORM 1 FROM public.fiscal_periods
      WHERE id = p_fiscal_period_id AND company_id = p_company_id FOR UPDATE;
  END IF;

  SELECT * INTO target FROM public.fiscal_periods
    WHERE id = p_fiscal_period_id AND company_id = p_company_id;
  IF NOT FOUND OR target.is_closed OR target.locked_at IS NOT NULL OR target.ledger_locked
     OR target.closing_entry_id IS NOT NULL OR target.period_start > current_date
     OR NOT EXISTS (SELECT 1 FROM public.companies WHERE id = p_company_id AND entity_type = 'aktiebolag')
     OR EXISTS (SELECT 1 FROM public.company_settings WHERE company_id = p_company_id
                AND bookkeeping_locked_through >= target.period_start) THEN
    RAISE EXCEPTION 'PRIOR_RESULT_UNAVAILABLE';
  END IF;

  SELECT * INTO prior FROM public.fiscal_periods
    WHERE id = target.previous_period_id AND company_id = p_company_id;
  IF NOT FOUND OR prior.is_closed IS NOT TRUE OR prior.period_end + 1 <> target.period_start
     OR target.continuity_verified IS NOT TRUE OR target.opening_balances_set IS NOT TRUE
     OR EXISTS (
       SELECT 1 FROM public.fiscal_period_reopen_requests
       WHERE company_id = p_company_id AND fiscal_period_id = prior.id
         AND status IN ('requested','approved','reopening')
     ) THEN
    RAISE EXCEPTION 'PRIOR_RESULT_REVIEW';
  END IF;

  SELECT sum(l.credit_amount - l.debit_amount) INTO net
  FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id = j.id
  WHERE j.company_id = p_company_id AND j.fiscal_period_id = target.id
    AND j.id = target.opening_balance_entry_id AND j.source_type = 'opening_balance'
    AND j.entry_date = target.period_start AND j.status = 'posted' AND j.reversed_by_id IS NULL
    AND l.account_number = '2099';
  SELECT sum(l.credit_amount - l.debit_amount) INTO closed_net
  FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id = j.id
  WHERE j.company_id = p_company_id AND j.fiscal_period_id = prior.id
    AND j.id = prior.closing_entry_id AND j.source_type = 'year_end_closing'
    AND j.status = 'posted' AND j.reversed_by_id IS NULL AND l.account_number = '2099';
  IF net IS NULL OR net = 0 OR net IS DISTINCT FROM closed_net THEN
    RAISE EXCEPTION 'PRIOR_RESULT_REVIEW';
  END IF;

  -- Never guess what a partial posting, import, draft or reversal meant.
  IF EXISTS (
    SELECT 1 FROM public.journal_entries j
    WHERE j.company_id = p_company_id AND j.fiscal_period_id = target.id
      AND j.id <> target.opening_balance_entry_id
      AND (j.source_type = 'result_appropriation' OR EXISTS (
        SELECT 1 FROM public.journal_entry_lines l
        WHERE l.journal_entry_id = j.id AND l.account_number = '2099'
      ))
  ) OR EXISTS (
    SELECT 1 FROM public.year_end_equity_events
    WHERE company_id = p_company_id AND fiscal_period_id = target.id
      AND event_type = 'prior_year_result_transfer'
  ) THEN
    RAISE EXCEPTION 'PRIOR_RESULT_REVIEW';
  END IF;

  IF preview THEN
    RETURN jsonb_build_object('amount', net::text, 'date', target.period_start);
  END IF;
  IF p_confirm_amount IS DISTINCT FROM net OR p_confirm_date IS DISTINCT FROM target.period_start THEN
    RAISE EXCEPTION 'PRIOR_RESULT_CHANGED';
  END IF;

  entry_id := public.__ye_post_entry(
    p_company_id, p_user_id, target.id, target.period_start,
    'Omföring av föregående års resultat', 'result_appropriation', 'A',
    jsonb_build_array(
      jsonb_build_object('account_number','2099','debit_amount',greatest(net,0),'credit_amount',greatest(-net,0)),
      jsonb_build_object('account_number','2098','debit_amount',greatest(-net,0),'credit_amount',greatest(net,0))
    ), NULL);
  INSERT INTO public.year_end_equity_events (
    company_id, fiscal_period_id, event_type, amount, journal_entry_id, metadata, created_by
  ) VALUES (
    p_company_id, target.id, 'prior_year_result_transfer', abs(net), entry_id,
    jsonb_build_object('opening_entry_id',target.opening_balance_entry_id,
      'closing_entry_id',prior.closing_entry_id,'confirmed_amount',net,'confirmed_date',target.period_start),
    p_user_id
  );
  RETURN jsonb_build_object('entry_id',entry_id);
END;
$$;
REVOKE ALL ON FUNCTION public.year_end_prior_result(uuid,uuid,uuid,numeric,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.year_end_prior_result(uuid,uuid,uuid,numeric,date) TO service_role;
NOTIFY pgrst, 'reload schema';
