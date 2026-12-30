-- F12/F59. Compute the two levels in one snapshot, before PostgREST applies
-- its outer result limit. Reversed originals and their storno both participate.
BEGIN;
CREATE FUNCTION public.ledger_account_totals(
  p_company_id uuid, p_account_from text, p_account_to text,
  p_date_from date DEFAULT NULL, p_date_to date DEFAULT NULL,
  p_monthly boolean DEFAULT false
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, public
AS $$
  WITH lines AS (
    SELECT l.account_number, l.debit_amount, l.credit_amount,
      CASE WHEN p_monthly THEN to_char(e.entry_date, 'YYYY-MM') END AS month
    FROM public.journal_entries e
    JOIN public.journal_entry_lines l ON l.journal_entry_id = e.id
    WHERE e.company_id = p_company_id AND e.status IN ('posted', 'reversed')
      AND l.account_number BETWEEN p_account_from AND p_account_to
      AND (p_date_from IS NULL OR e.entry_date >= p_date_from)
      AND (p_date_to IS NULL OR e.entry_date <= p_date_to)
  ), grouped AS (
    SELECT account_number, month, grouping(month) AS whole_range,
      round(sum(debit_amount),2) AS debit, round(sum(credit_amount),2) AS credit,
      round(sum(debit_amount - credit_amount),2) AS net
    FROM lines GROUP BY GROUPING SETS ((account_number), (month, account_number))
  )
  SELECT jsonb_build_object('totals', coalesce(
    jsonb_agg(to_jsonb(g) - 'whole_range' - 'month' ORDER BY account_number)
      FILTER (WHERE whole_range = 1), '[]'::jsonb
  )) || CASE WHEN p_monthly THEN jsonb_build_object('monthly', coalesce(
    jsonb_agg(to_jsonb(g) - 'whole_range' ORDER BY month, account_number)
      FILTER (WHERE whole_range = 0), '[]'::jsonb
  )) ELSE '{}'::jsonb END
  FROM grouped g;
$$;

REVOKE ALL ON FUNCTION public.ledger_account_totals(uuid,text,text,date,date,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ledger_account_totals(uuid,text,text,date,date,boolean) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
