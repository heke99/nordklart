-- Run from repository root on the disposable data127 fixture BEFORE migration 587.
-- Compare the exact set of visible lines for the fixture owner. All DDL rolls back.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if inet_server_addr() is distinct from '127.0.0.1'::inet
    or current_setting('port') <> '58433' or current_setting('data_directory') not like '%/data127'
    then raise exception 'Expected the disposable browser fixture'; end if;
end $$;
select id as company from companies where name='Testbolag A' \gset
select id as owner_id from auth.users where email='owner@audit.example.org' \gset
select id as period from fiscal_periods where company_id=:'company' and period_start='2025-01-01' \gset
select set_config('request.jwt.claim.sub',:'owner_id',true) as fixture \gset
set local role authenticated;
create temporary table baseline on commit drop as
  select id, journal_entry_id, account_number, debit_amount, credit_amount from public.journal_entry_lines;
select count(*) as visible_before from baseline;
explain (analyze, buffers, timing off)
select l.account_number, sum(l.debit_amount), sum(l.credit_amount)
from public.journal_entries je join public.journal_entry_lines l on l.journal_entry_id=je.id
where je.company_id=:'company' and je.fiscal_period_id=:'period' and je.status in ('posted','reversed')
group by l.account_number;
reset role;
\i supabase/migrations/20261231040000_reuse_journal_line_membership.sql
set local role authenticated;
do $$ begin
  if (select count(*) from baseline) < 300000 then raise exception 'Expected the full volume fixture'; end if;
  if exists (
    with current_lines as materialized (
      select id, journal_entry_id, account_number, debit_amount, credit_amount from public.journal_entry_lines
    )
    (table baseline except all table current_lines)
    union all
    (table current_lines except all table baseline)
  ) then raise exception 'Journal lines differ'; end if;
end $$;
explain (analyze, buffers, timing off)
select l.account_number, sum(l.debit_amount), sum(l.credit_amount)
from public.journal_entries je join public.journal_entry_lines l on l.journal_entry_id=je.id
where je.company_id=:'company' and je.fiscal_period_id=:'period' and je.status in ('posted','reversed')
group by l.account_number;
rollback;
