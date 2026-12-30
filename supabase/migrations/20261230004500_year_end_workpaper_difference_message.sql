-- Å2. Preserve 20260924100000's access check, calculations, blocking rules
-- and API shape. A previous confirmation must not mask a current difference.
BEGIN;

CREATE OR REPLACE FUNCTION public.year_end_control_status(p_company_id uuid, p_fiscal_period_id uuid)
 RETURNS TABLE(control_code text, control_category text, status text, ledger_amount numeric, supporting_register_amount numeric, difference numeric, source_type text, verification_method text, evidence_count integer, is_stale boolean, is_blocking boolean, message text, available_actions jsonb, metadata jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- Tenant guard (20260924100000).
  SELECT public.assert_company_member_claims(p_company_id);
  SELECT
    core.control_code,
    core.control_category,
    CASE
      WHEN wp.id IS NULL THEN core.status
      WHEN wp.status = 'imported_from_sie'
        AND core.status IN ('completion_required', 'manual_verification_required')
        THEN 'imported_from_sie'
      WHEN wp.status IN (
        'automatically_reconciled',
        'sie_balance_accepted',
        'external_evidence_verified',
        'manually_adjusted'
      ) AND abs(coalesce(wp.current_amount, 0) - coalesce(core.ledger_amount, 0)) < 0.01
        THEN wp.status
      WHEN wp.status IN ('actual_difference', 'blocking_accounting_error')
        OR abs(coalesce(wp.current_amount, 0) - coalesce(core.ledger_amount, 0)) >= 0.01
        THEN 'actual_difference'
      ELSE core.status
    END AS status,
    core.ledger_amount,
    CASE
      WHEN wp.status = 'imported_from_sie' AND core.status = 'reconciled'
        THEN core.supporting_register_amount
      WHEN wp.status = 'imported_from_sie'
        AND core.status IN ('completion_required', 'manual_verification_required')
        THEN NULL
      WHEN wp.id IS NOT NULL THEN wp.current_amount
      ELSE core.supporting_register_amount
    END AS supporting_register_amount,
    CASE
      WHEN wp.status = 'imported_from_sie' AND core.status = 'reconciled'
        THEN core.difference
      WHEN wp.status = 'imported_from_sie'
        AND core.status IN ('completion_required', 'manual_verification_required')
        THEN NULL
      WHEN wp.id IS NOT NULL
        THEN round(wp.current_amount - core.ledger_amount, 2)
      ELSE core.difference
    END AS difference,
    CASE
      WHEN wp.status = 'imported_from_sie' AND core.status = 'reconciled'
        THEN core.source_type
      ELSE coalesce(wp.source_type, core.source_type)
    END AS source_type,
    CASE
      WHEN wp.status = 'imported_from_sie' AND core.status = 'reconciled'
        THEN core.verification_method
      ELSE coalesce(wp.verification_method, core.verification_method)
    END AS verification_method,
    core.evidence_count,
    core.is_stale OR wp.pending_sie_import_id IS NOT NULL AS is_stale,
    CASE
      WHEN wp.id IS NULL THEN core.is_blocking
      WHEN wp.status = 'imported_from_sie'
        AND core.status IN ('completion_required', 'manual_verification_required')
        THEN true
      WHEN wp.status IN ('actual_difference', 'blocking_accounting_error')
        OR abs(coalesce(wp.current_amount, 0) - coalesce(core.ledger_amount, 0)) >= 0.01
        OR wp.pending_sie_import_id IS NOT NULL
        THEN true
      WHEN wp.status IN (
        'automatically_reconciled',
        'sie_balance_accepted',
        'external_evidence_verified',
        'manually_adjusted'
      ) THEN false
      ELSE core.is_blocking
    END AS is_blocking,
    CASE
      WHEN wp.pending_sie_import_id IS NOT NULL
        THEN 'En ny SIE-import avviker från tidigare godkänt underlag. Välj vilket värde som ska gälla.'
      WHEN wp.status = 'imported_from_sie'
        AND core.status IN ('completion_required', 'manual_verification_required')
        THEN format(
          '%s enligt importerad SIE: %s kr. Historiskt detaljregister saknas i Nordklart; bekräfta saldot eller verifiera ett externt underlag.',
          CASE core.control_category
            WHEN 'customer_receivables' THEN 'Kundfordringar'
            WHEN 'supplier_payables' THEN 'Leverantörsskulder'
            WHEN 'equity' THEN 'Eget kapital'
            WHEN 'tax' THEN 'Skatt'
            WHEN 'vat' THEN 'Moms'
            ELSE core.control_category
          END,
          to_char(coalesce(core.ledger_amount, 0), 'FM999G999G999G990D00')
        )
      WHEN wp.status IN (
        'automatically_reconciled', 'sie_balance_accepted',
        'external_evidence_verified', 'manually_adjusted'
      ) AND abs(coalesce(wp.current_amount, 0) - coalesce(core.ledger_amount, 0)) >= 0.01
        THEN 'Bokslutsunderlaget avviker från huvudboken. Stäm av differensen innan du går vidare.'
      WHEN wp.status = 'sie_balance_accepted'
        THEN 'Det importerade SIE-saldot är bekräftat som historiskt bokslutsunderlag. Ingen ny verifikation har skapats.'
      WHEN wp.status = 'automatically_reconciled'
        THEN 'Kontrollen är automatiskt avstämd från huvudboken.'
      WHEN wp.status = 'manually_adjusted'
        THEN 'Bokslutsunderlaget är manuellt kompletterat utan att huvudboken skrivits om.'
      WHEN wp.status = 'actual_difference'
        THEN 'Två faktiska värden skiljer sig. Förklara differensen eller skapa en korrigeringsverifikation om huvudboken är fel.'
      ELSE core.message
    END AS message,
    CASE
      WHEN wp.status = 'imported_from_sie'
        AND core.status IN ('completion_required', 'manual_verification_required')
        THEN jsonb_build_array(
          'accept_sie_balance',
          'verify_external_evidence',
          'adjust_workpaper'
        )
      WHEN wp.pending_sie_import_id IS NOT NULL
        THEN jsonb_build_array('resolve_reimport_conflict')
      ELSE core.available_actions
    END AS available_actions,
    core.metadata || CASE
      WHEN wp.id IS NULL THEN '{}'::jsonb
      ELSE jsonb_build_object(
        'workpaper_id', wp.id,
        'workpaper_status', wp.status,
        'source_sie_import_id', wp.source_sie_import_id,
        'account_numbers', to_jsonb(wp.account_numbers),
        'support_register_available', wp.support_register_available,
        'pending_sie_import_id', wp.pending_sie_import_id,
        'pending_imported_amount', wp.pending_imported_amount,
        'requires_confirmation', wp.status = 'imported_from_sie',
        'requires_accounting_correction', wp.status IN (
          'actual_difference', 'blocking_accounting_error'
        )
      )
    END AS metadata
  FROM public.__year_end_control_status_workpaper_core_20260730(
    p_company_id, p_fiscal_period_id
  ) core
  LEFT JOIN public.year_end_historical_workpapers wp
    ON wp.company_id = p_company_id
   AND wp.fiscal_period_id = p_fiscal_period_id
   AND wp.category = CASE core.control_category
     WHEN 'customer_receivables' THEN 'customer_receivables'
     WHEN 'supplier_payables' THEN 'supplier_payables'
     WHEN 'equity' THEN 'equity'
     WHEN 'tax' THEN 'tax'
     WHEN 'vat' THEN 'vat'
     ELSE '__not_a_workpaper_control__'
   END;
$function$;

COMMIT;
