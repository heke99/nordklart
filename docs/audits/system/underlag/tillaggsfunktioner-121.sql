begin read only;
set local statement_timeout = '8s';
select p.code,jsonb_agg(jsonb_build_array(f.code,x.enabled,x.limit_value,x.limit_unit) order by f.code) features
from public.platform_plan_versions v
join public.platform_price_plans p on p.id=v.plan_id
join public.platform_products t on p.product_id=t.id
join public.platform_plan_version_features x on x.plan_version_id=v.id
join public.platform_features f on f.id=x.feature_id
where v.status='active' and p.status='active' and t.status='active' and t.product_type='addon'
group by p.code order by p.code;
commit;
