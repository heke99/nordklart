-- Aggregate recheck of Å1, D2, Å2, R3 and R4. Requires an authorized connection.
BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SET LOCAL lock_timeout='500ms';
WITH prices AS (
 SELECT pv.stripe_price_id FROM public.platform_products p
 JOIN public.platform_price_plans pp ON p.id=pp.product_id
 JOIN public.platform_plan_versions pv ON pv.plan_id=pp.id
 WHERE p.status='active' AND pp.status='active' AND pv.status='active' AND pv.effective_from<=now()
 AND (pp.code IN ('company_start','company_plus','company_pro','agency_start','agency_plus','agency_pro') OR p.product_type='one_time')
)
SELECT current_setting('transaction_read_only') AS ro, now() AS checked,
 (SELECT count(*) FROM prices) AS plans,
 (SELECT count(*) FROM prices WHERE nullif(trim(stripe_price_id),'') IS NULL) AS missing_prices,
 (SELECT count(*) FROM public.arsredovisning_submissions) AS submissions,
 (SELECT count(*) FROM public.year_end_runs WHERE error_code='YE_UNKNOWN') AS unknown_runs,
 (SELECT count(*) FROM public.year_end_runs WHERE error_code='YE_NOT_READY') AS not_ready,
 (SELECT count(*) FROM public.nordklart_schema_migrations WHERE version='20260925142001_seed_agent_atom_bodies.sql') AS history_match,
 (SELECT count(*) FROM public.nordklart_schema_migrations) AS ledger_rows,
 (SELECT count(*) FROM public.fiscal_periods WHERE period_end <> (date_trunc('month', period_end) + interval '1 month - 1 day')::date) AS invalid_periods,
 (SELECT count(*) FROM public.company_invitations WHERE role NOT IN ('admin','member','viewer','accountant','auditor')) AS invalid_invitations,
 (SELECT jsonb_object_agg(conname,convalidated) FROM pg_constraint WHERE
 (conrelid='public.fiscal_periods'::regclass AND conname='fiscal_period_end_last_of_month') OR
 (conrelid='public.company_invitations'::regclass AND conname='company_invitations_role_check')) AS validation;
COMMIT;

BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SET LOCAL lock_timeout='500ms';
SELECT count(*) FILTER(WHERE error_code='YE_NOT_READY' AND technical_error = 'YE_NOT_READY') AS only_readiness_code,
 count(*) FILTER(WHERE error_code='YE_NOT_READY' AND (technical_error ILIKE '%blocker%' OR technical_error ILIKE '%revaluation%')) AS explicit_blockers,
 count(*) FILTER(WHERE error_code='YE_UNKNOWN' AND technical_error ILIKE '%digest%does not exist%') AS missing_function,
 count(*) FILTER(WHERE error_code='YE_UNKNOWN' AND technical_error ILIKE '%register_year_end_fx_rate_snapshots%') AS indicates_snapshot,
 count(*) FILTER(WHERE error_code='YE_UNKNOWN' AND technical_error ILIKE '%post_currency_revaluation%') AS indicates_revaluation,
 count(*) FILTER(WHERE status='failed' AND EXISTS (SELECT 1 FROM public.year_end_runs q WHERE q.company_id=r.company_id AND q.fiscal_period_id=r.fiscal_period_id AND q.status='closed' AND q.committed_at>r.started_at)) AS subsequently_closed
FROM public.year_end_runs r;
COMMIT;

BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SET LOCAL lock_timeout='500ms';
WITH runs AS (
 SELECT company_id, fiscal_period_id, started_at,
 technical_error = 'YE_NOT_READY: Det importerade SIE-saldot är bekräftat som historiskt bokslutsunderlag. Ingen ny verifikation har skapats.' AS exact_message
 FROM public.year_end_runs WHERE error_code='YE_NOT_READY'
)
SELECT count(*) FILTER(WHERE exact_message) AS exact_template,
 count(*) FILTER(WHERE started_at >= (SELECT applied_at FROM public.nordklart_schema_migrations WHERE version='20260730110000_canonical_historical_year_end_workpapers.sql')) AS after_template,
 count(*) FILTER(WHERE started_at < (SELECT applied_at FROM public.nordklart_schema_migrations WHERE version='20260731120000_year_end_execution_contract_repair.sql')) AS before_contract,
 (SELECT count(*) FROM runs r JOIN public.year_end_historical_workpapers wp USING (company_id,fiscal_period_id) WHERE wp.status='sie_balance_accepted' AND wp.confirmed_at <= r.started_at) AS confirmed_before,
 (SELECT count(*) FROM runs r JOIN public.year_end_historical_workpapers wp USING (company_id,fiscal_period_id) WHERE wp.updated_at > r.started_at) AS changed_after
FROM runs;
COMMIT;

BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SET LOCAL lock_timeout='500ms';
WITH runs AS (
 SELECT company_id, fiscal_period_id, error_code, started_at, current_step, technical_error
 FROM public.year_end_runs WHERE error_code='YE_UNKNOWN'
)
SELECT count(*) FILTER(WHERE current_step='executing') AS executing,
 count(*) FILTER(WHERE current_step='closing') AS closing,
 count(*) FILTER(WHERE technical_error ILIKE '%digest(bytea, unknown)%') AS bytea_call,
 count(*) FILTER(WHERE technical_error ILIKE '%digest(text, unknown)%') AS text_call,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM public.year_end_fx_rate_snapshots s WHERE s.company_id=r.company_id AND s.fiscal_period_id=r.fiscal_period_id AND s.created_at <= r.started_at)) AS prior_fx_rates,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM public.year_end_runs c WHERE c.company_id=r.company_id AND c.fiscal_period_id=r.fiscal_period_id AND c.status='closed' AND c.revaluation_entry_id IS NOT NULL)) AS closed_with_fx_posting,
 (SELECT count(DISTINCT applied_at) FROM public.nordklart_schema_migrations WHERE version IN ('20260731163000_year_end_pgcrypto_search_path_repair.sql','20260731120000_year_end_execution_contract_repair.sql','20260730110000_canonical_historical_year_end_workpapers.sql')) AS distinct_migration_times
FROM runs r;
COMMIT;

BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SET LOCAL lock_timeout='500ms';
SELECT now() AS checked,
 (SELECT count(*) FROM public.agi_declarations) AS declarations,
 (SELECT count(*) FROM public.agi_declarations WHERE tax_payment_file_generated_at IS NOT NULL) AS tax_file_marks,
 (SELECT count(*) FROM public.agi_declarations WHERE tax_paid_at IS NOT NULL) AS paid_marks,
 (SELECT count(*) FROM public.salary_runs WHERE payment_file_generated_at IS NOT NULL AND payment_file_format='bg_lb') AS lb_salary_marks,
 (SELECT count(*) FROM public.annual_report_versions) AS annual_versions,
 (SELECT count(*) FROM public.stripe_invoice_records) AS stripe_invoice_rows;
COMMIT;
