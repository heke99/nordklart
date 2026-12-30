-- F100, L1, D2 and Å1. Only aggregate counts, no personal data.
begin read only;
set local statement_timeout='5s';
set local lock_timeout='500ms';
with benefit_totals as (
  select min(amount) as lowest, max(amount) as highest
  from public.salary_line_items
  where item_type in ('benefit_meals','benefit_housing','benefit_bike','benefit_wellness','benefit_other')
  group by company_id, salary_run_employee_id
)
select now() as observed_at,
  (select count(*) from benefit_totals) as rows_with_other_benefits,
  (select count(*) from benefit_totals where lowest < 0 and highest > 0) as rows_with_mixed_signs,
  (select count(*) from public.agi_declarations) as declarations,
  (select count(*) from public.arsredovisning_submissions where handling_typ='revisionsberattelse') as separate_auditor_reports,
  (select count(*) from public.arsredovisning_submissions where handling_typ in ('arsredovisning','arsredovisning_komplett')) as annual_reports,
  (select count(*) from public.platform_plan_versions where status='active' and nullif(trim(stripe_price_id),'') is null) as unbound_prices;
rollback;

-- Separate the seven main offers from add-ons and archived plans.
begin read only;
set local statement_timeout='5s';
set local lock_timeout='500ms';
select now() as observed_at, product.product_type, product.status as product_status, plan.status as plan_status,
  plan.is_public, v.effective_from <= now() as started,
  plan.code in ('company_start','company_plus','company_pro','agency_start','agency_plus','agency_pro','year_end_one_time') as seven,
  count(*) as versions, count(*) filter(where nullif(trim(v.stripe_price_id),'') is null) as no_price,
  count(*) filter(where nullif(trim(v.stripe_product_id),'') is null) as no_product,
  count(*) filter(where nullif(trim(product.stripe_tax_code),'') is null) as no_tax
from public.platform_plan_versions v
join public.platform_price_plans plan on plan.id=v.plan_id
join public.platform_products product on product.id=plan.product_id
where v.status='active'
group by 2,3,4,5,6,7 order by 2,3,4,5,6,7;
rollback;
