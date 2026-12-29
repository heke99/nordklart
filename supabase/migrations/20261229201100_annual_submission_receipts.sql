begin;
CREATE OR REPLACE FUNCTION public.sync_annual_report_submission_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_project public.annual_report_projects%ROWTYPE;
  v_version public.annual_report_versions%ROWTYPE;
  v_document_id uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.environment IS DISTINCT FROM NEW.environment OR
       (OLD.status IN ('registrerad','avslutad') AND OLD.status IS DISTINCT FROM NEW.status) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_DECISION_CONFLICT';
    END IF;
  END IF;
  -- Test and acceptance receipts cannot attest to a statutory filing.
  IF NEW.environment IS DISTINCT FROM 'prod' THEN RETURN NEW; END IF;
  IF NEW.status NOT IN (
    'uploaded', 'inkommen', 'forelagd', 'komplettering', 'registrerad', 'avslutad'
  ) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_project
  FROM public.annual_report_projects
  WHERE company_id = NEW.company_id AND fiscal_period_id = NEW.fiscal_period_id
  FOR UPDATE;
  IF NOT FOUND OR v_project.current_version_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_version
  FROM public.annual_report_versions
  WHERE id = v_project.current_version_id
  FOR UPDATE;
  v_document_id := coalesce(NEW.archived_document_id, NEW.dokument_id);
  IF v_document_id IS DISTINCT FROM v_version.ixbrl_document_id
     OR NEW.payload_hash IS DISTINCT FROM v_version.ixbrl_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_SUBMISSION_ARTIFACT_MISMATCH';
  END IF;

  -- Upload only places the document in the signer's own space. The
  -- authority has not acknowledged receipt yet. Keep the signed version.
  IF NEW.status = 'uploaded' THEN RETURN NEW; END IF;

  -- A closed case without registration is not evidence of registration.
  -- Retain the immutable version and require review before a new attempt.
  IF NEW.status = 'avslutad' THEN
    UPDATE public.annual_report_projects SET submission_blocked = true, updated_at = now()
      WHERE id = v_project.id AND status <> 'registered';
    RETURN NEW;
  END IF;

  IF NEW.status IN ('inkommen', 'forelagd', 'komplettering', 'registrerad')
     AND v_version.status = 'signed' THEN
    UPDATE public.annual_report_versions
    SET status = 'filed', filed_at = now()
    WHERE id = v_version.id
    RETURNING * INTO v_version;
    UPDATE public.annual_report_projects
    SET status = 'filed', annual_report_locked = true,
        submission_blocked = false, updated_at = now()
    WHERE id = v_project.id;
    INSERT INTO public.annual_report_audit_events(
      project_id, company_id, fiscal_period_id, actor_user_id, event_type,
      affects_ledger, report_version_id, document_hash, new_value
    ) VALUES (
      v_project.id, NEW.company_id, NEW.fiscal_period_id, NEW.user_id,
      'annual_report_filed', false, v_version.id, v_version.combined_sha256,
      jsonb_build_object('submission_id', NEW.id, 'submission_status', NEW.status)
    );
  END IF;

  IF NEW.status = 'registrerad' AND v_version.status = 'filed' THEN
    UPDATE public.annual_report_versions
    SET status = 'registered', registered_at = coalesce(NEW.registered_at, now())
    WHERE id = v_version.id
    RETURNING * INTO v_version;
    UPDATE public.annual_report_projects
    SET status = 'registered', annual_report_locked = true,
        submission_blocked = false, updated_at = now()
    WHERE id = v_project.id;
    INSERT INTO public.annual_report_audit_events(
      project_id, company_id, fiscal_period_id, actor_user_id, event_type,
      affects_ledger, report_version_id, document_hash, new_value
    ) VALUES (
      v_project.id, NEW.company_id, NEW.fiscal_period_id, NEW.user_id,
      'annual_report_registered', false, v_version.id, v_version.combined_sha256,
      jsonb_build_object('submission_id', NEW.id, 'submission_status', NEW.status)
    );
  END IF;
  RETURN NEW;
END;
$$;
revoke all on function public.sync_annual_report_submission_status() from public, anon, authenticated;
DROP TRIGGER sync_annual_report_submission_status ON public.arsredovisning_submissions;
CREATE TRIGGER sync_annual_report_submission_status
  AFTER INSERT OR UPDATE OF status, environment, payload_hash, archived_document_id, dokument_id
  ON public.arsredovisning_submissions
  FOR EACH ROW EXECUTE FUNCTION public.sync_annual_report_submission_status();

-- Keep the existing protection against replacing a version awaiting signature
-- without marking it as filed. Release on an explicit negative outcome.
CREATE OR REPLACE FUNCTION public.guard_pending_annual_report_upload()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF OLD.status = 'signed' AND NEW.status = 'draft' AND EXISTS (
    SELECT 1 FROM public.arsredovisning_submissions s
      JOIN public.annual_report_versions v ON v.id = OLD.current_version_id
      WHERE s.company_id = OLD.company_id AND s.fiscal_period_id = OLD.fiscal_period_id
        AND s.environment = 'prod' AND s.status = 'uploaded'
        AND coalesce(s.archived_document_id,s.dokument_id) = v.ixbrl_document_id
        AND s.payload_hash = v.ixbrl_sha256
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_AWAITING_SIGNATURE';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_pending_annual_report_upload() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_pending_annual_report_upload BEFORE UPDATE OF status ON public.annual_report_projects
  FOR EACH ROW EXECUTE FUNCTION public.guard_pending_annual_report_upload();
notify pgrst, 'reload schema';
commit;
