-- Keep the parent lookup, journal_entries RLS and user_company_ids().
-- IS TRUE accepts exactly the same rows as the original WHERE clause,
-- including when membership is NULL. On PostgreSQL 17 it keeps the
-- uncorrelated membership set hashable instead of joining it per line.
-- Do not replace a site-specific predicate with the stock one.
-- Compare the installed predicate to the original parsed by this server.
-- pg_get_expr formatting varies across major PostgreSQL versions.
DO $$
DECLARE
  expected text;
  installed text;
BEGIN
  CREATE TEMP TABLE expected_line_policy_587 (journal_entry_id uuid) ON COMMIT DROP;
  CREATE POLICY original ON expected_line_policy_587 FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.journal_entries je
            WHERE je.id = expected_line_policy_587.journal_entry_id
              AND je.company_id IN (SELECT public.user_company_ids()))
  );
  SELECT replace(pg_get_expr(polqual, polrelid), 'expected_line_policy_587.', 'journal_entry_lines.')
    INTO expected FROM pg_policy
    WHERE polrelid = 'pg_temp.expected_line_policy_587'::regclass AND polname = 'original';

  SELECT pg_get_expr(polqual, polrelid) INTO installed FROM pg_policy
    WHERE polrelid = 'public.journal_entry_lines'::regclass
      AND polname = 'journal_entry_lines_select' AND polcmd = 'r';
  IF expected IS NULL OR installed IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'Unexpected journal_entry_lines_select definition. Review the installed policy before migration.';
  END IF;

  ALTER POLICY journal_entry_lines_select ON public.journal_entry_lines
    USING (
      EXISTS (
        SELECT 1 FROM public.journal_entries je
        WHERE je.id = journal_entry_lines.journal_entry_id
          AND (je.company_id IN (SELECT public.user_company_ids())) IS TRUE
      )
    );
END;
$$;
