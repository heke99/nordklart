BEGIN;

-- F140. The draft's working set is keyed by period. Keep the complete evidence
-- outside that set and rotate IDs so callbacks for an old request cannot sign
-- its replacement. No browser role can read the original BankID payload.
CREATE TABLE public.annual_report_signature_history (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  fiscal_period_id uuid NOT NULL,
  prior_version_id uuid REFERENCES public.annual_report_versions(id) ON DELETE RESTRICT,
  new_draft_event_id uuid NOT NULL REFERENCES public.annual_report_audit_events(id) ON DELETE RESTRICT,
  replacement_request_id uuid NOT NULL UNIQUE,
  old_signature jsonb NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.annual_report_signature_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.annual_report_signature_history FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.annual_report_signature_history TO service_role;
CREATE INDEX annual_report_signature_history_period_idx
  ON public.annual_report_signature_history(company_id, fiscal_period_id);

-- Serialize the two sides of the date check, including BankID updates.
CREATE FUNCTION public.check_annual_report_dates() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_end date;
  v_today date := (now() AT TIME ZONE 'Europe/Stockholm')::date;
  v_first date;
  v_last date;
  v_report date;
  v_agm date;
  v_cert date;
  v_adopted boolean;
BEGIN
  SELECT period_end INTO STRICT v_end FROM public.fiscal_periods
  WHERE company_id = NEW.company_id AND id = NEW.fiscal_period_id FOR UPDATE;
  IF TG_TABLE_NAME = 'arsredovisning_signature_requests' THEN
    IF NEW.status <> 'signed' AND NEW.signed_at IS NULL THEN RETURN NEW; END IF;
    IF NEW.signed_at IS NULL OR NEW.status IS DISTINCT FROM 'signed' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_DATE_ORDER';
    END IF;
    v_first := (NEW.signed_at AT TIME ZONE 'Europe/Stockholm')::date;
    v_last := v_first;
    SELECT report_date, agm_date, certificate_signed_at, agm_accounts_adopted
    INTO v_report, v_agm, v_cert, v_adopted FROM public.arsredovisning_narratives
    WHERE company_id = NEW.company_id AND fiscal_period_id = NEW.fiscal_period_id;
  ELSE
    v_report := NEW.report_date;
    v_agm := NEW.agm_date;
    v_cert := NEW.certificate_signed_at;
    v_adopted := NEW.agm_accounts_adopted;
    SELECT (min(signed_at) AT TIME ZONE 'Europe/Stockholm')::date,
           (max(signed_at) AT TIME ZONE 'Europe/Stockholm')::date
    INTO v_first, v_last FROM public.arsredovisning_signature_requests
    WHERE company_id = NEW.company_id AND fiscal_period_id = NEW.fiscal_period_id AND status = 'signed';
  END IF;
  IF least(v_report, v_first, v_agm, v_cert) <= v_end
     OR greatest(v_report, v_last, v_agm, v_cert) > v_today
     OR v_report > v_first OR v_report > v_agm OR v_last > v_agm OR v_agm > v_cert
     OR (v_adopted AND v_agm IS NULL)
     OR (v_cert IS NOT NULL AND v_adopted IS NOT TRUE) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_DATE_ORDER';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_annual_report_dates() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER check_annual_signature_dates BEFORE INSERT OR UPDATE
  ON public.arsredovisning_signature_requests FOR EACH ROW EXECUTE FUNCTION public.check_annual_report_dates();
CREATE TRIGGER check_annual_narrative_dates BEFORE INSERT OR UPDATE
  ON public.arsredovisning_narratives FOR EACH ROW EXECUTE FUNCTION public.check_annual_report_dates();

CREATE OR REPLACE FUNCTION public.create_new_annual_report_draft(
  p_company_id uuid,
  p_fiscal_period_id uuid,
  p_actor_user_id uuid,
  p_reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_project public.annual_report_projects%ROWTYPE;
  v_old public.arsredovisning_signature_requests%ROWTYPE;
  v_prior uuid;
  v_event uuid;
  v_replacement uuid;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_actor_user_id OR NOT public.user_can_write_company(p_company_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ANNUAL_REPORT_ACCESS_DENIED';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) < 10 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_VERSION_REASON_REQUIRED';
  END IF;
  PERFORM 1 FROM public.fiscal_periods WHERE company_id = p_company_id AND id = p_fiscal_period_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'ANNUAL_REPORT_PERIOD_NOT_FOUND';
  END IF;
  SELECT * INTO v_project FROM public.annual_report_projects
  WHERE company_id = p_company_id AND fiscal_period_id = p_fiscal_period_id
  FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.annual_report_projects(
      company_id, fiscal_period_id, status, annual_report_locked,
      submission_blocked, created_by, updated_by
    ) VALUES (
      p_company_id, p_fiscal_period_id, 'draft', false, true,
      p_actor_user_id, p_actor_user_id
    ) RETURNING * INTO v_project;
  ELSIF v_project.status IN ('filed', 'registered') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_FILED_CORRECTION_FLOW_REQUIRED';
  ELSE
    v_prior := v_project.current_version_id;
    UPDATE public.annual_report_projects
    SET status = 'draft', annual_report_locked = false, current_version_id = NULL,
        preflight_status = 'not_run', blocking_issue_count = 0,
        submission_blocked = true, invalidated_reason = p_reason,
        invalidated_at = now(), updated_by = p_actor_user_id, updated_at = now()
    WHERE id = v_project.id
    RETURNING * INTO v_project;
  END IF;

  INSERT INTO public.annual_report_audit_events(
    project_id, company_id, fiscal_period_id, actor_user_id, event_type,
    affects_ledger, reason, previous_value, new_value
  ) VALUES (
    v_project.id, p_company_id, p_fiscal_period_id, p_actor_user_id,
    'annual_report_new_draft_created', false, p_reason,
    jsonb_build_object('current_version_id', v_prior),
    jsonb_build_object('status', 'draft', 'annual_report_locked', false)
  ) RETURNING id INTO v_event;

  FOR v_old IN SELECT * FROM public.arsredovisning_signature_requests
    WHERE company_id = p_company_id AND fiscal_period_id = p_fiscal_period_id FOR UPDATE
  LOOP
    v_replacement := gen_random_uuid();
    INSERT INTO public.annual_report_signature_history
      (id, company_id, fiscal_period_id, prior_version_id, new_draft_event_id, replacement_request_id, old_signature)
    VALUES (v_old.id, p_company_id, p_fiscal_period_id, v_prior, v_event, v_replacement, to_jsonb(v_old));
    DELETE FROM public.arsredovisning_signature_requests WHERE id = v_old.id;
    INSERT INTO public.arsredovisning_signature_requests
      (id, user_id, company_id, fiscal_period_id, role, signer_name, signer_personnummer_encrypted,
       signer_personnummer_hash, status)
    VALUES (v_replacement, v_old.user_id, p_company_id, p_fiscal_period_id, v_old.role, v_old.signer_name,
            v_old.signer_personnummer_encrypted, v_old.signer_personnummer_hash, 'pending');
  END LOOP;
  UPDATE public.arsredovisning_narratives SET
    report_date = NULL, agm_date = NULL, agm_accounts_adopted = false,
    agm_result_disposition_decision = NULL, certificate_signer_name = NULL,
    certificate_signer_role = NULL, certificate_signed_at = NULL
  WHERE company_id = p_company_id AND fiscal_period_id = p_fiscal_period_id;
  RETURN jsonb_build_object('project_id', v_project.id, 'status', 'draft');
END;
$$;
REVOKE ALL ON FUNCTION public.create_new_annual_report_draft(uuid, uuid, uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_new_annual_report_draft(uuid, uuid, uuid, text)
  TO authenticated, service_role;

COMMIT;
