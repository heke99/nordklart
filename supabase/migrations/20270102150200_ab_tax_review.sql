-- Reconcile AB provisions and supersede stale approvals inside the existing
-- year-end transaction. No existing journal entries or approvals are rewritten.
CREATE OR REPLACE FUNCTION public.__year_end_control_ledger_snapshot(p_company_id uuid, p_control_category text, p_as_of_date date)
 RETURNS TABLE(ledger_balance numeric, snapshot_hash text, ledger_line_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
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
      -- Historical evidence covers the imported balances. The new, separately
      -- verified closing provision does not belong to that historical snapshot.
      AND NOT (
        p_control_category = 'tax_accounts'
        AND je.source_type = 'year_end_tax_adjustment'
        AND je.status = 'posted'
        AND EXISTS (
          SELECT 1
          FROM public.year_end_staged_adjustments a
          JOIN public.fiscal_periods f ON f.company_id = a.company_id AND f.id = a.fiscal_period_id
          WHERE a.company_id = p_company_id AND a.fiscal_period_id = je.fiscal_period_id
            AND a.posted_entry_id = je.id AND a.status = 'posted'
            AND f.period_end = p_as_of_date AND NOT f.is_closed
            AND ((a.adjustment_kind = 'bolagsskatt' AND jel.account_number = '2512')
              OR (a.adjustment_kind = 'sarskild_loneskatt' AND jel.account_number = '2514'))
        )
      )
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
$function$;

-- An imported voucher can combine the transfer with tax or other lines.
-- Cancel only 8999 against the transferred result, retaining all other lines.
CREATE OR REPLACE FUNCTION public.year_end_profit_disposition_proposal(p_company_id uuid, p_fiscal_period_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_period public.fiscal_periods%ROWTYPE;
  v_entity_type text;
  v_ib_retained numeric := 0;
  v_current_result numeric := 0;
  v_retained_movement numeric := 0;
  v_retained numeric;
  v_available numeric;
  v_fmt text := 'FM999G999G999G990D00';
BEGIN
  -- Tenant guard (20260924100000): anon/authenticated callers must have
  -- access to p_company_id; service_role / no-claims callers bypass by design.
  PERFORM public.assert_company_member_claims(p_company_id);

  SELECT fp.* INTO v_period
    FROM public.fiscal_periods fp
   WHERE fp.id = p_fiscal_period_id
     AND fp.company_id = p_company_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'YEAR_END_PROFIT_PROPOSAL_PERIOD_NOT_FOUND'
      USING ERRCODE = '22023';
  END IF;

  SELECT c.entity_type INTO v_entity_type FROM public.companies c WHERE c.id = p_company_id;
  IF v_entity_type IS DISTINCT FROM 'aktiebolag' THEN
    RETURN jsonb_build_object(
      'applicable', false,
      'current_year_result', 0,
      'retained_earnings', 0,
      'free_equity', 0,
      'available_for_distribution', 0,
      'proposed_dividend', 0,
      'carried_forward', 0,
      'proposal_text', 'Vinstdisposition upprättas endast för aktiebolag.'
    );
  END IF;

  IF v_period.opening_balance_entry_id IS NOT NULL THEN
    SELECT coalesce(sum(l.credit_amount - l.debit_amount), 0) INTO v_ib_retained
      FROM public.journal_entry_lines l
      JOIN public.journal_entries je ON je.id = l.journal_entry_id
     WHERE je.id = v_period.opening_balance_entry_id
       AND je.company_id = p_company_id
       AND l.account_number BETWEEN '2090' AND '2099';
  ELSE
    SELECT coalesce(sum(c.credit - c.debit), 0) INTO v_ib_retained
      FROM public.compute_prior_opening_balances(p_company_id, v_period.period_start) c
     WHERE c.account_number BETWEEN '2090' AND '2099';
  END IF;

  WITH year_vouchers AS (
    SELECT je.id
      FROM public.journal_entries je
     WHERE je.company_id = p_company_id
       AND je.fiscal_period_id = p_fiscal_period_id
       AND je.status IN ('posted', 'reversed')
       AND je.id IS DISTINCT FROM v_period.opening_balance_entry_id
       AND coalesce(je.source_type, '') NOT IN ('year_end', 'year_end_closing')
       AND NOT EXISTS (SELECT 1 FROM public.journal_entries original
         WHERE original.company_id = p_company_id AND original.id = je.reverses_id
           AND original.source_type IN ('year_end','year_end_closing'))
  )
  SELECT
    coalesce(sum(l.credit_amount - l.debit_amount)
      FILTER (WHERE l.account_number BETWEEN '3000' AND '8989'), 0),
    coalesce(sum(l.credit_amount - l.debit_amount)
      FILTER (WHERE l.account_number BETWEEN '2090' AND '2099'
                       OR l.account_number = '8999'), 0)
    INTO v_current_result, v_retained_movement
    FROM year_vouchers y
    JOIN public.journal_entry_lines l ON l.journal_entry_id = y.id;

  v_current_result := round(v_current_result, 2);
  v_retained := round(v_ib_retained + v_retained_movement, 2);
  v_available := round(v_retained + v_current_result, 2);

  RETURN jsonb_build_object(
    'applicable', true,
    'current_year_result', v_current_result,
    'retained_earnings', v_retained,
    -- Till årsstämmans förfogande: may be negative (ansamlad förlust).
    'free_equity', v_available,
    'available_for_distribution', greatest(v_available, 0),
    'proposed_dividend', 0,
    'carried_forward', v_available,
    'proposal_text', format(
      'Till årsstämmans förfogande står balanserat resultat %s kr och årets resultat %s kr, totalt %s kr. Styrelsen föreslår att %s kr balanseras i ny räkning.',
      to_char(v_retained, v_fmt),
      to_char(v_current_result, v_fmt),
      to_char(v_available, v_fmt),
      to_char(v_available, v_fmt)
    )
  );
END;
$function$;

-- Both preview creation and execution are service-only RPCs. The server
-- calculates the reviewed INK2 fields. Check them against the exact scoped
-- sources twice, first projected and then posted, before the transaction commits.
CREATE OR REPLACE FUNCTION public.__verify_ab_year_end_tax()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  evidence jsonb := NEW.payload->'abTax';
  facts jsonb;
  interest jsonb;
  rate numeric;
  reserve_rate numeric;
  income numeric;
  tax numeric;
  reserve numeric;
  taxable numeric;
  loss numeric;
  complex_income boolean;
  proposal jsonb;
  actor uuid;
  disposition public.year_end_profit_dispositions%ROWTYPE;
BEGIN
  IF NEW.status NOT IN ('active', 'executed') OR NOT EXISTS (
    SELECT 1 FROM public.companies WHERE id = NEW.company_id AND entity_type = 'aktiebolag'
  ) THEN RETURN NEW; END IF;
  SELECT r.corporate_tax_rate, r.periodiseringsfond_rate INTO STRICT rate, reserve_rate
  FROM public.fiscal_periods f JOIN public.year_end_rulesets r
    ON r.tax_year = extract(year FROM f.period_end) AND r.version = NEW.ruleset_version
  WHERE f.id = NEW.fiscal_period_id AND f.company_id = NEW.company_id;

  WITH lines AS (
    SELECT l.account_number AS account, l.debit_amount - l.credit_amount AS net
    FROM public.journal_entries e JOIN public.journal_entry_lines l ON l.journal_entry_id = e.id
    WHERE e.company_id = NEW.company_id AND e.fiscal_period_id = NEW.fiscal_period_id
      AND e.status IN ('posted','reversed') AND e.source_type NOT IN ('year_end','year_end_closing')
      AND NOT EXISTS (SELECT 1 FROM public.journal_entries original
        WHERE original.company_id = NEW.company_id AND original.id = e.reverses_id
          AND original.source_type IN ('year_end','year_end_closing'))
    UNION ALL
    SELECT l.account_number, coalesce(l.debit_amount,0) - coalesce(l.credit_amount,0)
    FROM public.year_end_staged_adjustments a
    CROSS JOIN LATERAL jsonb_to_recordset(a.journal_lines)
      AS l(account_number text, debit_amount numeric, credit_amount numeric)
    WHERE NEW.status = 'active' AND a.company_id = NEW.company_id
      AND a.fiscal_period_id = NEW.fiscal_period_id AND a.status IN ('approved','included_in_preview')
  ), balances AS (
    SELECT account, round(sum(net),2) AS net FROM lines GROUP BY account
  )
  SELECT coalesce(-sum(net) FILTER (WHERE account BETWEEN '3000' AND '8899'),0),
         coalesce(sum(net) FILTER (WHERE account = '8910'),0),
         coalesce(sum(net) FILTER (WHERE account = '8811'),0) +
           greatest(0,coalesce(sum(net) FILTER (WHERE account BETWEEN '8810' AND '8818' AND account <> '8811'),0)),
         bool_or(net <> 0 AND (
           account BETWEEN '8000' AND '8499' OR account IN
           ('8819','5982','6072','6342','6392','6982','6992','7622','7623','7632')))
  INTO income, tax, reserve, complex_income FROM balances;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'code',a.field_code,'amount',a.amount) ORDER BY a.id),'[]'),
         coalesce(sum(a.amount) FILTER (WHERE a.field_code = '7763'),0)
  INTO facts, loss
  FROM public.tax_declaration_adjustments a
  WHERE a.company_id = NEW.company_id AND a.fiscal_period_id = NEW.fiscal_period_id
    AND a.declaration_type = 'INK2' AND a.deleted_at IS NULL;
  IF EXISTS (
    SELECT 1 FROM public.tax_declaration_adjustments a
    WHERE a.company_id = NEW.company_id AND a.fiscal_period_id = NEW.fiscal_period_id
      AND a.declaration_type = 'INK2' AND a.deleted_at IS NULL
      AND ((a.requires_review AND a.approved_at IS NULL) OR
        (a.field_code IN ('7763','7671','7672') AND (a.amount < 0 OR trunc(a.amount) <> a.amount)))
  ) OR loss < (SELECT coalesce(sum((a->>'amount')::numeric),0) FROM jsonb_array_elements(facts) a
                WHERE a->>'code' IN ('7671','7672')) THEN
    RAISE EXCEPTION 'YE_READINESS_BLOCKED: tax_adjustments' USING ERRCODE = '55000';
  END IF;
  SELECT a.answer INTO interest FROM public.tax_declaration_questionnaire_answers a
  WHERE a.company_id = NEW.company_id AND a.fiscal_period_id = NEW.fiscal_period_id
    AND a.declaration_type = 'INK2' AND a.question_key = 'ink2_interest_v1'
    AND (NOT a.requires_review OR a.reviewed_at IS NOT NULL);

  IF evidence IS NULL THEN
    -- For simple direct calls, only a fully specified carryforward can reduce
    -- profit. Anything requiring an assessment must have a server review.
    IF complex_income OR interest IS NOT NULL OR EXISTS (
      SELECT 1 FROM public.journal_entries e JOIN public.journal_entry_lines l ON l.journal_entry_id = e.id
      WHERE e.company_id = NEW.company_id AND e.fiscal_period_id = NEW.fiscal_period_id
        AND e.source_type = 'opening_balance' AND e.status = 'posted'
        AND l.account_number BETWEEN '2110' AND '2139'
    ) OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(facts) a WHERE a->>'code' <> '7763'
    ) THEN
      RAISE EXCEPTION 'YE_READINESS_BLOCKED: tax_review_required' USING ERRCODE = '55000';
    END IF;
    taxable := trunc(income) - loss;
  ELSE
    taxable := (evidence->>'taxable')::numeric;
    IF taxable IS NULL OR (evidence->>'ledgerResult')::numeric IS DISTINCT FROM income
      OR (evidence->>'tax')::numeric IS DISTINCT FROM tax
      OR (evidence->>'alreadyReserved')::numeric IS DISTINCT FROM trunc(reserve)
      OR evidence->'adjustments' IS DISTINCT FROM facts
      OR evidence->'interest' IS DISTINCT FROM coalesce(interest, 'null'::jsonb) THEN
      RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'YE_ADJUSTMENTS_CHANGED',
        DETAIL = '{"code":"YE_ADJUSTMENTS_CHANGED"}';
    END IF;
  END IF;
  IF reserve < 0 OR reserve > floor(greatest(0, taxable + trunc(reserve)) * reserve_rate)
     OR tax <> floor(floor(greatest(0,taxable)/10) * 10 * rate) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'YE_READINESS_BLOCKED: corporate_tax',
      DETAIL = '{"code":"YE_NOT_READY","blocker":"tax_reconciliation"}';
  END IF;

  IF NEW.status = 'executed' THEN
    SELECT * INTO disposition FROM public.year_end_profit_dispositions d
    WHERE d.company_id = NEW.company_id AND d.fiscal_period_id = NEW.fiscal_period_id
      AND d.status IN ('approved','locked') FOR UPDATE;
    IF FOUND THEN
      proposal := public.year_end_profit_disposition_proposal(NEW.company_id, NEW.fiscal_period_id);
      IF disposition.current_year_result IS DISTINCT FROM (proposal->>'current_year_result')::numeric
        OR disposition.free_equity IS DISTINCT FROM (proposal->>'free_equity')::numeric THEN
        IF disposition.locked_at IS NOT NULL OR disposition.status = 'locked' THEN
          RAISE EXCEPTION 'YE_READINESS_BLOCKED: profit_disposition' USING ERRCODE = '55000';
        END IF;
        UPDATE public.year_end_profit_dispositions SET status = 'superseded'
        WHERE id = disposition.id AND company_id = NEW.company_id AND fiscal_period_id = NEW.fiscal_period_id;
        UPDATE public.dividend_proposals SET status = 'withdrawn'
        WHERE profit_disposition_id = disposition.id AND company_id = NEW.company_id
          AND fiscal_period_id = NEW.fiscal_period_id AND status = 'approved_for_annual_report';
        SELECT r.created_by INTO actor FROM public.year_end_runs r
        WHERE r.company_id = NEW.company_id AND r.fiscal_period_id = NEW.fiscal_period_id
          AND r.status = 'closed' ORDER BY r.committed_at DESC LIMIT 1;
        INSERT INTO public.audit_log(company_id, user_id, actor_id, action, table_name,
          record_id, old_state, new_state, description)
        VALUES (NEW.company_id, actor, actor, 'UPDATE', 'year_end_profit_dispositions',
          disposition.id, to_jsonb(disposition), proposal || '{"status":"superseded"}'::jsonb,
          'Bokslutet ändrade underlaget. Resultatdispositionen behöver godkännas på nytt.');
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.__verify_ab_year_end_tax() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER verify_ab_year_end_tax
  BEFORE INSERT OR UPDATE OF status ON public.year_end_previews
  FOR EACH ROW EXECUTE FUNCTION public.__verify_ab_year_end_tax();
