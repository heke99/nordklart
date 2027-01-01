-- NE reviews are bound to a single company, period and closing voucher.
-- A reviewed K3 annual report can be archived as a signed PDF only.
BEGIN;

ALTER TABLE public.arsredovisning_narratives
  ADD COLUMN IF NOT EXISTS k3_review jsonb
  CHECK (k3_review IS NULL OR jsonb_typeof(k3_review) = 'object');

CREATE OR REPLACE FUNCTION public.save_ne_review(
  p_company_id uuid, p_period_id uuid, p_expected_review_id text, p_answer jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp
AS $$
DECLARE
  v_period public.fiscal_periods%ROWTYPE;
  v_revision text;
  v_approve boolean := (p_answer->>'approved')::boolean;
BEGIN
  IF auth.uid() IS NULL OR public.user_can_write_company(p_company_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'NE_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_answer->'input') IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_answer->'approved') IS DISTINCT FROM 'boolean'
    OR coalesce((p_answer->'input'->>'reviewed')::boolean, false) IS DISTINCT FROM v_approve
    OR (p_answer->>'revision')::uuid IS NULL
    OR coalesce(p_answer->>'source', '') !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'NE_ANSWER_REQUIRED' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_period FROM public.fiscal_periods
    WHERE company_id = p_company_id AND id = p_period_id FOR UPDATE;
  IF NOT FOUND OR (v_approve AND (
    v_period.is_closed IS NOT TRUE OR v_period.ledger_locked IS NOT TRUE
    OR v_period.closing_entry_id IS NULL
    OR v_period.closing_entry_id IS DISTINCT FROM (p_answer->>'closingEntryId')::uuid
  )) THEN
    RAISE EXCEPTION 'NE_CLOSING_CHANGED' USING ERRCODE = '40001';
  END IF;

  SELECT answer->>'revision' INTO v_revision
    FROM public.tax_declaration_questionnaire_answers
    WHERE company_id = p_company_id AND fiscal_period_id = p_period_id
      AND declaration_type = 'NE' AND question_key = 'ne_complete_v1' FOR UPDATE;
  IF v_revision IS DISTINCT FROM p_expected_review_id THEN
    RAISE EXCEPTION 'NE_REVIEW_CHANGED' USING ERRCODE = '40001';
  END IF;
  RETURN public.save_tax_declaration(p_company_id, p_period_id, 'NE', '[]',
    jsonb_build_array(jsonb_build_object('question_key', 'ne_complete_v1',
      'answer', p_answer, 'requires_review', NOT v_approve)));
END;
$$;
REVOKE ALL ON FUNCTION public.save_ne_review(uuid, uuid, text, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_ne_review(uuid, uuid, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.finalize_annual_report_version(
  p_company_id uuid,
  p_fiscal_period_id uuid,
  p_actor_user_id uuid,
  p_expected_document_revision bigint,
  p_canonical_snapshot jsonb,
  p_formal_report_snapshot jsonb,
  p_core_amounts jsonb,
  p_validation_report jsonb,
  p_pdf_document_id uuid,
  p_ixbrl_document_id uuid,
  p_pdf_sha256 text,
  p_ixbrl_sha256 text,
  p_combined_sha256 text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_period public.fiscal_periods%ROWTYPE;
  v_project public.annual_report_projects%ROWTYPE;
  v_previous public.annual_report_versions%ROWTYPE;
  v_version public.annual_report_versions%ROWTYPE;
  v_next integer;
  v_signed_at timestamptz;
  v_pdf public.document_attachments%ROWTYPE;
  v_ixbrl public.document_attachments%ROWTYPE;
  v_k3 boolean := coalesce(p_canonical_snapshot->>'accounting_framework' = 'k3', false);
BEGIN
  IF coalesce(auth.role(), current_user::text) NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ANNUAL_REPORT_FINALIZATION_SERVICE_ONLY';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.resolve_company_access_for_user(p_actor_user_id, p_company_id) access
    WHERE access.can_write OR access.can_manage_platform
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ANNUAL_REPORT_ACCESS_DENIED';
  END IF;
  IF COALESCE(p_validation_report->>'preflight_status', '') <> 'passed'
     OR COALESCE((p_validation_report->>'blocking_issue_count')::integer, -1) <> 0
     OR (NOT v_k3 AND COALESCE((p_validation_report->>'pdf_ixbrl_match')::boolean, false) IS NOT TRUE) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_PREFLIGHT_REQUIRED';
  END IF;

  SELECT * INTO v_period
  FROM public.fiscal_periods
  WHERE id = p_fiscal_period_id AND company_id = p_company_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ANNUAL_REPORT_PERIOD_NOT_FOUND'; END IF;
  IF NOT (v_period.is_closed AND v_period.ledger_locked AND v_period.closing_entry_id IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_LEDGER_NOT_LOCKED';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.arsredovisning_signature_requests sr
    WHERE sr.company_id = p_company_id AND sr.fiscal_period_id = p_fiscal_period_id
  ) OR EXISTS (
    SELECT 1 FROM public.arsredovisning_signature_requests sr
    WHERE sr.company_id = p_company_id AND sr.fiscal_period_id = p_fiscal_period_id
      AND (sr.status <> 'signed' OR sr.signed_at IS NULL)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_SIGNATURES_INCOMPLETE';
  END IF;
  SELECT max(sr.signed_at) INTO v_signed_at
  FROM public.arsredovisning_signature_requests sr
  WHERE sr.company_id = p_company_id AND sr.fiscal_period_id = p_fiscal_period_id
    AND sr.status = 'signed';

  SELECT * INTO v_pdf
  FROM public.document_attachments
  WHERE id = p_pdf_document_id AND company_id = p_company_id
  FOR SHARE;
  IF NOT FOUND OR v_pdf.sha256_hash IS DISTINCT FROM p_pdf_sha256
     OR v_pdf.mime_type <> 'application/pdf' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_PDF_ARCHIVE_MISMATCH';
  END IF;
  IF v_k3 THEN
    IF p_validation_report->>'archive_format' IS DISTINCT FROM 'k3_pdf'
       OR p_ixbrl_document_id IS NOT NULL OR p_ixbrl_sha256 IS NOT NULL
       OR p_combined_sha256 IS DISTINCT FROM p_pdf_sha256
       OR p_formal_report_snapshot->>'framework' IS DISTINCT FROM 'k3'
       OR p_formal_report_snapshot IS DISTINCT FROM p_canonical_snapshot->'formal_report'
       OR p_canonical_snapshot->'k3_issues' IS DISTINCT FROM '[]'::jsonb
       OR p_canonical_snapshot->'k3_review'->'supported_scope_confirmed' IS DISTINCT FROM 'true'::jsonb
       OR NOT EXISTS (
         SELECT 1 FROM public.arsredovisning_narratives n
         WHERE n.company_id = p_company_id AND n.fiscal_period_id = p_fiscal_period_id
           AND n.report_framework = 'k3' AND n.k3_review = p_canonical_snapshot->'k3_review'
       ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_K3_ARCHIVE_MISMATCH';
    END IF;
  ELSE
    SELECT * INTO v_ixbrl
    FROM public.document_attachments
    WHERE id = p_ixbrl_document_id AND company_id = p_company_id
    FOR SHARE;
    IF NOT FOUND OR v_ixbrl.sha256_hash IS DISTINCT FROM p_ixbrl_sha256
       OR v_ixbrl.mime_type NOT IN ('application/xhtml+xml', 'text/html') THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_IXBRL_ARCHIVE_MISMATCH';
    END IF;
  END IF;

  INSERT INTO public.annual_report_projects(
    company_id, fiscal_period_id, status, annual_report_locked,
    preflight_status, blocking_issue_count, submission_blocked,
    created_by, updated_by
  ) VALUES (
    p_company_id, p_fiscal_period_id, 'draft', false,
    'not_run', 0, true, p_actor_user_id, p_actor_user_id
  )
  ON CONFLICT (company_id, fiscal_period_id) DO NOTHING;

  SELECT * INTO v_project
  FROM public.annual_report_projects
  WHERE company_id = p_company_id AND fiscal_period_id = p_fiscal_period_id
  FOR UPDATE;

  IF v_project.document_revision IS DISTINCT FROM p_expected_document_revision THEN
    RAISE EXCEPTION USING
      ERRCODE = '40001',
      MESSAGE = 'ANNUAL_REPORT_DOCUMENT_CHANGED_DURING_FINALIZATION',
      DETAIL = jsonb_build_object(
        'expected_document_revision', p_expected_document_revision,
        'actual_document_revision', v_project.document_revision
      )::text;
  END IF;

  IF v_project.status IN ('filed', 'registered') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_ALREADY_FILED';
  END IF;
  IF v_project.annual_report_locked AND v_project.status NOT IN ('draft', 'ready_for_finalization') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ANNUAL_REPORT_CREATE_NEW_VERSION_REQUIRED';
  END IF;

  SELECT * INTO v_previous
  FROM public.annual_report_versions
  WHERE project_id = v_project.id
    AND status IN ('final', 'signed')
    AND superseded_at IS NULL
  FOR UPDATE;

  SELECT COALESCE(max(version_number), 0) + 1 INTO v_next
  FROM public.annual_report_versions
  WHERE project_id = v_project.id;

  INSERT INTO public.annual_report_versions(
    project_id, company_id, fiscal_period_id, version_number, status,
    canonical_snapshot, formal_report_snapshot, core_amounts, validation_report,
    pdf_document_id, ixbrl_document_id, pdf_sha256, ixbrl_sha256,
    combined_sha256, finalized_by, finalized_at
  ) VALUES (
    v_project.id, p_company_id, p_fiscal_period_id, v_next, 'ready_for_finalization',
    p_canonical_snapshot, p_formal_report_snapshot, p_core_amounts, p_validation_report,
    p_pdf_document_id, p_ixbrl_document_id, p_pdf_sha256, p_ixbrl_sha256,
    p_combined_sha256, p_actor_user_id, now()
  ) RETURNING * INTO v_version;

  IF v_previous.id IS NOT NULL THEN
    UPDATE public.annual_report_versions
    SET status = 'superseded', superseded_at = now(), superseded_by_id = v_version.id
    WHERE id = v_previous.id;
  END IF;

  UPDATE public.annual_report_versions
  SET status = 'signed', signed_at = v_signed_at
  WHERE id = v_version.id
  RETURNING * INTO v_version;

  UPDATE public.annual_report_projects
  SET status = 'signed', annual_report_locked = true,
      preflight_status = 'passed', blocking_issue_count = 0,
      current_version_id = v_version.id, submission_blocked = v_k3,
      invalidated_reason = NULL, invalidated_at = NULL,
      updated_by = p_actor_user_id, updated_at = now()
  WHERE id = v_project.id;

  UPDATE public.annual_report_comparative_snapshots
  SET is_current = false, superseded_at = now()
  WHERE company_id = p_company_id
    AND source_fiscal_period_id = p_fiscal_period_id
    AND is_current AND superseded_at IS NULL;

  INSERT INTO public.annual_report_comparative_snapshots(
    company_id, source_fiscal_period_id, source_version_id, source_type,
    source_label, formal_report_snapshot, overview_snapshot,
    verified_by, verified_at
  ) VALUES (
    p_company_id, p_fiscal_period_id, v_version.id, 'final_report_snapshot',
    'Slutlig årsredovisning version ' || v_next,
    p_formal_report_snapshot,
    COALESCE(p_canonical_snapshot->'forvaltningsberattelse'->'flerarsoversikt', '[]'::jsonb),
    p_actor_user_id, now()
  );

  INSERT INTO public.annual_report_audit_events(
    project_id, company_id, fiscal_period_id, actor_user_id, event_type,
    affects_ledger, previous_value, new_value, report_version_id,
    document_hash, checks_run
  ) VALUES (
    v_project.id, p_company_id, p_fiscal_period_id, p_actor_user_id,
    'annual_report_finalized', false,
    CASE WHEN v_previous.id IS NULL THEN NULL ELSE jsonb_build_object('version_id', v_previous.id, 'status', v_previous.status) END,
    jsonb_build_object('version_id', v_version.id, 'version_number', v_next, 'status', 'signed'),
    v_version.id, p_combined_sha256, p_validation_report
  );

  RETURN jsonb_build_object(
    'project_id', v_project.id,
    'version_id', v_version.id,
    'version_number', v_next,
    'status', 'signed',
    'pdf_document_id', p_pdf_document_id,
    'ixbrl_document_id', p_ixbrl_document_id,
    'combined_sha256', p_combined_sha256
  );
END;
$$;
REVOKE ALL ON FUNCTION public.finalize_annual_report_version(
  uuid, uuid, uuid, bigint, jsonb, jsonb, jsonb, jsonb, uuid, uuid, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_annual_report_version(
  uuid, uuid, uuid, bigint, jsonb, jsonb, jsonb, jsonb, uuid, uuid, text, text, text
) TO service_role;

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
  IF v_version.ixbrl_document_id IS NULL OR v_version.ixbrl_sha256 IS NULL
     OR v_document_id IS DISTINCT FROM v_version.ixbrl_document_id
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
notify pgrst, 'reload schema';
commit;
