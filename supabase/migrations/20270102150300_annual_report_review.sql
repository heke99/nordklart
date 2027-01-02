BEGIN;

-- Existing narrative RLS, document revision, change audit and final-version
-- lock apply to this period-specific working paper. Never backfill an answer.
ALTER TABLE public.arsredovisning_narratives
  ADD COLUMN annual_review jsonb
  CHECK (annual_review IS NULL OR jsonb_typeof(annual_review) = 'object');

CREATE FUNCTION public.reset_annual_report_review() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.annual_review IS NOT DISTINCT FROM OLD.annual_review
     AND NEW.long_term_debt_over_five_years IS NOT DISTINCT FROM OLD.long_term_debt_over_five_years
     AND NEW.k3_review IS NOT DISTINCT FROM OLD.k3_review THEN
    RETURN NULL;
  END IF;
  UPDATE public.annual_report_projects
  SET status = 'draft', preflight_status = 'not_run', blocking_issue_count = 0,
      submission_blocked = true, updated_at = now()
  WHERE company_id = NEW.company_id AND fiscal_period_id = NEW.fiscal_period_id
    AND NOT annual_report_locked AND status IN ('draft', 'ready_for_finalization')
    AND (preflight_status <> 'not_run' OR status <> 'draft' OR NOT submission_blocked);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.reset_annual_report_review() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER reset_annual_report_review
  AFTER UPDATE OF annual_review, long_term_debt_over_five_years, k3_review ON public.arsredovisning_narratives
  FOR EACH ROW EXECUTE FUNCTION public.reset_annual_report_review();

-- Only the service can finalize. Verify the review against the same locked
-- narrative as the liquidation check, even during a rolling app update.
CREATE FUNCTION public.check_annual_report_review() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_review jsonb;
  v_basis jsonb := NEW.canonical_snapshot->'review_basis';
  v_after numeric;
  v_capital numeric;
  v_debt numeric;
  v_equity numeric;
  v_decision text;
  v_framework text := NEW.canonical_snapshot->>'accounting_framework';
BEGIN
  -- A receipt for an already signed report cannot amend its working papers.
  IF TG_OP = 'UPDATE' AND OLD.status NOT IN ('draft','ready_for_finalization') THEN
    RETURN NEW;
  END IF;

  SELECT n.annual_review, n.long_term_debt_over_five_years,
      CASE WHEN v_framework = 'k3' THEN n.k3_review->>'control_balance'
        ELSE n.annual_review->>'k2_control_balance' END
    INTO v_review, v_after, v_decision
  FROM public.arsredovisning_narratives n
  WHERE n.company_id = NEW.company_id AND n.fiscal_period_id = NEW.fiscal_period_id
  FOR SHARE NOWAIT;
  IF v_review IS NULL OR v_review IS DISTINCT FROM NEW.canonical_snapshot->'annual_review'
     OR jsonb_typeof(v_basis) IS DISTINCT FROM 'object'
     OR coalesce(v_framework, '') NOT IN ('k2','k3') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_REVIEW_REQUIRED';
  END IF;
  v_capital := (v_review->>'registered_capital_sek')::numeric;
  v_debt := (v_basis->>'long_term_debt')::numeric;
  v_equity := (v_basis->>'equity')::numeric;
  IF jsonb_typeof(v_review->'registered_capital_sek') IS DISTINCT FROM 'number'
     OR v_capital < 25000 OR v_capital IS DISTINCT FROM (v_basis->>'booked_capital')::numeric
     OR v_equity IS NULL OR v_after IS NULL OR v_after < 0 OR v_debt IS NULL OR v_after > v_debt
     OR to_jsonb(v_after) IS DISTINCT FROM NEW.canonical_snapshot #> '{disclosures,long_term_debt_over_five_years}'
     OR (v_debt > 0 AND v_debt IS DISTINCT FROM v_after + (v_review->>'debt_due_within_five_years')::numeric)
     OR (v_framework = 'k2' AND v_basis->'deferred_tax' IS DISTINCT FROM 'false'::jsonb)
     OR (v_basis->'wages_without_staff' IS DISTINCT FROM 'false'::jsonb
         AND nullif(btrim(v_review->>'staff_zero_basis'), '') IS NULL)
     OR (2 * v_equity < v_capital AND (
          coalesce(v_decision, '') NOT IN ('required','prepared','not_required')
          OR nullif(btrim(v_review->>'capital_assessment'), '') IS NULL
          OR (v_decision = 'not_required' AND
              2 * (v_equity + coalesce((v_review->>'capital_adjustment')::numeric, 0)) < v_capital)
        )) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_REVIEW_MISMATCH';
  END IF;
  RETURN NEW;
EXCEPTION WHEN lock_not_available THEN
  RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'ANNUAL_REPORT_DOCUMENT_CHANGED_DURING_FINALIZATION';
END;
$$;
REVOKE ALL ON FUNCTION public.check_annual_report_review() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER check_annual_report_review
  BEFORE INSERT OR UPDATE ON public.annual_report_versions
  FOR EACH ROW WHEN (NEW.status IN ('ready_for_finalization', 'final', 'signed', 'filed', 'registered'))
  EXECUTE FUNCTION public.check_annual_report_review();

NOTIFY pgrst, 'reload schema';
COMMIT;
