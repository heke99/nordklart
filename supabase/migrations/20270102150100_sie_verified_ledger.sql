-- SIE. Keep all original entries and all reversal links. Scope is recorded
-- by the finalizer, never inferred from the size or net result of the year.
ALTER TABLE public.sie_imports ADD COLUMN IF NOT EXISTS source_scope text
  CHECK (source_scope IN ('balances', 'vouchers', 'year'));

-- Retain the identity/session checks and the existing posting engine. Take
-- its advisory lock before inspecting the staging rows and opening pointer.
CREATE OR REPLACE FUNCTION public.finalize_sie_import(
  p_company_id uuid, p_import_id uuid, p_user_id uuid, p_options jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
  v_import public.sie_imports%ROWTYPE;
  v_period public.fiscal_periods%ROWTYPE;
  v_session public.sie_parse_sessions%ROWTYPE;
  v_company_org text;
  v_identity text;
  v_result jsonb;
  v_replaces uuid := nullif(p_options->>'replaces_import_id', '')::uuid;
  v_expected jsonb := coalesce(p_options->'expected_opening_lines', p_options#>'{opening_balance,lines}');
  v_opening_id uuid;
  v_opening_count integer;
  v_next_period public.fiscal_periods%ROWTYPE;
  v_closing_id uuid;
  v_capital_account text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_company_id::text || ':sie_import'));
  SELECT si.* INTO v_import FROM public.sie_imports si
  WHERE si.id = p_import_id AND si.company_id = p_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SIE_IMPORT_NOT_FOUND'; END IF;

  SELECT coalesce(c.org_number, cs.org_number),
         CASE WHEN c.entity_type = 'enskild_firma' THEN '2010' ELSE '2099' END
  INTO v_company_org, v_capital_account
  FROM public.companies c
  LEFT JOIN public.company_settings cs ON cs.company_id = c.id
  WHERE c.id = p_company_id;
  v_identity := public.compare_sie_company_identity(v_import.org_number, v_company_org);
  IF v_identity <> 'match' THEN
    RAISE EXCEPTION 'SIE_COMPANY_IDENTITY_%', upper(v_identity) USING ERRCODE = '23514';
  END IF;

  IF v_import.parse_session_id IS NOT NULL THEN
    SELECT ps.* INTO v_session FROM public.sie_parse_sessions ps
    WHERE ps.id = v_import.parse_session_id AND ps.company_id = p_company_id FOR UPDATE;
    IF NOT FOUND OR v_session.status <> 'staged' OR v_session.expires_at <= now()
       OR v_session.file_hash <> v_import.file_hash OR v_session.identity_status <> 'match'
       OR v_session.replace_import_id IS DISTINCT FROM v_replaces THEN
      RAISE EXCEPTION 'SIE_PARSE_SESSION_INVALID_AT_FINALIZE' USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT fp.* INTO v_period FROM public.fiscal_periods fp
  WHERE fp.company_id = p_company_id AND fp.id = v_import.fiscal_period_id FOR UPDATE;
  IF v_period.ledger_locked THEN RAISE EXCEPTION 'SIE_PERIOD_LOCKED: Året är låst.'; END IF;
  IF v_replaces IS DISTINCT FROM v_import.replaces_import_id OR (v_replaces IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.sie_imports old
    WHERE old.id = v_replaces AND old.company_id = p_company_id
      AND old.fiscal_period_id = v_import.fiscal_period_id
      AND old.fiscal_year_start = v_import.fiscal_year_start AND old.fiscal_year_end = v_import.fiscal_year_end
  )) THEN
    RAISE EXCEPTION 'SIE_REPLACE_TARGET_MISMATCH: Den tidigare importen måste avse samma företag och år.';
  END IF;

  PERFORM 1 FROM public.sie_import_staging s
    WHERE s.company_id = p_company_id AND s.import_id = p_import_id FOR UPDATE;
  IF v_import.sie_type < 4 AND (FOUND OR p_options ? 'next_period_ob') THEN
    RAISE EXCEPTION 'SIE_CONTINUITY: Endast ingående balans kan bokföras från saldounderlag.';
  END IF;
  IF v_replaces IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.sie_import_staging s
    WHERE s.company_id = p_company_id AND s.import_id = p_import_id
      AND coalesce(s.voucher->>'source_type','import') <> 'opening_balance'
  ) AND EXISTS (
    SELECT 1 FROM public.journal_entries e
    WHERE e.company_id = p_company_id AND e.sie_import_id = v_replaces
      AND e.status = 'posted' AND e.source_type NOT IN ('opening_balance','storno')
  ) THEN
    RAISE EXCEPTION 'SIE_CONTINUITY: Årets verifikationer saknas i den nya filen. Importera ett fullständigt år.';
  END IF;
  IF p_options ? 'next_period_ob' THEN
    SELECT fp.* INTO v_next_period FROM public.fiscal_periods fp
    WHERE fp.company_id = p_company_id AND fp.period_start > v_period.period_end
    ORDER BY fp.period_start LIMIT 1 FOR UPDATE;
    IF v_next_period.ledger_locked THEN
      RAISE EXCEPTION 'SIE_NEXT_PERIOD_LOCKED: Nästa år är låst.';
    END IF;
    IF v_next_period.period_start <> v_period.period_end + 1 THEN
      RAISE EXCEPTION 'SIE_CONTINUITY: Nästa år måste börja dagen efter räkenskapsårets slut.';
    END IF;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.sie_import_staging s
    WHERE s.company_id = p_company_id AND s.import_id = p_import_id
    GROUP BY s.voucher->>'external_reference' HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'SIE_DUPLICATE_VOUCHER: Flera verifikationer i samma fil har samma serie, nummer och datum.';
  END IF;
  -- Idempotency applies only to the same entry in a retry, never to a
  -- conflicting new voucher sharing an external reference.
  IF EXISTS (
    SELECT 1 FROM public.sie_import_staging s
    JOIN public.journal_entries e ON e.company_id = s.company_id AND e.sie_import_id = s.import_id
      AND e.external_reference = s.voucher->>'external_reference'
    WHERE s.company_id = p_company_id AND s.import_id = p_import_id
      AND (e.entry_date IS DISTINCT FROM (s.voucher->>'entry_date')::date
        OR e.description IS DISTINCT FROM s.voucher->>'description'
        OR e.source_type IS DISTINCT FROM coalesce(s.voucher->>'source_type', 'import')
        OR (SELECT jsonb_agg(jsonb_build_array(l.account_number,l.debit_amount,l.credit_amount,l.line_description,
          l.cost_center,l.project,l.dimensions) ORDER BY l.sort_order)
          FROM public.journal_entry_lines l WHERE l.journal_entry_id = e.id)
          IS DISTINCT FROM
          (SELECT jsonb_agg(jsonb_build_array(r->>'account_number',coalesce((r->>'debit_amount')::numeric,0),
            coalesce((r->>'credit_amount')::numeric,0),r->>'line_description',nullif(r->>'cost_center',''),
            nullif(r->>'project',''),r->'dimensions') ORDER BY position)
           FROM jsonb_array_elements(s.voucher->'lines') WITH ORDINALITY AS lines(r,position)))
  ) THEN
    RAISE EXCEPTION 'SIE_DUPLICATE_VOUCHER: Den bokförda verifikationen har annat innehåll.';
  END IF;

  -- An unrelated opening survives replacement. Compare it below instead
  -- of posting a second opening (or silently ignoring different amounts).
  IF v_replaces IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.journal_entries e
    WHERE e.company_id = p_company_id AND e.fiscal_period_id = v_period.id
      AND e.source_type = 'opening_balance' AND e.status = 'posted'
      AND e.sie_import_id IS DISTINCT FROM v_replaces
  ) THEN
    p_options := p_options - 'opening_balance';
  END IF;

  v_result := public.__finalize_sie_import_identity_core_20260729(
    p_company_id, p_import_id, p_user_id, p_options
  );

  -- The opening can come from #VER or #IB. A #VER opening must be linked
  -- too, otherwise exports and reports count it as a movement.
  SELECT count(*)::integer, min(e.id::text)::uuid INTO v_opening_count, v_opening_id
  FROM public.journal_entries e
  WHERE e.company_id = p_company_id AND e.fiscal_period_id = v_period.id
    AND e.source_type = 'opening_balance' AND e.status = 'posted';
  IF v_opening_count > 1 THEN
    RAISE EXCEPTION 'SIE_CONTINUITY: Flera ingående balanser. Stäm av mot föregående års bokslut.';
  END IF;
  IF v_replaces IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.journal_entries old
    WHERE old.company_id = p_company_id AND old.sie_import_id = v_replaces
      AND old.source_type = 'opening_balance' AND old.fiscal_period_id <> v_period.id
      AND old.fiscal_period_id IS DISTINCT FROM (v_result->>'next_period_id')::uuid
  ) THEN
    RAISE EXCEPTION 'SIE_CONTINUITY: Nästa års ingående balans försvinner vid bytet.';
  END IF;
  IF v_opening_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.journal_entries e
    JOIN public.journal_entry_lines l ON l.journal_entry_id = e.id
    WHERE e.company_id = p_company_id AND e.id = v_opening_id
      AND (e.entry_date <> v_period.period_start OR l.account_number !~ '^[12]')
  ) THEN
    RAISE EXCEPTION 'SIE_CONTINUITY: Ingående balans kräver balanskonton på första dagen.';
  END IF;

  IF v_replaces IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.journal_entries old
    JOIN public.journal_entry_lines l ON l.journal_entry_id = old.id
    WHERE old.company_id = p_company_id AND old.sie_import_id = v_replaces
      AND old.source_type = 'opening_balance' AND old.fiscal_period_id = v_period.id
      AND NOT EXISTS (
        SELECT 1 FROM public.journal_entry_lines n WHERE n.journal_entry_id = v_opening_id
          AND n.account_number = l.account_number GROUP BY n.account_number
        HAVING sum(n.debit_amount - n.credit_amount) <> 0
      )
    GROUP BY l.account_number HAVING sum(l.debit_amount - l.credit_amount) <> 0
  ) THEN
    RAISE EXCEPTION 'SIE_CONTINUITY: Ingående poster försvinner vid bytet. Kontrollera öppningssaldona i den nya filen.';
  END IF;
  IF v_expected IS NOT NULL AND EXISTS (
    WITH expected AS (
      SELECT line->>'account_number' AS account_number,
        sum(coalesce((line->>'debit_amount')::numeric,0) - coalesce((line->>'credit_amount')::numeric,0)) AS amount
      FROM jsonb_array_elements(v_expected) line GROUP BY 1
    ), actual AS (
      SELECT l.account_number, sum(l.debit_amount - l.credit_amount) AS amount
      FROM public.journal_entry_lines l WHERE l.journal_entry_id = v_opening_id GROUP BY 1
    )
    SELECT 1 FROM expected FULL JOIN actual USING (account_number)
    WHERE coalesce(expected.amount,0) <> coalesce(actual.amount,0)
  ) THEN
    RAISE EXCEPTION 'SIE_CONTINUITY: Filens ingående balans stämmer inte med den kvarvarande öppningen.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.journal_entries e WHERE e.id = v_opening_id
      AND e.company_id = p_company_id AND e.sie_import_id = p_import_id
  ) THEN
    UPDATE public.fiscal_periods SET opening_balance_entry_id = v_opening_id, opening_balances_set = true
    WHERE company_id = p_company_id AND id = v_period.id AND opening_balance_entry_id IS DISTINCT FROM v_opening_id;
    UPDATE public.sie_imports SET opening_balance_entry_id = v_opening_id
    WHERE company_id = p_company_id AND id = p_import_id AND opening_balance_entry_id IS DISTINCT FROM v_opening_id;
  END IF;

  SELECT e.id INTO v_closing_id FROM public.journal_entries e
  WHERE e.company_id = p_company_id AND e.fiscal_period_id = v_period.id
    AND e.sie_import_id = p_import_id AND e.status = 'posted' AND e.source_type = 'year_end_closing';
  IF v_closing_id IS NOT NULL AND (NOT EXISTS (
    SELECT 1 FROM public.journal_entries e
    JOIN public.journal_entry_lines l ON l.journal_entry_id = e.id
    WHERE e.company_id = p_company_id AND e.id = v_closing_id AND e.entry_date = v_period.period_end
    HAVING count(*) FILTER (WHERE l.account_number = v_capital_account) = 1
      AND count(*) FILTER (WHERE l.account_number ~ '^[3-8]') = count(*) - 1
      AND count(*) > 1 AND count(*) = count(DISTINCT l.account_number)
  ) OR EXISTS (
    SELECT 1 FROM public.journal_entries e
    JOIN public.journal_entry_lines l ON l.journal_entry_id = e.id
    WHERE e.company_id = p_company_id AND e.fiscal_period_id = v_period.id
      AND e.status IN ('posted','reversed') AND l.account_number ~ '^[3-8]'
    GROUP BY l.account_number HAVING sum(l.debit_amount - l.credit_amount) <> 0
  )) THEN
    RAISE EXCEPTION 'SIE_RESULT_TRANSFER: Resultatöverföringen stämmer inte med företagsformen och årets resultatkonton.';
  END IF;

  UPDATE public.sie_imports SET source_scope = CASE
    WHEN v_import.sie_type < 4 THEN 'balances' ELSE p_options->>'source_scope' END
  WHERE id = p_import_id AND company_id = p_company_id;
  IF v_import.parse_session_id IS NOT NULL THEN
    UPDATE public.sie_parse_sessions SET sie_import_id = p_import_id
    WHERE id = v_import.parse_session_id AND company_id = p_company_id;
  END IF;
  RETURN v_result;
