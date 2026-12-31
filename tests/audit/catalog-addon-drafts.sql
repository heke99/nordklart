-- Isolated local PostgreSQL only. No provider calls. All rows roll back.
\set ON_ERROR_STOP on
\if :{?test_refs}
\else
\set test_refs '{}'
\endif
begin;
create temporary table audit_refs as select :'test_refs'::jsonb as ids;
set local statement_timeout = '20s';
do $$ begin
  if inet_server_addr() is not null or current_setting('port') <> '58494'
    then raise exception 'Expected the disposable socket fixture'; end if;
end $$;
create temporary table addon_cases (
  plan text primary key, amount_minor int, vat_rate numeric, currency text,
  period text, trial int, behavior text
);
\copy addon_cases from 'docs/audits/system/underlag/tillagg-121.tsv' with (format csv, header true, delimiter E'\t')
select set_config('request.jwt.claim.sub',gen_random_uuid()::text,true) as actor \gset
insert into auth.users(id,email) values (:'actor','addon-'||:'actor'||'@test.invalid');
insert into public.platform_roles(user_id,role) values (:'actor','platform_admin');
do $$
declare
  r record;
  draft uuid;
  price text;
  product text;
  refs jsonb;
  n integer := 0;
  before_features jsonb;
  after_features jsonb;
begin
  for r in select a.*, p.id as plan_id, p.product_id, v.id as prior from addon_cases a
    join platform_price_plans p on p.code=a.plan
    join platform_plan_versions v on v.plan_id=p.id and v.status='active'
    join platform_products t on t.id=p.product_id and t.product_type='addon'
    order by a.plan loop
    select jsonb_agg(jsonb_build_array(f.code,x.enabled,x.limit_value,x.limit_unit) order by f.code)
      into before_features from platform_plan_version_features x
      join platform_features f on f.id=x.feature_id where x.plan_version_id=r.prior;
    -- The product code is illustrative and has no effect outside this transaction.
    perform platform_set_product_tax_settings(r.product_id,'txcd_10103001',r.behavior);
    draft := platform_create_price_plan_version(r.plan_id,r.amount_minor/100.0,r.vat_rate,r.currency,r.period,r.trial);
    select ids->r.plan into refs from audit_refs;
    if (select ids <> '{}'::jsonb from audit_refs)
      and (nullif(refs->>'price','') is null or nullif(refs->>'product','') is null)
      then raise exception 'Missing test reference for %',r.plan; end if;
    price := coalesce(refs->>'price','price_fixture_'||r.plan);
    product := coalesce(refs->>'product','prod_fixture_'||r.plan);
    perform platform_bind_stripe_price(draft,product,price);
    perform platform_publish_price_plan_version(draft,now());
    if (select count(*) from platform_plan_versions where plan_id=r.plan_id and status='active')<>1
       or not exists(select from platform_plan_versions v where v.id=draft and v.status='active'
         and v.stripe_price_id=price and v.stripe_product_id=product and v.price_excl_vat*100=r.amount_minor and v.currency=r.currency
         and v.billing_interval=r.period and v.vat_rate=r.vat_rate and v.trial_days=r.trial
         and v.stripe_tax_behavior=r.behavior)
      then raise exception 'Wrong price for %',r.plan; end if;
    select jsonb_agg(jsonb_build_array(f.code,x.enabled,x.limit_value,x.limit_unit) order by f.code)
      into after_features from platform_plan_version_features x
      join platform_features f on f.id=x.feature_id where x.plan_version_id=draft;
    if before_features is null or before_features is distinct from after_features
      then raise exception 'Missing or changed features for %',r.plan; end if;
    raise notice '% verified %',r.plan,after_features;
    n:=n+1;
  end loop;
  if n<>8 then raise exception 'Expected 8 add-ons, got %',n; end if;
end $$;
rollback;
