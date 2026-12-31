-- Run against local PostgreSQL. Only synthetic rows in a temporary copy.
begin;
create temporary table audit_invoices (like public.stripe_invoice_records including defaults) on commit drop;
insert into audit_invoices (id, company_id, stripe_invoice_id, invoice_date, created_at)
select lpad((100*c+n)::text, 32, '0')::uuid, lpad(c::text, 32, '0')::uuid, 'lab_' || c || '_' || n,
       case when n <= 21 then '2026-12-01'::timestamptz end,
       '2026-12-01'::timestamptz
from generate_series(1, 41) n cross join generate_series(1, 2) c;

do $$
declare
  company uuid := lpad('1', 32, '0')::uuid;
  hidden int;
  page int;
  ids text[];
  seen text[] := '{}';
begin
  select count(*) into hidden from (
    select invoice_date from audit_invoices where company_id = company
    order by invoice_date desc limit 20
  ) first_page where invoice_date is null;
  if hidden <> 20 then raise exception 'Old ordering did not reproduce'; end if;

  for page in 0..2 loop
    select array_agg(stripe_invoice_id order by invoice_date desc nulls last, created_at desc, id desc)
    into ids from (
      select * from audit_invoices where company_id = company
      order by invoice_date desc nulls last, created_at desc, id desc
      limit 21 offset (page * 20)
    ) slice;
    if cardinality(ids) is distinct from (case when page < 2 then 21 else 1 end)
      then raise exception 'Missing page or lookahead at %', page; end if;
    seen := seen || ids[1:20];
  end loop;
  if seen is distinct from array(select 'lab_1_' || n from generate_series(1,41) n order by (n <= 21) desc, n desc)
    then raise exception 'Missing, duplicated or misplaced invoice'; end if;
end $$;
rollback;
