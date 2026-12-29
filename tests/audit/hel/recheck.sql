-- Nordklart. Enbart sammanlagda mått, inga kunduppgifter.
BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SET LOCAL lock_timeout='500ms';
with wanted(t,c) as (values ('company_settings','invoice_default_notes'),
('company_settings','clearing_number'),
('company_settings','account_number'),
('company_settings','bank_name'),
('company_settings','default_our_reference'),
('company_settings','employee_count'),
('company_settings','has_employees'),
('company_settings','contact_email'),
('company_settings','status'),
('company_settings','preliminary_tax_monthly'),
('company_settings','address'),
('company_settings','aktiekapital'),
('company_settings','antal_aktier'),
('company_settings','kvotvarde'),
('customers','vat_number_validated'),
('customers','address_line2'),
('customers','default_payment_terms'),
('webhook_deliveries','last_error'),
('webhooks','user_id'),
('bank_file_imports','imported_at'),
('voucher_gap_explanations','gap_number'),
('voucher_gap_explanations','created_by'),
('fiscal_periods','start_date'),
('fiscal_periods','end_date'),
('fiscal_periods','status'),
('fiscal_periods','locked_through'),
('invoices','sent_at'),
('invoices','total_amount'),
('invoices','ore_rounding'),
('notification_settings','company_id'),
('notification_settings','missing_underlag_enabled'),
('journal_entry_lines','description'),
('supplier_invoices','total_amount'),
('deadlines','completed_by'),
('deadlines','type'),
('deadlines','period')),
plans as (
  select pv.stripe_price_id,p.product_type
  from public.platform_products p
  join public.platform_price_plans pp on p.id=pp.product_id
  join public.platform_plan_versions pv on pv.plan_id=pp.id
  where p.status='active' and pp.status='active' and pv.status='active'
    and pv.effective_from<=now() and (pp.code in ('company_start','company_plus','company_pro','agency_start','agency_plus','agency_pro') or p.product_type='one_time')
)
select now() ts, current_setting('transaction_read_only') ro,
  count(distinct t) tables_requested, count(distinct to_regclass('public.'||t)) tables_found,
  count(*) fields_checked,count(*) filter(where x.column_name is null) fields_missing,
  (select count(*) from plans) plan_count,
  (select count(*) from plans where stripe_price_id is null) missing_prices,
  (select count(*) from plans where product_type='one_time') one_off,
  (select count(*) from plans where product_type='one_time' and stripe_price_id is null) missing_one_off
from wanted left join information_schema.columns x on x.table_schema='public' and x.table_name=t and x.column_name=c;
COMMIT;

-- Signaler motsvarande L1, V2, M1, M3 och M4. En träff behöver granskas separat.
BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SET LOCAL lock_timeout='500ms';
with credit as (
  select c.id, o.deduction_total, o.sale_type<>c.sale_type different_kind,
    c.status as credit_status
  from public.invoices c
  join public.invoices o on o.company_id=c.company_id and o.id=c.credited_invoice_id
)
select now() ts, current_setting('transaction_read_only') ro,
  (select count(*) from public.salary_runs) salary_runs,
  (select count(*) from public.salary_runs where payment_date is not null and
   (period_year,period_month) is distinct from (extract(year from payment_date),extract(month from payment_date))) outside_month,
  (select count(*) from public.invoices where currency <> 'SEK' and status in ('sent','partially_paid','overdue','disputed','collection_ready') and credited_invoice_id is null and remaining_amount>0 and total<>0 and total_sek is not null and total_sek<>total) open_foreign,
  count(*) credit_links, count(*) filter(where deduction_total>0) deduction_original,
  count(*) filter(where different_kind) different_sale_type
 from credit;
COMMIT;

-- Bokförda och vända poster. Endast summerad strukturkontroll i drift.
BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SET LOCAL lock_timeout='500ms';
with b as (
  select journal_entry_id, count(*) as n, sum(debit_amount) as d, sum(credit_amount) as c,
   count(*) filter(where coalesce(debit_amount,0)>0 and coalesce(credit_amount,0)>0) as both_sides
  from public.journal_entry_lines group by journal_entry_id
), j as (
  select e.*, b.n,b.d,b.c,b.both_sides,
   (p.id is null or e.entry_date not between p.period_start and p.period_end) outside_period,
   count(*) over (partition by e.company_id, e.fiscal_period_id,e.voucher_series,e.voucher_number) mult,
   (e.reversed_by_id is not null and rev.reverses_id is distinct from e.id) missing_reverse
  from public.journal_entries e left join b on b.journal_entry_id=e.id
   left join public.fiscal_periods p on p.id=e.fiscal_period_id and p.company_id=e.company_id
   left join public.journal_entries rev on rev.id=e.reversed_by_id and rev.company_id=e.company_id
  where e.status in ('posted','reversed')
)
select now() ts, current_setting('transaction_read_only') ro,
 count(*) entries, sum(n) journal_lines,
 count(*) filter(where d is distinct from c) unbalanced,
 count(*) filter(where coalesce(n,0)<2) too_few,
 sum(both_sides) lines_with_both_sides,
 count(*) filter(where outside_period) outside_period,
 count(*) filter(where mult>1 and voucher_number is not null) duplicate_voucher,
 count(*) filter(where missing_reverse) missing_reverse
from j;
COMMIT;

-- Bokslut och årsredovisning i drift. Endast antal.
BEGIN READ ONLY;
SET LOCAL statement_timeout='5s';
SET LOCAL lock_timeout='500ms';
select now() ts, current_setting('transaction_read_only') ro,
 (select count(*) from public.fiscal_periods where is_closed) closed,
 (select count(*) from public.fiscal_periods where ledger_locked) locked,
 (select count(*) from public.year_end_projects) projects,
 (select count(*) from public.year_end_runs) runs,
 (select count(*) from public.year_end_runs where error_code is not null) errors,
 (select count(*) from public.year_end_runs where recovery_required) recovery_required,
 (select count(*) from public.year_end_runs where committed_at is not null) committed,
 (select count(*) from public.year_end_purchase_access) access_rows,
 (select count(*) from public.annual_report_projects) annual_projects,
 (select count(*) from public.annual_report_versions) versions,
 (select count(*) from public.year_end_outbox where status='failed') failed_jobs;
COMMIT;
