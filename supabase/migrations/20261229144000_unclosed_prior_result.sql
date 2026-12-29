-- F73. Display only. Never infer a missing profit from a balance-sheet gap.
CREATE FUNCTION public.unclosed_prior_result(p_company_id uuid, p_period_start date)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  SELECT COALESCE(sum(l.credit_amount - l.debit_amount), 0)
    FROM public.fiscal_periods p
    JOIN public.journal_entries e ON e.fiscal_period_id = p.id AND e.company_id = p.company_id
    JOIN public.journal_entry_lines l ON l.journal_entry_id = e.id
   WHERE p.company_id = p_company_id AND p.period_end < p_period_start
     AND NOT p.is_closed AND (p.locked_at IS NOT NULL OR p.ledger_locked)
     AND e.status IN ('posted','reversed')
     AND left(l.account_number, 1) BETWEEN '3' AND '8';
$$;
REVOKE ALL ON FUNCTION public.unclosed_prior_result(uuid,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unclosed_prior_result(uuid,date) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
