-- Local isolated PostgreSQL only. Run psql from the repository root.
\set ON_ERROR_STOP on
\if :{?test_refs}
\else
\set test_refs '{}'
\endif
begin;
set local statement_timeout='10s';
do $$ begin
  if inet_server_addr() is not null or current_setting('port') <> '58494'
    then raise exception 'Expected the disposable socket fixture'; end if;
end $$;
create temporary table audit_prices (
 plan text primary key, version int, lookup_key text, amount int, period text, trial int,
 behavior text, tax_code text, mode text, subtotal int, auto_tax boolean, session_status text,
 payment_status text, tax_amount int, reason text
);
\copy audit_prices from 'docs/audits/system/underlag/stripe-test-75.tsv' with (format csv, header true, delimiter E'\t')
select set_config('request.jwt.claim.sub',gen_random_uuid()::text,true) as actor \gset
insert into auth.users(id,email) values (:'actor','catalog-'||:'actor'||'@test.invalid');
insert into public.platform_roles(user_id,role) values (:'actor','platform_admin');
create temporary table audit_refs as select :'test_refs'::jsonb as ids;
do $$
declare
  r record;
  draft uuid;
  refs jsonb;
  price text;
  product text;
  n integer := 0;
begin
  for r in select a.*, p.id as plan_id, p.product_id from audit_prices a
    join platform_price_plans p on p.code=a.plan order by a.plan loop
    select ids->r.plan into refs from audit_refs;
    if (select ids <> '{}'::jsonb from audit_refs)
      and (nullif(refs->>'price','') is null or nullif(refs->>'product','') is null)
      then raise exception 'Missing test reference for %',r.plan; end if;
    price := coalesce(refs->>'price','price_test_'||r.plan);
    product := coalesce(refs->>'product','prod_test_'||r.plan);
    perform platform_set_product_tax_settings(r.product_id,r.tax_code,r.behavior);
    draft := platform_create_price_plan_version(r.plan_id,r.amount/100.0,25,'SEK',r.period,r.trial);
    perform platform_bind_stripe_price(draft,product,price);
    perform platform_publish_price_plan_version(draft,now());
    if (select count(*) from platform_plan_versions where plan_id=r.plan_id and status='active')<>1
      or not exists(select from platform_plan_versions v where v.id=draft and v.status='active'
       and v.stripe_price_id=price and v.stripe_product_id=product
       and v.price_excl_vat*100=r.amount and v.currency='SEK' and v.billing_interval=r.period
       and v.trial_days=r.trial and v.stripe_tax_behavior=r.behavior)
    then raise exception 'Wrong active price for %',r.plan; end if;
    begin
      perform platform_bind_stripe_price(draft,product,price);
      raise exception 'Active version accepted a replacement';
    exception when check_violation then
      if sqlerrm not like 'Stripe-pris får endast%' then raise; end if;
    end;
    n:=n+1;
    raise notice '% verified with % days',r.plan,r.trial;
  end loop;
  if n<>7 then raise exception 'Expected 7 prices, got %',n; end if;
end $$;
rollback;
