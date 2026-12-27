-- Nordklart 1b1bee5. Read only. No raw customer data.

-- yearcheck
BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='500ms';
select now() as ts,current_setting('transaction_read_only') ro,(select count(*) from public.fiscal_periods where is_closed) closed,(select count(*) from public.fiscal_periods where ledger_locked) locked,(select count(*) from public.year_end_projects) projects,(select count(*) from public.year_end_runs) runs,(select count(*) from public.year_end_purchase_access) access_rows,(select count(*) from public.annual_report_projects) annual_projects,(select count(*) from public.annual_report_versions) versions,(select count(*) from public.arsredovisning_narratives) narratives,(select count(*) from public.year_end_company_snapshots where locked_at is not null) snapshots,(select count(*) from public.company_subscriptions) subscription_rows,(select count(*) from public.one_time_purchases) purchase_rows,(select count(*) from public.year_end_projects y join public.companies c on c.id=y.company_id where lower(y.framework::text) in ('k2','k3') and lower(y.framework::text)<>lower(c.accounting_framework::text)) framework_diff;
COMMIT;

-- yearcatalog
BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='500ms';
select pp.code,pp.is_public,pv.price_excl_vat,pv.currency,pv.billing_interval,pv.stripe_price_id is not null as price_ref, coalesce(string_agg(pf.code,', ' order by pf.code) filter(where f.enabled and (pf.code like 'year_end.%' or pf.code in ('reports.core','bookkeeping.core','sie_import'))),'') as features from public.platform_products p join public.platform_price_plans pp on p.id=pp.product_id join public.platform_plan_versions pv on pv.plan_id=pp.id left join public.platform_plan_version_features f on f.plan_version_id=pv.id left join public.platform_features pf on pf.id=f.feature_id where p.status='active' and pp.status='active' and pv.status='active' and pv.effective_from<=now() and (pp.code in ('company_start','company_plus','company_pro','agency_start','agency_plus','agency_pro') or p.product_type='one_time') group by pp.code,pp.is_public,pv.id order by pp.code;
COMMIT;

-- yearruns
BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='500ms';
select r.status,count(*) as runs,count(*) filter(where r.recovery_required) needs_recovery,count(*) filter(where r.reopened_at is not null) reopened,count(*) filter(where r.committed_at is not null) committed,count(*) filter(where r.error_code is not null) error_coded,count(*) filter(where r.closing_entry_id is not null and e.id is null) missing_closing,count(*) filter(where r.opening_balance_entry_id is not null and o.id is null) missing_opening,count(*) filter(where r.next_period_id is not null and (n.id is null or n.period_start<>p.period_end+1)) broken_chain from public.year_end_runs r join public.fiscal_periods p on p.id=r.fiscal_period_id and p.company_id=r.company_id left join public.journal_entries e on e.id=r.closing_entry_id and e.company_id=r.company_id and e.fiscal_period_id=p.id left join public.journal_entries o on o.id=r.opening_balance_entry_id and o.company_id=r.company_id and o.fiscal_period_id=r.next_period_id left join public.fiscal_periods n on n.id=r.next_period_id and n.company_id=r.company_id group by r.status;
COMMIT;

-- yearmeta
BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='500ms';
select count(*) as closed,count(*) filter(where f.ledger_locked and e.status='posted') current_close_posted,count(*) filter(where s.organisation_number is not null and s.legal_name is not null and s.registered_office is not null) identity_available,count(*) filter(where n.id is not null and n.period_start=f.period_end+1) next_linked,count(*) filter(where o.status='posted') opening_posted,(select count(*) from public.year_end_outbox where status='failed') failed_jobs from public.fiscal_periods f left join public.journal_entries e on e.id=f.closing_entry_id and e.fiscal_period_id=f.id and e.company_id=f.company_id left join public.year_end_company_snapshots s on s.fiscal_period_id=f.id and s.company_id=f.company_id and s.locked_at is not null and s.superseded_at is null left join public.fiscal_periods n on n.previous_period_id=f.id and n.company_id=f.company_id left join public.journal_entries o on o.id=n.opening_balance_entry_id and o.company_id=f.company_id and o.fiscal_period_id=n.id where f.is_closed;
COMMIT;

-- yearbalance
BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='500ms';
with chain as (select p.company_id,p.id,n.opening_balance_entry_id from public.fiscal_periods p join public.fiscal_periods n on n.company_id=p.company_id and n.previous_period_id=p.id where p.is_closed), balances as (select c.id,l.account_number,sum(l.debit_amount-l.credit_amount) filter(where e.fiscal_period_id=c.id) as ub,sum(l.debit_amount-l.credit_amount) filter(where e.id=c.opening_balance_entry_id) as ib from chain c join public.journal_entries e on e.company_id=c.company_id and (e.fiscal_period_id=c.id or e.id=c.opening_balance_entry_id) join public.journal_entry_lines l on l.journal_entry_id=e.id where e.status in ('posted','reversed') group by c.id,l.account_number) select count(*) filter(where left(account_number,1) in ('1','2')) bs_accounts,count(*) filter(where left(account_number,1) in ('1','2') and coalesce(ub,0)<>coalesce(ib,0)) bs_diff,count(*) filter(where left(account_number,1) not in ('1','2') and coalesce(ib,0)<>0) other_ib,coalesce(sum(ub) filter(where left(account_number,1) in ('1','2')),0)=0 balanced_ub from balances;
COMMIT;

