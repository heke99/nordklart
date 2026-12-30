-- F13, F71, F100, F101, R4, D2. Totals only. Verify each relation is visible
-- in the authorized reporting context before interpreting an empty result.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10s';
SELECT
  row_security_active('public.employees') AS staff_filtered,
  row_security_active('public.agi_declarations') AS agi_filtered,
  row_security_active('public.arsredovisning_submissions') AS filings_filtered,
  (SELECT count(*) FROM public.employees) staff,
  (SELECT count(*) FROM public.employees WHERE is_active) active_staff,
  (SELECT count(*) FROM public.agi_declarations) declarations,
  (SELECT count(*) FROM public.agi_declarations WHERE tax_payment_file_generated_at IS NOT NULL) tax_file_marks,
  (SELECT count(*) FROM public.agi_declarations WHERE tax_paid_at IS NOT NULL) paid_marks,
  (SELECT count(*) FROM public.salary_runs WHERE payment_file_generated_at IS NOT NULL AND payment_file_format='bg_lb') lb_salary_marks,
  (SELECT count(*) FROM public.arsredovisning_submissions) submissions,
  (SELECT count(*) FROM public.annual_report_versions) versions,
  (SELECT count(*) FROM public.annual_report_projects) projects,
  (SELECT count(*) FROM public.fiscal_periods WHERE period_end <> (date_trunc('month', period_end::timestamptz) + interval '1 month -1 day')::date) invalid_periods,
  (SELECT count(*) FROM public.company_invitations WHERE role NOT IN ('admin','member','viewer','accountant','auditor')) invalid_roles;
SELECT conname,convalidated,pg_get_constraintdef(oid) AS rule
FROM pg_constraint WHERE conrelid IN ('public.fiscal_periods'::regclass,'public.company_invitations'::regclass)
  AND conname IN ('fiscal_period_end_last_of_month','company_invitations_role_check');

-- F72. Number of posted opening vouchers with split balance accounts.
SELECT count(*) AS repeated_accounts, count(DISTINCT id) AS affected_opening_vouchers
FROM (
  SELECT j.id,l.account_number
  FROM public.journal_entries j JOIN public.journal_entry_lines l ON l.journal_entry_id=j.id
  WHERE j.status='posted' AND j.source_type='opening_balance' AND left(l.account_number,1) IN ('1','2')
  GROUP BY j.id,l.account_number HAVING count(*)>1
) split_lines;
ROLLBACK;
