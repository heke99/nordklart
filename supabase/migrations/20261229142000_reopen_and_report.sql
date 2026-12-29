-- F74 and F125. Keep existing grants and preserve posted history.
CREATE OR REPLACE FUNCTION public.request_fiscal_period_reopen(
  p_company_id uuid,
  p_fiscal_period_id uuid,
  p_actor_user_id uuid,
  p_reason text,
  p_requested_changes text[],
  p_annual_report_already_filed boolean,
  p_tax_return_already_filed boolean,
  p_designated_approver_name text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_period public.fiscal_periods%ROWTYPE;
  v_next_period public.fiscal_periods%ROWTYPE;
  v_project public.annual_report_projects%ROWTYPE;
  v_submission public.arsredovisning_submissions%ROWTYPE;
  v_request public.fiscal_period_reopen_requests%ROWTYPE;
  v_blocked boolean;
  v_period_snapshot jsonb;
  v_annual_report_snapshot jsonb;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_actor_user_id
     OR NOT EXISTS (
       SELECT 1 FROM public.resolve_company_access(p_company_id) access
       WHERE access.effective_role IN ('platform_admin', 'company_owner', 'company_admin', 'accountant')
         AND access.can_write
     ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'YEAR_END_REOPEN_ACCESS_DENIED';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) < 10
     OR coalesce(array_length(p_requested_changes, 1), 0) < 1
     OR length(trim(COALESCE(p_designated_approver_name, ''))) < 2 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'YEAR_END_REOPEN_REQUEST_INCOMPLETE';
  END IF;

  SELECT * INTO v_period
  FROM public.fiscal_periods
  WHERE id = p_fiscal_period_id AND company_id = p_company_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'YEAR_END_REOPEN_PERIOD_NOT_FOUND';
  END IF;
  IF NOT v_period.is_closed OR v_period.closing_entry_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'YEAR_END_REOPEN_PERIOD_NOT_CLOSED';
  END IF;

  SELECT * INTO v_project
  FROM public.annual_report_projects
  WHERE company_id = p_company_id AND fiscal_period_id = p_fiscal_period_id;
  SELECT * INTO v_next_period
  FROM public.fiscal_periods
  WHERE company_id = p_company_id AND previous_period_id = p_fiscal_period_id
  ORDER BY period_start ASC
  LIMIT 1;
  SELECT * INTO v_submission
  FROM public.arsredovisning_submissions
  WHERE company_id = p_company_id
    AND fiscal_period_id = p_fiscal_period_id
    AND status IN ('uploaded', 'inkommen', 'forelagd', 'komplettering', 'registrerad', 'avslutad')
  ORDER BY created_at DESC
  LIMIT 1;

  v_blocked := p_annual_report_already_filed OR v_submission.id IS NOT NULL;
  v_period_snapshot := to_jsonb(v_period) || jsonb_build_object(
    'next_period_id', v_next_period.id,
    'next_period_opening_balance_entry_id', v_next_period.opening_balance_entry_id
  );
  v_annual_report_snapshot := CASE
    WHEN v_project.id IS NULL THEN NULL
    ELSE to_jsonb(v_project) || jsonb_build_object(
      'detected_submission', CASE WHEN v_submission.id IS NULL THEN NULL ELSE to_jsonb(v_submission) END
    )
  END;

  INSERT INTO public.fiscal_period_reopen_requests(
    company_id, fiscal_period_id, reason, requested_changes,
    annual_report_already_filed, tax_return_already_filed,
    designated_approver_name, requested_by, status,
    period_snapshot, annual_report_snapshot,
    closing_entry_id, opening_balance_entry_id,
    error_code, error_message
  ) VALUES (
    p_company_id, p_fiscal_period_id, trim(p_reason), to_jsonb(p_requested_changes),
    v_blocked, p_tax_return_already_filed,
    trim(p_designated_approver_name), p_actor_user_id,
    CASE WHEN v_blocked THEN 'blocked' ELSE 'requested' END,
    v_period_snapshot, v_annual_report_snapshot,
    v_period.closing_entry_id, v_next_period.opening_balance_entry_id,
    CASE WHEN v_blocked THEN 'FILED_CORRECTION_FLOW_REQUIRED' ELSE NULL END,
    CASE WHEN v_blocked
      THEN 'Årsredovisningen är redan inlämnad eller registrerad och kräver särskilt rättelseflöde.'
      ELSE NULL
    END
  ) RETURNING * INTO v_request;

  INSERT INTO public.annual_report_audit_events(
    project_id, company_id, fiscal_period_id, actor_user_id, event_type,
    affects_ledger, previous_value, new_value, reason
  ) VALUES (
    v_project.id, p_company_id, p_fiscal_period_id, p_actor_user_id,
    CASE WHEN v_blocked THEN 'fiscal_period_reopen_blocked' ELSE 'fiscal_period_reopen_requested' END,
    true, v_period_snapshot,
    jsonb_build_object(
      'request_id', v_request.id,
      'status', v_request.status,
      'requested_changes', to_jsonb(p_requested_changes),
      'tax_return_already_filed', p_tax_return_already_filed
    ),
    trim(p_reason)
  );

  RETURN jsonb_build_object(
    'id', v_request.id,
    'status', v_request.status,
    'reason', v_request.reason,
    'requested_changes', to_jsonb(v_request.requested_changes),
    'designated_approver_name', v_request.designated_approver_name,
    'error_code', v_request.error_code,
    'error_message', v_request.error_message,
    'requested_at', v_request.requested_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.account_period_sums(
  p_company_id uuid,
  p_fiscal_period_id uuid,
  p_from_date date DEFAULT NULL,
  p_to_date date DEFAULT NULL,
  p_exclude_entry_id uuid DEFAULT NULL,
  p_exclude_source_types text[] DEFAULT NULL
)
RETURNS TABLE (account_number text, debit numeric, credit numeric)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.user_can_access_company_v2(p_company_id) THEN
    RAISE EXCEPTION 'no access to company' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT l.account_number, sum(l.debit_amount)::numeric, sum(l.credit_amount)::numeric
    FROM public.journal_entries je
    JOIN public.journal_entry_lines l ON l.journal_entry_id = je.id
   WHERE je.company_id = p_company_id
     AND je.fiscal_period_id = p_fiscal_period_id
     AND je.status IN ('posted', 'reversed')
     AND (p_from_date IS NULL OR je.entry_date >= p_from_date)
     AND (p_to_date IS NULL OR je.entry_date <= p_to_date)
     AND (p_exclude_entry_id IS NULL OR je.id <> p_exclude_entry_id)
     AND (p_exclude_source_types IS NULL OR je.source_type IS NULL OR je.source_type <> ALL (p_exclude_source_types))
     -- A reversed closing and its storno must be excluded together.
     AND (p_exclude_source_types IS NULL OR je.reverses_id IS NULL OR NOT EXISTS (
       SELECT 1 FROM public.journal_entries original
        WHERE original.id = je.reverses_id
          AND original.company_id = je.company_id
          AND original.source_type = ANY (p_exclude_source_types)
     ))
   GROUP BY l.account_number;
END;
$$;