-- yearfail
BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='500ms';
select case when error_code ~ '^[A-Z_]{3,80}$' then error_code else 'other' end category, count(*) failures, count(*) filter(where retryable) retryable,count(*) filter(where exists(select 1 from public.year_end_runs q where q.company_id=r.company_id and q.fiscal_period_id=r.fiscal_period_id and q.status='closed' and q.committed_at>r.started_at)) subsequently_closed,count(*) filter(where closing_entry_id is not null or opening_balance_entry_id is not null) linked_entries from public.year_end_runs r where status='failed' group by 1;
COMMIT;

-- yearerror
BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='500ms';
select case when technical_error ilike '%foreign key%' then 'foreign_key' when technical_error ilike '%not-null%' then 'not_null' when technical_error ilike '%unique constraint%' then 'unique' when technical_error ilike '%check constraint%' then 'check' when technical_error ilike '%ambiguous%' then 'ambiguous' when technical_error ilike '%does not exist%' then 'missing_object' when technical_error ilike '%timeout%' then 'timeout' when technical_error ilike '%balance%' then 'balance' when technical_error ilike '%locked%' then 'locked' else 'unclassified' end category,count(*) as occurrences from public.year_end_runs where error_code='YE_UNKNOWN' group by 1;
COMMIT;

-- yearcause
BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='500ms';
with wanted(t,c) as (values ('company_settings','invoice_default_notes'),('company_settings','clearing_number'),('company_settings','account_number'),('company_settings','bank_name'),('company_settings','default_our_reference'),('company_settings','employee_count'),('company_settings','has_employees'),('company_settings','contact_email'),('company_settings','status'),('company_settings','preliminary_tax_monthly'),('company_settings','address'),('company_settings','aktiekapital'),('company_settings','antal_aktier'),('company_settings','kvotvarde'),('customers','vat_number_validated'),('customers','address_line2'),('customers','default_payment_terms'),('webhook_deliveries','last_error'),('webhooks','user_id'),('bank_file_imports','imported_at'),('voucher_gap_explanations','gap_number'),('voucher_gap_explanations','created_by'),('fiscal_periods','start_date'),('fiscal_periods','end_date'),('fiscal_periods','status'),('fiscal_periods','locked_through'),('invoices','sent_at'),('invoices','total_amount'),('invoices','ore_rounding'),('notification_settings','company_id'),('notification_settings','missing_underlag_enabled'),('journal_entry_lines','description'),('supplier_invoices','total_amount'),('deadlines','completed_by'),('deadlines','type'),('deadlines','period')) select case when technical_error ilike '%column%does not exist%' then 'column' when technical_error ilike '%function%does not exist%' then 'function' when technical_error ilike '%relation%does not exist%' then 'relation' when technical_error ilike '%operator%does not exist%' then 'operator' when technical_error ilike '%type%does not exist%' then 'type' else 'other' end kind,(select string_agg(distinct c, ',') from wanted where technical_error ~* ('\m'||c||'\M')) known_field_matches,count(*) over() as events from public.year_end_runs where error_code='YE_UNKNOWN';
COMMIT;

-- yearfunction
BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='500ms';
with errors as (select lower((regexp_match(technical_error,'function ([a-z0-9_.]+)\(','i'))[1]) fname from public.year_end_runs where error_code='YE_UNKNOWN') select count(*) as observations,(select string_agg(distinct p.proname,',') from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in (select replace(fname,'public.','') from errors)) known_public,(select string_agg(distinct p.proname,',') from pg_proc p where p.pronamespace in ('extensions'::regnamespace,'pg_catalog'::regnamespace) and p.proname in (select replace(fname,'extensions.','') from errors)) known_builtin from errors;
COMMIT;

-- yearrepair
BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='500ms';
with m as (select applied_at from public.nordklart_schema_migrations where version='20260731163000_year_end_pgcrypto_search_path_repair.sql') select count(*) filter(where status='failed' and technical_error ilike '%digest%does not exist%' and started_at<m.applied_at) digest_before,count(*) filter(where status='failed' and technical_error ilike '%digest%does not exist%' and started_at>=m.applied_at) digest_after,count(*) filter(where status='closed' and committed_at>=m.applied_at) closed_after from public.year_end_runs cross join m;
COMMIT;

-- yearsub
BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='500ms';
select count(*) as submissions,count(*) filter(where status='avslutad') as ended from public.arsredovisning_submissions;
COMMIT;
