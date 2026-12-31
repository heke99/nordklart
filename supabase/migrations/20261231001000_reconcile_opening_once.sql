-- A linked opening restates the preceding ledger. Counting earlier vouchers
-- again doubles carried cash, equity and subledger controls. Keep the existing
-- signs, FX exclusion, snapshot formats and permission boundaries. A corrected
-- set of rows must produce a fresh fingerprint, never reuse the old attestation.
CREATE FUNCTION public.__year_end_ledger_start(p_company_id uuid, p_as_of date)
RETURNS date LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp
AS $$
  SELECT coalesce(max(fp.period_start), '-infinity'::date)
  FROM public.fiscal_periods fp
  JOIN public.journal_entries j ON j.id = fp.opening_balance_entry_id
    AND j.company_id = fp.company_id AND j.fiscal_period_id = fp.id
  WHERE fp.company_id = p_company_id AND fp.period_start <= p_as_of
    AND j.entry_date = fp.period_start AND j.source_type = 'opening_balance'
    AND j.status = 'posted' AND j.reversed_by_id IS NULL;
$$;
REVOKE ALL ON FUNCTION public.__year_end_ledger_start(uuid,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.__year_end_ledger_start(uuid,date) TO service_role;

-- Based on 20260728143000_year_end_manual_cash_reconciliation.sql
CREATE OR REPLACE FUNCTION public.__year_end_cash_ledger_snapshot(
  p_company_id uuid,
  p_ledger_account text,
  p_balance_date date
) RETURNS TABLE (
  ledger_balance numeric,
  snapshot_hash text,
  ledger_line_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
-- Supabase installs pgcrypto in the extensions schema. Keep both public and
-- extensions visible so digest() resolves correctly regardless of where the
-- extension is installed.
SET search_path = public, extensions, pg_temp
AS $$
  WITH rows AS (
    SELECT
      jel.id,
      je.id AS journal_entry_id,
      je.entry_date,
      je.status,
      round(jel.debit_amount, 2) AS debit_amount,
      round(jel.credit_amount, 2) AS credit_amount
    FROM public.journal_entry_lines jel
    JOIN public.journal_entries je ON je.id = jel.journal_entry_id
    WHERE je.company_id = p_company_id
      AND je.entry_date BETWEEN public.__year_end_ledger_start(p_company_id, p_balance_date) AND p_balance_date
      AND je.status IN ('posted', 'reversed')
      AND jel.account_number = p_ledger_account
  ),
  aggregate AS (
    SELECT
      round(coalesce(sum(debit_amount - credit_amount), 0), 2) AS balance,
      count(*)::integer AS line_count,
      coalesce(
        string_agg(
          concat_ws(
            '|',
            id::text,
            journal_entry_id::text,
            entry_date::text,
            status,
            debit_amount::text,
            credit_amount::text
          ),
          E'\n' ORDER BY entry_date, journal_entry_id, id
        ),
        ''
      ) AS canonical_rows
    FROM rows
  )
  SELECT
    aggregate.balance,
    encode(
      digest(
        convert_to(
          concat_ws(
            '|',
            p_company_id::text,
            p_ledger_account,
            p_balance_date::text,
            aggregate.line_count::text,
            aggregate.canonical_rows
          ),
          'UTF8'
        ),
        'sha256'::text
      ),
      'hex'::text
    ),
    aggregate.line_count
  FROM aggregate;
$$;

-- Based on 20260729161000_historical_ar_ap_support_ledgers.sql
CREATE OR REPLACE FUNCTION public.__year_end_control_ledger_snapshot(
  p_company_id uuid,
  p_control_category text,
  p_as_of_date date
) RETURNS TABLE (
  ledger_balance numeric,
  snapshot_hash text,
  ledger_line_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
  WITH ledger_rows AS (
    SELECT
      jel.id,
      je.id AS journal_entry_id,
      je.entry_date,
      jel.account_number,
      round(jel.debit_amount, 2) AS debit_amount,
      round(jel.credit_amount, 2) AS credit_amount
    FROM public.journal_entry_lines jel
    JOIN public.journal_entries je ON je.id = jel.journal_entry_id
    JOIN public.year_end_control_accounts ca
      ON ca.company_id = p_company_id
     AND ca.control_category = p_control_category
     AND ca.account_number = jel.account_number
     AND ca.active
    WHERE je.company_id = p_company_id
      AND je.entry_date BETWEEN public.__year_end_ledger_start(p_company_id, p_as_of_date) AND p_as_of_date
      AND je.status IN ('posted', 'reversed')
  ),
  aggregated AS (
    SELECT
      round(coalesce(sum(
        CASE
          WHEN p_control_category IN (
            'supplier_payables', 'equity_accounts', 'tax_accounts', 'vat_accounts'
          )
            THEN credit_amount - debit_amount
          ELSE debit_amount - credit_amount
        END
      ), 0), 2) AS balance,
      count(*)::integer AS line_count,
      coalesce(string_agg(
        concat_ws(
          '|',
          id::text,
          journal_entry_id::text,
          entry_date::text,
          account_number,
          debit_amount::text,
          credit_amount::text
        ),
        E'\n' ORDER BY entry_date, journal_entry_id, id
      ), '') AS canonical_rows
    FROM ledger_rows
  )
  SELECT
    aggregated.balance,
    encode(
      digest(
        convert_to(
          concat_ws(
            '|',
            p_company_id::text,
            p_control_category,
            p_as_of_date::text,
            aggregated.line_count::text,
            aggregated.canonical_rows
          ),
          'UTF8'
        ),
        'sha256'::text
      ),
      'hex'::text
    ),
    aggregated.line_count
  FROM aggregated;
$$;

-- Based on 20260730110000_canonical_historical_year_end_workpapers.sql
CREATE OR REPLACE FUNCTION public.__year_end_workpaper_category_snapshot(
  p_company_id uuid,
  p_fiscal_period_id uuid,
  p_category text
) RETURNS TABLE (
  ledger_amount numeric,
  account_numbers text[],
  account_breakdown jsonb,
  snapshot_fingerprint text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH period AS (
    SELECT fp.period_end
    FROM public.fiscal_periods fp
    WHERE fp.id = p_fiscal_period_id
      AND fp.company_id = p_company_id
  ),
  mapped_accounts AS (
    SELECT yeca.account_number
    FROM public.year_end_control_accounts yeca
    WHERE yeca.company_id = p_company_id
      AND yeca.active
      AND yeca.control_category = CASE p_category
        WHEN 'customer_receivables' THEN 'customer_receivables'
        WHEN 'supplier_payables' THEN 'supplier_payables'
        WHEN 'bank' THEN 'bank_accounts'
        WHEN 'cash' THEN 'bank_accounts'
        WHEN 'equity' THEN 'equity_accounts'
        WHEN 'tax' THEN 'tax_accounts'
        WHEN 'vat' THEN 'vat_accounts'
        ELSE '__range_based__'
      END
      AND (
        p_category <> 'cash'
        OR yeca.account_number LIKE '19%'
      )
  ),
  ledger_rows AS (
    SELECT
      jel.account_number,
      round(sum(
        CASE
          WHEN p_category IN (
            'supplier_payables', 'equity', 'tax', 'vat', 'loans', 'other_liabilities'
          ) THEN jel.credit_amount - jel.debit_amount
          WHEN p_category = 'accruals' AND jel.account_number LIKE '2%'
            THEN jel.credit_amount - jel.debit_amount
          ELSE jel.debit_amount - jel.credit_amount
        END
      ), 2) AS amount
    FROM public.journal_entry_lines jel
    JOIN public.journal_entries je ON je.id = jel.journal_entry_id
    CROSS JOIN period p
    WHERE je.company_id = p_company_id
      AND je.entry_date BETWEEN public.__year_end_ledger_start(p_company_id, p.period_end) AND p.period_end
      AND je.status IN ('posted', 'reversed')
      AND (
        jel.account_number IN (SELECT ma.account_number FROM mapped_accounts ma)
        OR (p_category = 'fixed_assets' AND jel.account_number BETWEEN '1000' AND '1399')
        OR (p_category = 'accruals' AND (
          jel.account_number BETWEEN '1700' AND '1799'
          OR jel.account_number BETWEEN '2900' AND '2999'
        ))
        OR (p_category = 'loans' AND jel.account_number BETWEEN '2300' AND '2399')
        OR (p_category = 'other_receivables' AND jel.account_number BETWEEN '1600' AND '1699')
        OR (p_category = 'other_liabilities' AND jel.account_number BETWEEN '2400' AND '2899'
          AND NOT EXISTS (
            SELECT 1
            FROM public.year_end_control_accounts excluded
            WHERE excluded.company_id = p_company_id
              AND excluded.active
              AND excluded.account_number = jel.account_number
          )
        )
      )
    GROUP BY jel.account_number
  ),
  aggregated AS (
    SELECT
      round(coalesce(sum(lr.amount), 0), 2) AS total,
      coalesce(array_agg(lr.account_number ORDER BY lr.account_number), '{}') AS accounts,
      coalesce(
        jsonb_agg(
          jsonb_build_object('account_number', lr.account_number, 'amount', lr.amount)
          ORDER BY lr.account_number
        ),
        '[]'::jsonb
      ) AS breakdown,
      coalesce(
        string_agg(lr.account_number || ':' || lr.amount::text, '|' ORDER BY lr.account_number),
        'empty'
      ) AS fingerprint_input
    FROM ledger_rows lr
  )
  SELECT
    a.total,
    a.accounts,
    a.breakdown,
    md5(concat_ws('|', p_company_id::text, p_fiscal_period_id::text, p_category, a.fingerprint_input))
  FROM aggregated a;
$$;

-- Based on 20261229153100_reconcile_open_items_before_fx.sql
CREATE OR REPLACE FUNCTION public.__year_end_db_blockers_core_20260728(p_company_id uuid, p_fiscal_period_id uuid)
 RETURNS TABLE(code text, message text, detail_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_period public.fiscal_periods%ROWTYPE;
  v_cash record;
  v_count integer;
  v_bank_total numeric;
  v_gl_movement numeric;
  v_difference numeric;
  v_ar_open numeric;
  v_ap_open numeric;
  v_ar_gl numeric;
  v_ap_gl numeric;
  v_missing_fx integer;
BEGIN
  -- Preserve every existing canonical readiness check first.
  RETURN QUERY
  SELECT core.code, core.message, core.detail_count
  FROM public.__year_end_db_blockers_core_20260720(
    p_company_id,
    p_fiscal_period_id
  ) core;

  SELECT fp.* INTO v_period
  FROM public.fiscal_periods fp
  WHERE fp.id = p_fiscal_period_id
    AND fp.company_id = p_company_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Required canonical company facts. No legal-form or framework fallback is
  -- allowed in an economic close.
  IF EXISTS (
    SELECT 1
    FROM public.companies c
    WHERE c.id = p_company_id
      AND (
        nullif(btrim(c.name), '') IS NULL
        OR nullif(regexp_replace(coalesce(c.org_number, ''), '[^0-9]', '', 'g'), '') IS NULL
        OR c.entity_type IS NULL
        OR c.accounting_framework IS NULL
      )
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.company_settings cs
    WHERE cs.company_id = p_company_id
      AND cs.accounting_method IN ('accrual', 'cash')
  ) THEN
    RETURN QUERY SELECT
      'company_details_incomplete'::text,
      'Företagsuppgifter, juridisk form, regelverk eller bokföringsmetod saknas.'::text,
      1;
  END IF;

  -- A running sync means not all bank pages/transactions are known yet.
  SELECT count(*)::integer INTO v_count
  FROM public.bank_sync_runs bsr
  WHERE bsr.company_id = p_company_id
    AND bsr.status = 'running';
  IF v_count > 0 THEN
    RETURN QUERY SELECT
      'bank_sync_in_progress'::text,
      format('%s banksynkronisering(ar) pågår. Vänta tills alla sidor och transaktioner har behandlats.', v_count),
      v_count;
  END IF;

  -- Partial/failed/pending bank files must be explicitly resolved. Otherwise a
  -- close could succeed while an original bank statement is only half loaded.
  SELECT count(*)::integer INTO v_count
  FROM public.bank_file_imports bfi
  WHERE bfi.company_id = p_company_id
    AND bfi.status IN ('pending', 'processing', 'partial', 'failed');
  IF v_count > 0 THEN
    RETURN QUERY SELECT
      'bank_import_incomplete'::text,
      format('%s bankfilimport(er) är inte fullständigt slutförda.', v_count),
      v_count;
  END IF;

  -- Reconcile every enabled cash account. If the company predates the
  -- cash_accounts table, use the canonical 1930/SEK fallback exactly once.
  FOR v_cash IN
    SELECT ca.id, ca.currency, ca.ledger_account, ca.is_primary
    FROM public.cash_accounts ca
    WHERE ca.company_id = p_company_id
      AND ca.enabled
    UNION ALL
    SELECT null::uuid, 'SEK'::text, '1930'::text, true
    WHERE NOT EXISTS (
      SELECT 1 FROM public.cash_accounts ca2
      WHERE ca2.company_id = p_company_id AND ca2.enabled
    )
  LOOP
    SELECT count(*)::integer INTO v_count
    FROM public.transactions t
    WHERE t.company_id = p_company_id
      AND t.date BETWEEN v_period.period_start AND v_period.period_end
      AND coalesce(t.is_ignored, false) = false
      AND t.journal_entry_id IS NULL
      AND (
        (v_cash.id IS NULL AND coalesce(t.currency, 'SEK') = v_cash.currency)
        OR t.cash_account_id = v_cash.id
        OR (
          v_cash.id IS NOT NULL
          AND v_cash.is_primary
          AND t.cash_account_id IS NULL
          AND coalesce(t.currency, 'SEK') = v_cash.currency
        )
      );
    IF v_count > 0 THEN
      RETURN QUERY SELECT
        'bank_unmatched_transactions'::text,
        format('%s omatchade bankrader finns för konto %s.', v_count, v_cash.ledger_account),
        v_count;
    END IF;

    SELECT count(*)::integer INTO v_count
    FROM public.journal_entry_lines jel
    JOIN public.journal_entries je ON je.id = jel.journal_entry_id
    WHERE je.company_id = p_company_id
      AND je.entry_date BETWEEN v_period.period_start AND v_period.period_end
      AND je.status = 'posted'
      AND je.source_type IS DISTINCT FROM 'opening_balance'
      AND je.source_type IS DISTINCT FROM 'storno'
      AND je.source_type IS DISTINCT FROM 'correction'
      AND jel.account_number = v_cash.ledger_account
      AND NOT EXISTS (
        SELECT 1
        FROM public.transactions t
        WHERE t.company_id = p_company_id
          AND t.journal_entry_id = je.id
      );
    IF v_count > 0 THEN
      RETURN QUERY SELECT
        'bank_unmatched_gl_lines'::text,
        format('%s omatchade huvudboksrader finns på konto %s.', v_count, v_cash.ledger_account),
        v_count;
    END IF;

    SELECT round(coalesce(sum(t.amount), 0), 2) INTO v_bank_total
    FROM public.transactions t
    LEFT JOIN public.journal_entries linked_je
      ON linked_je.id = t.journal_entry_id
     AND linked_je.company_id = p_company_id
    WHERE t.company_id = p_company_id
      AND t.date BETWEEN v_period.period_start AND v_period.period_end
      AND (t.journal_entry_id IS NULL OR linked_je.status IS DISTINCT FROM 'reversed')
      AND (
        (v_cash.id IS NULL AND coalesce(t.currency, 'SEK') = v_cash.currency)
        OR t.cash_account_id = v_cash.id
        OR (
          v_cash.id IS NOT NULL
          AND v_cash.is_primary
          AND t.cash_account_id IS NULL
          AND coalesce(t.currency, 'SEK') = v_cash.currency
        )
      );

    SELECT round(coalesce(sum(jel.debit_amount - jel.credit_amount), 0), 2)
      INTO v_gl_movement
    FROM public.journal_entry_lines jel
    JOIN public.journal_entries je ON je.id = jel.journal_entry_id
    WHERE je.company_id = p_company_id
      AND je.entry_date BETWEEN v_period.period_start AND v_period.period_end
      AND je.status = 'posted'
      AND je.source_type IS DISTINCT FROM 'opening_balance'
      AND je.source_type IS DISTINCT FROM 'storno'
      AND je.source_type IS DISTINCT FROM 'correction'
      AND jel.account_number = v_cash.ledger_account;

    v_difference := round(coalesce(v_bank_total, 0) - coalesce(v_gl_movement, 0), 2);
    IF abs(v_difference) >= 0.01 THEN
      RETURN QUERY SELECT
        'bank_reconciliation_difference'::text,
        format('Bankavstämningen för konto %s har differensen %s kr.', v_cash.ledger_account, v_difference),
        0;
    END IF;
  END LOOP;

  -- An unresolved matching decision is a conflict even when net difference is
  -- zero. Two offsetting unresolved rows can therefore never pass readiness.
  SELECT count(*)::integer INTO v_count
  FROM public.transactions t
  WHERE t.company_id = p_company_id
    AND t.date BETWEEN v_period.period_start AND v_period.period_end
    AND t.journal_entry_id IS NULL
    AND coalesce(t.is_ignored, false) = false
    AND t.automation_status IN ('needs_review', 'failed');
  IF v_count > 0 THEN
    RETURN QUERY SELECT
      'bank_matching_conflicts'::text,
      format('%s bankmatchning(ar) kräver granskning eller har misslyckats.', v_count),
      v_count;
  END IF;

  -- Registered/approved AP documents dated in the year must have a posted
  -- registration voucher before close.
  SELECT count(*)::integer INTO v_count
  FROM public.supplier_invoices si
  WHERE si.company_id = p_company_id
    AND si.invoice_date <= v_period.period_end
    AND si.status IN ('registered', 'approved', 'partially_paid', 'overdue', 'disputed')
    AND si.registration_journal_entry_id IS NULL;
  IF v_count > 0 THEN
    RETURN QUERY SELECT
      'unbooked_supplier_invoices'::text,
      format('%s leverantörsfaktura/-or saknar bokförd registreringsverifikation.', v_count),
      v_count;
  END IF;

  -- Due accrual installments through balance date must be posted. A failed or
  -- pending due installment is not a warning; it changes the financial result.
  SELECT count(*)::integer INTO v_count
  FROM public.accrual_schedule_installments asi
  WHERE asi.company_id = p_company_id
    AND asi.period_month <= date_trunc('month', v_period.period_end)::date
    AND asi.status = 'pending';
  IF v_count > 0 THEN
    RETURN QUERY SELECT
      'accrual_installments_pending'::text,
      format('%s periodiseringspost(er) till och med balansdagen är inte bokförda.', v_count),
      v_count;
  END IF;

  -- AR/AP must use the same historical-open-item function as FX and aging.
  -- Missing FX rates fail closed instead of fabricating SEK zeroes.
  SELECT count(*)::integer INTO v_missing_fx
  FROM public.historical_open_items_at(p_company_id, v_period.period_end) hoi
  WHERE hoi.currency <> 'SEK'
    AND (hoi.exchange_rate IS NULL OR hoi.exchange_rate <= 0);
  IF v_missing_fx > 0 THEN
    RETURN QUERY SELECT
      'subledger_exchange_rate_missing'::text,
      format('%s öppna valutareskontraposter saknar verifierbar ursprungskurs.', v_missing_fx),
      v_missing_fx;
  END IF;

  SELECT
    round(coalesce(sum(
      CASE WHEN hoi.source_type = 'invoice'
        THEN hoi.open_amount * CASE WHEN hoi.currency = 'SEK' THEN 1 ELSE hoi.exchange_rate END
        ELSE 0 END
    ), 0), 2),
    round(coalesce(sum(
      CASE WHEN hoi.source_type = 'supplier_invoice'
        THEN hoi.open_amount * CASE WHEN hoi.currency = 'SEK' THEN 1 ELSE hoi.exchange_rate END
        ELSE 0 END
    ), 0), 2)
  INTO v_ar_open, v_ap_open
  FROM public.historical_open_items_at(p_company_id, v_period.period_end) hoi;

  SELECT
    round(coalesce(sum(CASE WHEN jel.account_number = '1510'
      THEN jel.debit_amount - jel.credit_amount ELSE 0 END), 0), 2),
    round(coalesce(sum(CASE WHEN jel.account_number = '2440'
      THEN jel.credit_amount - jel.debit_amount ELSE 0 END), 0), 2)
  INTO v_ar_gl, v_ap_gl
  FROM public.journal_entry_lines jel
  JOIN public.journal_entries je ON je.id = jel.journal_entry_id
  WHERE je.company_id = p_company_id
    AND je.entry_date BETWEEN public.__year_end_ledger_start(p_company_id, v_period.period_end) AND v_period.period_end
    AND je.status IN ('posted', 'reversed')
    AND jel.account_number IN ('1510', '2440')
    -- Open items above use original rates. Exclude only the current
    -- period's verified, active FX voucher from this comparison. Historical
    -- valuations and their reversals still offset each other in the ledger.
    AND NOT EXISTS (
      SELECT 1 FROM public.currency_revaluation_runs fx
      WHERE fx.company_id = p_company_id AND fx.fiscal_period_id = p_fiscal_period_id
        AND fx.status = 'posted' AND fx.entry_id = je.id
        AND je.source_type = 'currency_revaluation' AND je.status = 'posted'
    );

  IF abs(coalesce(v_ar_open, 0) - coalesce(v_ar_gl, 0)) >= 0.01 THEN
    RETURN QUERY SELECT
      'accounts_receivable_mismatch'::text,
      format('Kundreskontra (%s kr) stämmer inte mot konto 1510 (%s kr).', v_ar_open, v_ar_gl),
      0;
  END IF;

  IF abs(coalesce(v_ap_open, 0) - coalesce(v_ap_gl, 0)) >= 0.01 THEN
    RETURN QUERY SELECT
      'accounts_payable_mismatch'::text,
      format('Leverantörsreskontra (%s kr) stämmer inte mot konto 2440 (%s kr).', v_ap_open, v_ap_gl),
      0;
  END IF;

  RETURN;
EXCEPTION
  WHEN OTHERS THEN
    -- Fail closed. The caller sees a database error and execute_year_end_closing
    -- aborts its transaction; no check may degrade to an empty/green result.
    RAISE;
END;
$function$;

NOTIFY pgrst, 'reload schema';
