-- Å2. Use the append-only record rather than today's staged status.
-- Do not infer order from UUIDs when multiple updates share the last timestamp.
WITH runs AS (
  SELECT id, company_id, fiscal_period_id, started_at
  FROM public.year_end_runs WHERE error_code='YE_NOT_READY'
), events AS (
  SELECT r.*, a.record_id, a.created_at, a.new_state, a.action,
    max(a.created_at) OVER (PARTITION BY r.id,a.record_id) latest
  FROM runs r JOIN public.audit_log a ON a.company_id=r.company_id
  WHERE a.table_name='year_end_staged_adjustments' AND a.created_at<=r.started_at
    AND coalesce(a.new_state,a.old_state)->>'fiscal_period_id'=r.fiscal_period_id::text
), last_events AS (
  SELECT *,count(*) OVER (PARTITION BY id,record_id) matches FROM events WHERE created_at=latest
), staged AS (
  SELECT * FROM last_events WHERE matches=1 AND new_state->>'status'='included_in_preview'
), impacts AS (
  SELECT c.id,m.control_category,
    sum(coalesce((l->>'debit_amount')::numeric,0)-coalesce((l->>'credit_amount')::numeric,0)) AS delta
  FROM staged c CROSS JOIN LATERAL jsonb_array_elements(c.new_state->'journal_lines') l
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
  GROUP BY 1,2
)
SELECT (SELECT count(*) FROM events) events,
  (SELECT count(*) FROM last_events WHERE matches>1) ties,
  (SELECT count(*) FROM staged) included,
  (SELECT count(*) FROM runs r JOIN public.year_end_previews p
    ON p.company_id=r.company_id AND p.fiscal_period_id=r.fiscal_period_id
    AND p.generated_at<=r.started_at AND p.expires_at>r.started_at) preview_window,
  count(*) FILTER (WHERE abs(delta)>=0.01 AND control_category='tax_accounts') affected_tax_controls,
  count(*) FILTER (WHERE abs(delta)>=0.01) affected_controls
FROM impacts;
