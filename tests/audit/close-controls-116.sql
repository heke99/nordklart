-- Å2. Aggregate only. A present-day reconstruction is not an immutable snapshot.
-- Reproduce the five control mappings from 20260730110000 and the sign and
-- period rules in __year_end_control_ledger_snapshot. No identifiers or sums
-- are returned. The other workpaper categories do not join these controls.
WITH papers AS (
  SELECT r.id,r.company_id,wp.pending_sie_import_id, r.started_at, fp.period_end, wp.category, wp.current_amount,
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
  FROM papers r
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
), runs AS (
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
    sum((CASE WHEN m.control_category='customer_receivables' THEN 1 ELSE -1 END) *
      (round(coalesce((l->>'debit_amount')::numeric,0),2)-round(coalesce((l->>'credit_amount')::numeric,0),2))) AS delta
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
), simulated AS (
 SELECT c.*,coalesce(i.delta,0) delta,
   abs(c.current_amount-c.ledger)>=0.01 AS before_adjustment,
   abs(c.current_amount-c.ledger-coalesce(i.delta,0))>=0.01 AS during_adjustment
 FROM comparisons c LEFT JOIN impacts i ON c.id=i.id AND c.control=i.control_category
 WHERE c.control IS NOT NULL
)
SELECT count(*) AS controls,
 count(*) FILTER(WHERE mapped>0 AND uncertain=0 AND edited=0 AND current_amount IS NOT NULL
    AND pending_sie_import_id IS NULL) AS complete_records,
 count(*) FILTER(WHERE before_adjustment) AS blocked_before,
 count(*) FILTER(WHERE during_adjustment) AS blocked_during,
 count(*) FILTER(WHERE during_adjustment AND category='tax') AS tax_blocked_during,
 (SELECT count(*) FROM public.year_end_runs WHERE error_code='YE_NOT_READY' AND technical_error=
 'YE_NOT_READY: Det importerade SIE-saldot är bekräftat som historiskt bokslutsunderlag. Ingen ny verifikation har skapats.') AS exact_single_message
FROM simulated;
