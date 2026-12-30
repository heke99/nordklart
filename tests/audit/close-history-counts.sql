-- Å2. Aggregate only. A present-day reconstruction is not an immutable snapshot.
-- Reproduce the five control mappings from 20260730110000 and the sign and
-- period rules in __year_end_control_ledger_snapshot. No identifiers or sums
-- are returned. The other workpaper categories do not join these controls.
WITH runs AS (
  SELECT r.company_id, r.started_at, fp.period_end, wp.category, wp.current_amount,
    CASE wp.category
      WHEN 'customer_receivables' THEN 'customer_receivables'
      WHEN 'supplier_payables' THEN 'supplier_payables'
      WHEN 'equity' THEN 'equity_accounts'
      WHEN 'tax' THEN 'tax_accounts'
      WHEN 'vat' THEN 'vat_accounts'
    END AS control
  FROM public.year_end_runs r
  JOIN public.fiscal_periods fp ON fp.company_id=r.company_id AND fp.id=r.fiscal_period_id
  JOIN public.year_end_historical_workpapers wp
    ON wp.company_id=r.company_id AND wp.fiscal_period_id=r.fiscal_period_id
  WHERE r.error_code='YE_NOT_READY' AND wp.status='sie_balance_accepted'
    AND wp.confirmed_at<=r.started_at AND wp.updated_at<=r.started_at
), comparisons AS (
  SELECT r.*, balances.*
  FROM runs r
  CROSS JOIN LATERAL (
    SELECT count(DISTINCT a.id) FILTER (WHERE a.active AND a.created_at<=r.started_at) mapped,
      count(DISTINCT a.id) FILTER (WHERE NOT a.active OR a.created_at>r.started_at) uncertain,
      count(*) FILTER (WHERE j.created_at<=r.started_at AND j.updated_at>r.started_at) edited,
      coalesce(sum(CASE WHEN r.category='customer_receivables'
        THEN round(l.debit_amount,2)-round(l.credit_amount,2)
        ELSE round(l.credit_amount,2)-round(l.debit_amount,2) END)
        FILTER (WHERE j.created_at<=r.started_at AND a.active AND a.created_at<=r.started_at),0) ledger
    FROM public.year_end_control_accounts a
    LEFT JOIN (public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id)
      ON j.company_id=a.company_id AND l.account_number=a.account_number
      AND j.entry_date<=r.period_end AND j.status IN ('posted','reversed')
    WHERE a.company_id=r.company_id AND a.control_category=r.control
  ) balances
)
SELECT count(*) confirmed, count(control) joined, count(*) FILTER (WHERE mapped>0) mapped_controls,
  count(*) FILTER (WHERE uncertain>0) uncertain_controls,
  count(*) FILTER (WHERE edited>0) controls_with_later_edits,
  count(*) FILTER (WHERE control IS NOT NULL AND current_amount IS NULL) missing_amount,
  count(*) FILTER (WHERE control IS NOT NULL AND abs(coalesce(current_amount,0)-ledger)>=0.01) discrepancies
FROM comparisons;
