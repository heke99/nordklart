begin read only;
set local statement_timeout = '8s';
select p.code,v.price_excl_vat,v.vat_rate,v.currency,v.billing_interval,v.trial_days,v.stripe_tax_behavior
from public.platform_plan_versions v
join public.platform_price_plans p on p.id=v.plan_id
join public.platform_products t on p.product_id=t.id
where v.status='active' and p.status='active' and t.status='active' and t.product_type='addon'
order by p.code;
commit;
