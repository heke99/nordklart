-- Å2. Reconstruct only the potential impact of surviving staged lines.
-- A later edit may have replaced the lines present at execution time.
WITH runs AS (
  SELECT r.company_id, r.fiscal_period_id, r.started_at, r.preview_id
  FROM public.year_end_runs r WHERE r.error_code='YE_NOT_READY'
), candidates AS (
  SELECT r.*, a.journal_lines, a.updated_at, a.posted_entry_id, a.status
  FROM runs r JOIN public.year_end_staged_adjustments a USING(company_id,fiscal_period_id)
  WHERE a.created_at<=r.started_at
), impacts AS (
  SELECT c.company_id,c.fiscal_period_id,c.started_at,m.control_category,
    sum(coalesce((l->>'debit_amount')::numeric,0)-coalesce((l->>'credit_amount')::numeric,0)) AS delta
  FROM candidates c CROSS JOIN LATERAL jsonb_array_elements(c.journal_lines) l
  JOIN public.year_end_control_accounts m ON m.company_id=c.company_id AND m.active
    AND m.created_at<=c.started_at AND m.account_number=l->>'account_number'
  JOIN public.year_end_historical_workpapers w ON w.company_id=c.company_id
    AND w.fiscal_period_id=c.fiscal_period_id AND w.confirmed_at<=c.started_at
    AND w.updated_at<=c.started_at AND w.status='sie_balance_accepted'
    AND m.control_category=CASE w.category
      WHEN 'customer_receivables' THEN 'customer_receivables'
      WHEN 'supplier_payables' THEN 'supplier_payables'
      WHEN 'equity' THEN 'equity_accounts'
      WHEN 'tax' THEN 'tax_accounts'
      WHEN 'vat' THEN 'vat_accounts'
    END
  GROUP BY 1,2,3,4
)
SELECT (SELECT count(*) FROM runs) failures,
  (SELECT count(*) FROM runs r JOIN public.year_end_previews p
     ON p.id=r.preview_id AND p.company_id=r.company_id AND p.fiscal_period_id=r.fiscal_period_id
     AND p.generated_at<=r.started_at) linked_previews,
  (SELECT count(*) FROM public.nordklart_schema_migrations WHERE version LIKE '20260730170000%') staging_versions,
  (SELECT count(*) FROM runs WHERE started_at >= (SELECT min(applied_at) FROM public.nordklart_schema_migrations
     WHERE version LIKE '20260730170000%')) after_staging,
  (SELECT count(*) FROM candidates) candidates,
  (SELECT count(*) FROM candidates WHERE updated_at>started_at) later_updates,
  (SELECT count(*) FROM candidates WHERE status='posted' AND posted_entry_id IS NOT NULL) currently_posted,
  count(*) FILTER (WHERE abs(delta)>=0.01) affected_controls
FROM impacts;
