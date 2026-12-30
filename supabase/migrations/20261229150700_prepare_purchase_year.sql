-- KÖP-3. Explicit creation of a missing empty year at checkout. This does
-- not create a project, entitlement, journal entry or payment.
CREATE FUNCTION public.prepare_purchase_year(p_company_id uuid, p_user_id uuid, p_start date, p_end date)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  earlier public.fiscal_periods%ROWTYPE;
  later public.fiscal_periods%ROWTYPE;
  result uuid;
  entity text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.company_members WHERE company_id=p_company_id
      AND user_id=p_user_id AND status='active' AND role IN ('owner','admin'))
    AND NOT EXISTS (SELECT 1 FROM public.platform_roles WHERE user_id=p_user_id
      AND role='platform_admin' AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED' USING ERRCODE='42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('fiscal-year:' || p_company_id::text,0));
  SELECT entity_type INTO entity FROM public.companies WHERE id=p_company_id AND archived_at IS NULL;
  IF entity IS NULL OR p_start IS NULL OR p_end IS NULL OR p_end < p_start
     OR p_end > (now() AT TIME ZONE 'Europe/Stockholm')::date
     OR p_end >= (p_start + interval '18 months')::date
     OR extract(day from p_end+1) <> 1
     OR (entity='enskild_firma' AND extract(month from p_end)<>12) THEN
    RAISE EXCEPTION 'INVALID_FISCAL_YEAR_RANGE' USING ERRCODE='22023';
  END IF;
  SELECT id INTO result FROM public.fiscal_periods
    WHERE company_id=p_company_id AND period_start=p_start AND period_end=p_end;
  IF FOUND THEN RETURN result; END IF;
  IF EXISTS (SELECT FROM public.fiscal_periods WHERE company_id=p_company_id
    AND period_start<=p_end AND period_end>=p_start) THEN
    RAISE EXCEPTION 'FISCAL_YEAR_OVERLAP' USING ERRCODE='23P01';
  END IF;
  SELECT * INTO earlier FROM public.fiscal_periods WHERE company_id=p_company_id
    AND period_end<p_start ORDER BY period_end DESC LIMIT 1 FOR UPDATE;
  SELECT * INTO later FROM public.fiscal_periods WHERE company_id=p_company_id
    AND period_start>p_end ORDER BY period_start LIMIT 1 FOR UPDATE;
  IF earlier.period_end + 1 <> p_start OR later.period_start - 1 <> p_end OR
    (earlier.id IS NOT NULL AND p_end >= (p_start + interval '12 months')::date) OR
    (entity='enskild_firma' AND earlier.id IS NOT NULL AND extract(month FROM p_start)<>1) THEN
    RAISE EXCEPTION 'FISCAL_YEAR_NOT_CONTIGUOUS' USING ERRCODE='22023';
  END IF;
  IF (earlier.id IS NOT NULL AND NOT earlier.is_closed AND earlier.locked_at IS NULL)
    OR later.is_closed OR later.locked_at IS NOT NULL OR later.ledger_locked OR later.previous_period_id IS NOT NULL THEN
    RAISE EXCEPTION 'FISCAL_YEAR_REVIEW_REQUIRED' USING ERRCODE='55000';
  END IF;
  INSERT INTO public.fiscal_periods(company_id,user_id,name,period_start,period_end,previous_period_id)
  VALUES (p_company_id,p_user_id,
    CASE WHEN extract(year FROM p_start)=extract(year FROM p_end) THEN to_char(p_end,'YYYY')
    ELSE to_char(p_start,'YYYY') || '/' || to_char(p_end,'YYYY') END,
    p_start,p_end,earlier.id) RETURNING id INTO result;
  IF later.id IS NOT NULL THEN
    UPDATE public.fiscal_periods SET previous_period_id=result WHERE company_id=p_company_id AND id=later.id;
  END IF;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.prepare_purchase_year(uuid,uuid,date,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_purchase_year(uuid,uuid,date,date) TO service_role;
NOTIFY pgrst,'reload schema';
