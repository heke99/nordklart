-- Preserve the existing SIE, historical control and 2099 checks.
-- Reports derive an opening from older postings when no opening voucher
-- is linked. The close builds the successor from this period's vouchers
-- alone. Do not certify continuity when these bases would differ.
BEGIN;

CREATE OR REPLACE FUNCTION public.year_end_db_blockers(
  p_company_id uuid,
  p_fiscal_period_id uuid
) RETURNS TABLE (code text, message text, detail_count integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_period public.fiscal_periods%ROWTYPE;
  v_count integer;
  v_control record;
BEGIN
  SELECT fp.* INTO v_period
  FROM public.fiscal_periods fp
  WHERE fp.id = p_fiscal_period_id AND fp.company_id = p_company_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'YE_PERIOD_NOT_FOUND';
  END IF;

  RETURN QUERY
  SELECT core.code, core.message, core.detail_count
  FROM public.__year_end_db_blockers_historical_core_20260729(
    p_company_id, p_fiscal_period_id
  ) core
  WHERE core.code <> 'unfinished_sie_imports'
    AND NOT (
      core.code IN ('accounts_receivable_mismatch', 'accounts_payable_mismatch')
      AND EXISTS (
        SELECT 1
        FROM public.year_end_historical_workpapers wp
        JOIN public.sie_imports si
          ON si.id = wp.source_sie_import_id
         AND si.company_id = wp.company_id
         AND si.status = 'completed'
        CROSS JOIN LATERAL public.__year_end_workpaper_category_snapshot(
          p_company_id,
          p_fiscal_period_id,
          CASE core.code
            WHEN 'accounts_receivable_mismatch' THEN 'customer_receivables'
            ELSE 'supplier_payables'
          END
        ) snapshot
        WHERE wp.company_id = p_company_id
          AND wp.fiscal_period_id = p_fiscal_period_id
          AND wp.category = CASE core.code
            WHEN 'accounts_receivable_mismatch' THEN 'customer_receivables'
            ELSE 'supplier_payables'
          END
          AND wp.status IN (
            'automatically_reconciled', 'sie_balance_accepted',
            'external_evidence_verified', 'manually_adjusted',
            'imported_from_sie'
          )
          AND wp.pending_sie_import_id IS NULL
          AND wp.ledger_snapshot_fingerprint = snapshot.snapshot_fingerprint
          AND abs(coalesce(wp.current_amount, 0) - snapshot.ledger_amount) < 0.01
          AND (
            si.fiscal_period_id = p_fiscal_period_id
            OR (
              si.fiscal_year_start = v_period.period_start
              AND si.fiscal_year_end = v_period.period_end
            )
          )
      )
    );

  SELECT count(*)::integer INTO v_count
  FROM public.sie_imports si
  WHERE si.company_id = p_company_id
    AND si.status IN (
      'pending', 'validating', 'staged', 'importing',
      'partial', 'mapped', 'failed'
    )
    AND (
      si.fiscal_period_id = p_fiscal_period_id
      OR (
        si.fiscal_year_start IS NOT NULL
        AND si.fiscal_year_end IS NOT NULL
        AND daterange(si.fiscal_year_start, si.fiscal_year_end, '[]')
          && daterange(v_period.period_start, v_period.period_end, '[]')
      )
    );
  IF v_count > 0 THEN
    RETURN QUERY SELECT
      'unfinished_sie_imports'::text,
      format('%s SIE-import(er) är inte slutförda.', v_count),
      v_count;
  END IF;

  IF NOT v_period.is_closed AND v_period.opening_balance_entry_id IS NULL THEN
    SELECT count(*)::integer INTO v_count
    FROM public.compute_prior_opening_balances(p_company_id, v_period.period_start) AS b
    WHERE b.debit IS DISTINCT FROM b.credit;
    IF v_count > 0 THEN
      RETURN QUERY SELECT
        'derived_opening_balance_unverified'::text,
        'Tidigare bokföring ger ingående saldon men året saknar en kopplad ingående balans. Stäm av kontona mot föregående års utgående balans innan du stänger året. Bokför inte saldona dubbelt.'::text,
        v_count;
    END IF;
  END IF;

  -- Only check an actual posted opening on 2099, not a closed year where
  -- the closing entry itself legitimately leaves a balance on that account.
  -- Reversed originals and their counter-entries both contribute to net.
  IF NOT v_period.is_closed AND v_period.opening_balance_entry_id IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.companies c
       WHERE c.id = p_company_id AND c.entity_type = 'aktiebolag'
     ) AND EXISTS (
       SELECT 1
       FROM public.journal_entries j
       JOIN public.journal_entry_lines l ON l.journal_entry_id = j.id
       WHERE j.company_id = p_company_id AND j.fiscal_period_id = p_fiscal_period_id
         AND j.status IN ('posted', 'reversed') AND l.account_number = '2099'
       HAVING sum(l.credit_amount - l.debit_amount)
                FILTER (WHERE j.id = v_period.opening_balance_entry_id) <> 0
          AND sum(l.credit_amount - l.debit_amount) <> 0
     ) THEN
    RETURN QUERY SELECT
      'prior_result_on_2099'::text,
      'Konto 2099 har ett ingående saldo och är inte nollställt. Stäm av tidigare års resultat mot bokföringen och kontrollera omföringen innan du stänger året.'::text,
      1;
  END IF;

  FOR v_control IN
    SELECT * FROM public.year_end_control_status(p_company_id, p_fiscal_period_id)
    WHERE is_blocking
  LOOP
    RETURN QUERY SELECT
      v_control.control_code, v_control.message,
      greatest(v_control.evidence_count, 1);
  END LOOP;
END;
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';
