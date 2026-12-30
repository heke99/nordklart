-- F106. A combined dissolution may race a monthly release between reading
-- the pending months and assigning its posted voucher. A filtered UPDATE
-- can then claim only a subset. Reject that whole statement so none of the
-- remaining months point at the voucher the losing worker will reverse.
CREATE FUNCTION public.check_accrual_claim_total() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
BEGIN
  IF EXISTS (
    WITH claims AS (
      SELECT n.company_id, n.schedule_id, n.journal_entry_id, sum(n.amount) AS amount
      FROM claimed_installments n JOIN previous_installments p ON p.id = n.id
      WHERE n.status = 'posted' AND p.status IS DISTINCT FROM 'posted'
      GROUP BY n.company_id, n.schedule_id, n.journal_entry_id
    )
    SELECT 1 FROM claims c
    LEFT JOIN public.accrual_schedules s
      ON s.company_id = c.company_id AND s.id = c.schedule_id AND s.status = 'active'
    LEFT JOIN public.journal_entries e
      ON e.company_id = c.company_id AND e.id = c.journal_entry_id
      AND e.source_id = s.id AND e.source_type = 'accrual' AND e.status = 'posted'
    WHERE e.id IS NULL OR c.amount IS DISTINCT FROM (
      SELECT sum(l.debit_amount) FROM public.journal_entry_lines l WHERE l.journal_entry_id = e.id
    )
  ) THEN
    RAISE EXCEPTION 'ACCRUAL_CLAIM_TOTAL_MISMATCH' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.check_accrual_claim_total() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER check_accrual_claim_total AFTER UPDATE ON public.accrual_schedule_installments
  REFERENCING OLD TABLE AS previous_installments NEW TABLE AS claimed_installments
  FOR EACH STATEMENT EXECUTE FUNCTION public.check_accrual_claim_total();
