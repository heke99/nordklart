-- An opening voucher can split one account over several lines. Pick the
-- first voucher per account, not the first line. Later opening vouchers
-- restate the prior balance. Movements on opening day still count.
CREATE OR REPLACE FUNCTION public.compute_prior_opening_balances(
  p_company_id uuid,
  p_period_start date
)
RETURNS TABLE (account_number text, debit numeric, credit numeric)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH earliest_ib AS (
    SELECT DISTINCT ON (l.account_number)
      l.account_number, j.entry_date,
      sum(l.debit_amount) AS debit, sum(l.credit_amount) AS credit
    FROM public.journal_entries j
    JOIN public.journal_entry_lines l ON l.journal_entry_id = j.id
    WHERE j.company_id = p_company_id
      AND j.entry_date < p_period_start
      AND j.status = 'posted' AND j.source_type = 'opening_balance'
      AND substr(l.account_number, 1, 1) BETWEEN '1' AND '2'
    GROUP BY l.account_number, j.entry_date, j.created_at, j.id
    ORDER BY l.account_number, j.entry_date, j.created_at, j.id
  ),
  movements AS (
    SELECT l.account_number, min(j.entry_date) AS first_date,
      sum(l.debit_amount) AS debit, sum(l.credit_amount) AS credit
    FROM public.journal_entries j
    JOIN public.journal_entry_lines l ON l.journal_entry_id = j.id
    WHERE j.company_id = p_company_id
      AND j.entry_date < p_period_start
      AND j.status = 'posted' AND j.source_type NOT IN ('opening_balance', 'storno')
      AND substr(l.account_number, 1, 1) BETWEEN '1' AND '2'
    GROUP BY l.account_number
  )
  SELECT coalesce(m.account_number, i.account_number)::text,
    coalesce(m.debit, 0) + CASE WHEN m.first_date < i.entry_date THEN 0 ELSE coalesce(i.debit, 0) END,
    coalesce(m.credit, 0) + CASE WHEN m.first_date < i.entry_date THEN 0 ELSE coalesce(i.credit, 0) END
  FROM movements m FULL JOIN earliest_ib i ON m.account_number = i.account_number;
$$;
NOTIFY pgrst, 'reload schema';
