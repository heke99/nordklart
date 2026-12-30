begin read only;
set local statement_timeout = '8s';
select t.product_type, count(*) versions,
       count(nullif(trim(v.stripe_price_id),'')) with_price,
       count(nullif(trim(t.stripe_tax_code),'')) with_tax_code,
       count(*) filter(where p.is_public) as public_plans,
       min(v.price_excl_vat), max(v.price_excl_vat),
       v.currency, v.billing_interval, v.stripe_tax_behavior
from public.platform_plan_versions v
join public.platform_price_plans p on p.id=v.plan_id
join public.platform_products t on p.product_id=t.id
where v.status='active' and p.status='active' and t.status='active'
group by t.product_type,v.currency,v.billing_interval,v.stripe_tax_behavior;
commit;
