-- Unanswered historical periods remain unknown. No existing report is revised.
ALTER TABLE public.arsredovisning_narratives ADD COLUMN in_liquidation boolean;

-- The existing narrative lock, revision counter and audit trigger already
-- cover every column. Invalidate the displayed preflight result as well.
CREATE FUNCTION public.reset_annual_liquidation_review() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.in_liquidation IS NOT DISTINCT FROM OLD.in_liquidation THEN
    RETURN NULL;
  END IF;
  UPDATE public.annual_report_projects
  SET status = 'draft', preflight_status = 'not_run', blocking_issue_count = 0,
      submission_blocked = true, updated_at = now()
  WHERE company_id = coalesce(NEW.company_id, OLD.company_id)
    AND fiscal_period_id = coalesce(NEW.fiscal_period_id, OLD.fiscal_period_id)
    AND NOT annual_report_locked AND status IN ('draft', 'ready_for_finalization')
    AND (preflight_status <> 'not_run' OR status <> 'draft' OR NOT submission_blocked);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.reset_annual_liquidation_review() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER reset_annual_liquidation_review
  AFTER INSERT OR UPDATE OF in_liquidation OR DELETE ON public.arsredovisning_narratives
  FOR EACH ROW EXECUTE FUNCTION public.reset_annual_liquidation_review();

-- The finalization RPC inserts ready_for_finalization before moving to signed.
-- Leave previously signed versions intact when filing receipts arrive.
CREATE FUNCTION public.check_annual_liquidation_status() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_in_liquidation boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status NOT IN ('draft', 'ready_for_finalization') THEN
    RETURN NEW;
  END IF;
  -- The RPC holds the period and project locks already. A concurrent editor
  -- may hold the narrative while waiting for the period. Fail and retry the
  -- whole finalization rather than waiting in the opposite lock order.
  SELECT n.in_liquidation INTO v_in_liquidation
  FROM public.arsredovisning_narratives n
  JOIN public.annual_report_projects p USING (company_id, fiscal_period_id)
  WHERE n.company_id = NEW.company_id AND n.fiscal_period_id = NEW.fiscal_period_id
    AND p.id = NEW.project_id
  FOR SHARE OF n NOWAIT;
  IF v_in_liquidation IS DISTINCT FROM false
     OR (NEW.canonical_snapshot #> '{company,in_liquidation}') IS DISTINCT FROM 'false'::jsonb THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_LIQUIDATION_CHECK_REQUIRED';
  END IF;
  RETURN NEW;
EXCEPTION WHEN lock_not_available THEN
  RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'ANNUAL_REPORT_DOCUMENT_CHANGED_DURING_FINALIZATION';
END;
$$;
REVOKE ALL ON FUNCTION public.check_annual_liquidation_status() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER check_annual_liquidation_status
  BEFORE INSERT OR UPDATE ON public.annual_report_versions
  FOR EACH ROW WHEN (NEW.status IN ('ready_for_finalization', 'final', 'signed', 'filed', 'registered'))
  EXECUTE FUNCTION public.check_annual_liquidation_status();

NOTIFY pgrst, 'reload schema';