END;
$function$;

-- Reuse a verified imported closing, keeping the existing permission checks,
-- preview hashes, state transitions and post-close continuity checks. Fail
-- migration if the live core no longer has the expected insertion points.
DO $migration$
DECLARE
  body text := pg_get_functiondef('public.__execute_year_end_closing_preview_core_20260730(uuid,uuid,uuid,text,jsonb)'::regprocedure);
  before_lines text := $anchor$  SELECT jsonb_agg(jsonb_build_object(
    'account_number', balance.account_number,
    'debit_amount', CASE WHEN balance.net < 0$anchor$;
  after_lines text := $anchor$    'Årsbokslut ' || v_period.name, 'year_end_closing', 'A', v_closing_lines
  );$anchor$;
BEGIN
  IF position('AND si.fiscal_period_id = p_fiscal_period_id' IN body) > 0 THEN RETURN; END IF;
  IF position(before_lines IN body) = 0 OR position(after_lines IN body) = 0 THEN
    RAISE EXCEPTION 'SIE: unexpected closing function definition';
  END IF;
  body := replace(body, before_lines, $patch$  SELECT e.id INTO v_closing_entry_id
  FROM public.journal_entries e
  JOIN public.sie_imports si ON si.company_id = e.company_id AND si.id = e.sie_import_id
  WHERE e.company_id = p_company_id AND e.fiscal_period_id = p_fiscal_period_id
    AND e.status = 'posted' AND e.source_type = 'year_end_closing'
    AND e.entry_date = v_period.period_end AND si.status = 'completed'
    AND si.fiscal_period_id = p_fiscal_period_id
    AND EXISTS (SELECT 1 FROM public.journal_entry_lines l
      WHERE l.journal_entry_id = e.id AND l.account_number = v_closing_account);
  IF v_closing_entry_id IS NULL THEN
$patch$ || before_lines);
  EXECUTE replace(body, after_lines, after_lines || E'\n  END IF;');
END;
$migration$;

DO $migration$
DECLARE
  body text := pg_get_functiondef('public.year_end_db_blockers(uuid,uuid)'::regprocedure);
  anchor text := '  IF NOT v_period.is_closed AND v_period.opening_balance_entry_id IS NULL THEN';
BEGIN
  IF position('sie_balances_only' IN body) > 0 THEN RETURN; END IF;
  IF position(anchor IN body) = 0 THEN RAISE EXCEPTION 'SIE: unexpected readiness function definition'; END IF;
  body := replace(body, anchor, $patch$  IF NOT v_period.is_closed AND EXISTS (
    SELECT 1 FROM public.sie_imports si WHERE si.company_id = p_company_id
      AND si.fiscal_period_id = p_fiscal_period_id AND si.status = 'completed'
      AND (si.sie_type < 4 OR si.source_scope = 'balances')
  ) THEN
    RETURN QUERY SELECT 'sie_balances_only'::text,
      'Saldounderlag saknar årets verifikationer. Ersätt importen med en komplett SIE4 innan bokslut.'::text, 1;
  END IF;

  -- Existing imports are immutable. Surface older replacements with a
  -- missing opening for correction before locking their year.
  IF NOT v_period.is_closed AND v_period.opening_balance_entry_id IS NULL AND EXISTS (
    SELECT 1 FROM public.sie_imports si
    JOIN public.journal_entries old ON old.company_id = si.company_id
      AND old.sie_import_id = si.replaces_import_id AND old.fiscal_period_id = si.fiscal_period_id
    WHERE si.company_id = p_company_id AND si.fiscal_period_id = p_fiscal_period_id
      AND si.status = 'completed' AND old.source_type = 'opening_balance'
  ) THEN
    RETURN QUERY SELECT 'continuity_failed'::text,
      'Den ersatta SIE-importens ingående balans saknas. Stäm av mot föregående år innan bokslut.'::text, 1;
  END IF;

$patch$ || anchor);
  -- The new year's result on 2099 is separate from the carried amount.
  -- Reversed originals and their storno still cancel each other.
  body := replace(body,
    $anchor$AND j.status IN ('posted', 'reversed') AND l.account_number = '2099'$anchor$,
    $patch$AND j.status IN ('posted', 'reversed') AND l.account_number = '2099'
         AND NOT (j.status = 'posted' AND j.source_type = 'year_end_closing' AND j.sie_import_id IS NOT NULL)$patch$);
  EXECUTE body;
END;
$migration$;
